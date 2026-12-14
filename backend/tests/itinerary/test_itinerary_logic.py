"""Unit tests for M3's catalog, adapters, scheduler, conflicts and version saving."""

from datetime import date, datetime, time, timezone
from typing import Any

import pytest
from sqlalchemy.engine import Engine
from sqlmodel import Session

from app.itinerary import catalog, catalog_data, service
from app.itinerary.preferences import load_preference_profile, priority_for
from app.itinerary.routing import UNAVAILABLE, TravelEstimate
from app.itinerary.scheduler import (
    MAX_ITEMS_PER_DAY,
    Choice,
    DayWindow,
    PlannedItem,
    apply_travel_times,
    place_choices,
)
from app.itinerary.schemas import (
    ItineraryDaySnapshot,
    ItineraryGenerationInput,
    ItineraryItemSnapshot,
)
from app.trips.schemas import TripInputSnapshot, TripRead

NOW = datetime(2026, 12, 1, tzinfo=timezone.utc)


def make_trip_read(**overrides: Any) -> TripRead:
    """A TripRead for Penang with naive UTC timestamps, like the database returns."""
    values: dict[str, Any] = {
        "id": 7,
        "user_id": 1,
        "origin": "Kuala Lumpur",
        "destination": "Penang",
        "start_date": date(2026, 12, 1),
        "end_date": date(2026, 12, 2),
        "travellers": 2,
        "budget": 1000.0,
        "currency": "MYR",
        "interests": [],
        "request_text": None,
        "created_at": datetime(2026, 11, 1),
        "updated_at": datetime(2026, 11, 2),
    }
    values.update(overrides)
    return TripRead(**values)


def attraction(attraction_id: str):
    """A Penang catalog attraction."""
    found = catalog.find_attraction("Penang", attraction_id)
    assert found is not None
    return found


# ----- Catalog and adapters -----


def test_catalog_entries_are_valid_and_cover_every_type() -> None:
    """Every entry builds a valid snapshot; IDs are unique; all seven types exist."""
    attractions = catalog.list_attractions("Penang")
    ids = [item.attraction_id for item in attractions]
    assert len(ids) == len(set(ids))
    assert {item.type for item in attractions} >= {
        "cultural", "historical", "natural", "protected_area", "wildlife", "market",
    }
    for item in attractions:
        assert 5.2 < item.lat < 5.5 and 100.1 < item.lng < 100.5, item.attraction_id
        assert item.source == catalog_data.CATALOG_SOURCE


def test_catalog_lookup_is_forgiving_about_case_and_country() -> None:
    """"Penang, Malaysia" and "george town" find the same catalog."""
    assert catalog.list_attractions("Penang, Malaysia") == catalog.list_attractions("george town")
    assert catalog.list_attractions("Atlantis") == []
    assert catalog.find_attraction("Kuching", "penang-hill") is None


@pytest.mark.parametrize(
    ("destination", "expected"),
    [
        ("Penang", "Asia/Kuala_Lumpur"),
        ("Kuching, Sarawak", "Asia/Kuching"),
        ("Kota Kinabalu", "Asia/Kuching"),
        ("Atlantis", None),
    ],
)
def test_timezones_come_from_the_directory(destination: str, expected: str | None) -> None:
    """Sabah and Sarawak use Asia/Kuching; unknown places are never guessed."""
    assert catalog.resolve_timezone(destination) == expected


def build_trip_snapshot(trip: TripRead) -> TripInputSnapshot:
    """The snapshot trips' get_trip_snapshot_for_user() would return for this Penang trip."""
    return TripInputSnapshot(
        **trip.model_dump(include=set(TripInputSnapshot.model_fields) - {"timezone", "updated_at"}),
        timezone="Asia/Kuala_Lumpur",
        updated_at=service.as_utc(trip.updated_at),
    )


def snapshot_with(interests: list[str], request_text: str | None = None) -> TripInputSnapshot:
    """A trip snapshot with the given preferences."""
    return build_trip_snapshot(make_trip_read(interests=interests, request_text=request_text))


def test_without_preferences_everything_is_medium() -> None:
    """Missing preferences are neither good nor bad."""
    profile = load_preference_profile(snapshot_with([]))
    assert profile.status == "unavailable"
    assert {priority_for(kind, profile, None) for kind in ("cultural", "natural", "other")} == {
        "medium"
    }


def test_culture_wins_when_it_matches_the_interests() -> None:
    """A culture lover gets cultural places as high and nature as low."""
    profile = load_preference_profile(snapshot_with(["local markets", "heritage", "food"]))
    assert priority_for("market", profile, None) == "high"
    assert priority_for("historical", profile, None) == "high"
    assert priority_for("natural", profile, None) == "low"


def test_mixed_interests_still_favour_culture() -> None:
    """With equal interest, culture (limit 0.4) is high but nature (limit 0.6) is medium."""
    profile = load_preference_profile(snapshot_with(["nature", "culture"]))
    assert priority_for("cultural", profile, None) == "high"
    assert priority_for("wildlife", profile, None) == "medium"


def test_user_priority_always_wins_and_words_match_whole_starts() -> None:
    """The user's own choice overrides; "start" does not count as "art"."""
    profile = load_preference_profile(snapshot_with(["start early"]))
    assert profile.status == "unavailable"
    assert priority_for("natural", profile, 1) == "high"
    assert priority_for("cultural", profile, 3) == "low"


# ----- Scheduler -----


def planned(attraction_id: str, day: date, start: time, locked: bool = False) -> PlannedItem:
    """A PlannedItem for a catalog attraction."""
    return PlannedItem(
        attraction=attraction(attraction_id),
        day=day,
        start=start.hour * 3600 + start.minute * 60,
        priority="medium",
        locked=locked,
        reminders=[],
        item_id=None,
    )


def choice(attraction_id: str, priority: str = "medium") -> Choice:
    """A Choice for a catalog attraction."""
    return Choice(attraction=attraction(attraction_id), priority=priority, reminders=[])


DAY_1, DAY_2 = date(2026, 12, 1), date(2026, 12, 2)
WINDOW = DayWindow(start=9 * 3600, end=18 * 3600)


def test_scheduler_keeps_locked_items_and_fills_around_them() -> None:
    """A locked item stays put; new items never overlap it."""
    locked = planned("khoo-kongsi", DAY_1, time(10, 0), locked=True)
    items = place_choices([DAY_1], [locked], [choice("chew-jetty"), choice("pinang-peranakan-mansion")], WINDOW, "walking")
    assert locked in items and locked.start == 10 * 3600
    for item in items:
        if item is not locked:
            assert item.end <= locked.start or item.start >= locked.end


def test_scheduler_places_high_priority_first_and_spreads_days() -> None:
    """High priority gets placed; days are balanced when places are far apart."""
    choices = [choice("chew-jetty", "low"), choice("penang-hill", "high"), choice("entopia", "medium")]
    items = place_choices([DAY_1, DAY_2], [], choices, WINDOW, "driving")
    assert len(items) == 3
    assert {item.day for item in items} == {DAY_1, DAY_2}
    hill = next(i for i in items if i.attraction.attraction_id == "penang-hill")
    assert hill.start == WINDOW.start


def test_scheduler_respects_known_opening_hours() -> None:
    """Khoo Kongsi opens at 09:00; with a 06:00 window it still starts at opening time."""
    early = DayWindow(start=6 * 3600, end=18 * 3600)
    [item] = place_choices([DAY_1], [], [choice("khoo-kongsi")], early, "walking")
    assert item.start == 9 * 3600


def test_scheduler_keeps_an_attraction_that_fits_nowhere() -> None:
    """A too-short window still keeps the attraction, without crossing midnight."""
    tiny = DayWindow(start=9 * 3600, end=9 * 3600 + 600)
    [item] = place_choices([DAY_1], [], [choice("penang-national-park")], tiny, "driving")
    assert item.end <= 24 * 3600 - 1


def test_travel_times_move_unlocked_items_but_not_locked_ones() -> None:
    """A 45-minute travel need pushes an unlocked item later; a locked one stays."""
    first = planned("khoo-kongsi", DAY_1, time(9, 0))
    second = planned("chew-jetty", DAY_1, time(10, 0))
    third = planned("fort-cornwallis", DAY_1, time(12, 0), locked=True)
    slow = TravelEstimate(status="available", minutes=45, source="Test", retrieved_at=NOW)
    apply_travel_times([first, second, third], lambda a, b: slow, move_unlocked=True)
    assert first.travel is None
    assert second.start == 10 * 3600 + 45 * 60
    assert third.start == 12 * 3600
    assert third.travel == slow


def test_unknown_travel_never_moves_items() -> None:
    """An unavailable route is not treated as zero or as a delay."""
    first = planned("khoo-kongsi", DAY_1, time(9, 0))
    second = planned("chew-jetty", DAY_1, time(10, 0))
    apply_travel_times([first, second], lambda a, b: UNAVAILABLE, move_unlocked=True)
    assert second.start == 10 * 3600
    assert second.travel == UNAVAILABLE


# ----- Conflicts -----


def item_snapshot(item_id: int, attraction_id: str, start: time, end: time, travel: int | None = None):
    """An item snapshot whose duration matches its times (built without full validation)."""
    place = attraction(attraction_id).model_copy(
        update={"visit_duration_min": (end.hour * 60 + end.minute) - (start.hour * 60 + start.minute)}
    )
    return ItineraryItemSnapshot.model_construct(
        item_id=item_id,
        attraction=place,
        start_time=start,
        end_time=end,
        travel_time_from_previous_min=travel,
        travel_time_status="available" if travel is not None else "unavailable",
        travel_time_source="Test" if travel is not None else None,
        priority="medium",
        locked=False,
        reminders=["Take your rubbish with you."],
        travel_time_estimate=None,
    )


def test_a_long_visit_overlaps_every_short_visit_it_covers() -> None:
    """Overlap checks all pairs, not only neighbours."""
    day = ItineraryDaySnapshot.model_construct(
        date=DAY_1,
        items=[
            item_snapshot(1, "chew-jetty", time(9, 0), time(13, 0)),
            item_snapshot(2, "armenian-street-art", time(9, 30), time(10, 0)),
            item_snapshot(3, "kapitan-keling-mosque", time(11, 0), time(11, 30)),
        ],
    )
    pairs = {tuple(c.item_ids) for c in service.find_conflicts([day]) if c.type == "overlap"}
    assert pairs == {(1, 2), (1, 3)}


def test_conflicts_ignore_unknown_data_but_report_known_problems() -> None:
    """Unknown hours or travel are not conflicts; known ones are."""
    day = ItineraryDaySnapshot.model_construct(
        date=DAY_1,
        items=[
            item_snapshot(1, "khoo-kongsi", time(8, 0), time(9, 0)),  # opens 09:00
            item_snapshot(2, "chew-jetty", time(9, 10), time(10, 0), travel=30),
            item_snapshot(3, "armenian-street-art", time(10, 0), time(10, 30)),  # travel unknown
            item_snapshot(4, "fort-cornwallis", time(11, 0), time(11, 30)),
            item_snapshot(5, "kapitan-keling-mosque", time(12, 0), time(12, 30)),
        ],
    )
    types = sorted(c.type for c in service.find_conflicts([day]))
    assert types == ["insufficient_travel_time", "outside_opening_hours", "too_many_activities"]


def test_visits_outside_the_planned_day_are_conflicts() -> None:
    """A visit that starts before or ends after the planned day is reported."""
    day = ItineraryDaySnapshot.model_construct(
        date=date(2027, 2, 5),
        items=[
            item_snapshot(1, "chew-jetty", time(8, 0), time(9, 30)),  # starts early
            item_snapshot(2, "armenian-street-art", time(10, 0), time(11, 0)),  # inside
            item_snapshot(3, "fort-cornwallis", time(17, 30), time(18, 0)),  # ends exactly at 18:00
            item_snapshot(4, "kapitan-keling-mosque", time(18, 56), time(19, 56)),  # ends late
        ],
    )
    conflicts = [
        c for c in service.find_conflicts([day], time(9, 0), time(18, 0))
        if c.type == "outside_day_window"
    ]
    assert [c.item_ids for c in conflicts] == [[1], [4]]
    assert conflicts[1].message.endswith(
        "18:56-19:56 on Fri 5 Feb, outside the planned day 09:00-18:00."
    )
    # Without a day window (older callers) nothing is reported.
    assert all(c.type != "outside_day_window" for c in service.find_conflicts([day]))


def test_refresh_travel_times_marks_the_first_item() -> None:
    """The public helper sorts the day and only the first item is not applicable."""
    day = ItineraryDaySnapshot.model_construct(
        date=DAY_1,
        items=[
            item_snapshot(2, "chew-jetty", time(11, 0), time(12, 0), travel=10),
            item_snapshot(1, "khoo-kongsi", time(9, 0), time(10, 0), travel=10),
        ],
    )
    service.refresh_travel_times(day)
    assert [item.item_id for item in day.items] == [1, 2]
    assert day.items[0].travel_time_status == "not_applicable"
    assert day.items[1].travel_time_from_previous_min == 10


# ----- Saving versions -----


def test_two_writers_with_the_same_version_cannot_both_win(
    client: Any, trip: dict[str, Any], test_engine: Engine
) -> None:
    """Compare-and-swap: a writer whose version is out of date gets a conflict."""
    response = client.post(
        "/api/itinerary/generate",
        json={"trip_id": trip["id"], "attractions": [], "expected_version": 0},
    )
    assert response.status_code == 200
    with Session(test_engine) as slow_writer, Session(test_engine) as fast_writer:
        slow_record = service._find_record(slow_writer, trip["id"])
        fast_record = service._find_record(fast_writer, trip["id"])
        trip_snapshot = TripInputSnapshot.model_validate(response.json()["input_snapshot"])
        generation_input = ItineraryGenerationInput(attractions=[])
        service._save_version(
            fast_writer, trip["id"], fast_record, 2, NOW, trip_snapshot, generation_input, [], [],
            "generated",
        )
        with pytest.raises(service.VersionConflictError):
            service._save_version(
                slow_writer, trip["id"], slow_record, 2, NOW, trip_snapshot, generation_input, [], [],
                "generated",
            )
    current = client.get(f"/api/itinerary/{trip['id']}").json()
    assert current["version"] == 2


def test_conflict_messages_write_dates_like_the_page() -> None:
    """Messages say "Mon 1 Feb", not "2027-02-01", to match the itinerary page."""
    assert service.readable_date(date(2027, 2, 1)) == "Mon 1 Feb"
    assert service.readable_date(date(2026, 12, 31)) == "Thu 31 Dec"
    day = ItineraryDaySnapshot.model_construct(
        date=date(2027, 2, 1),
        items=[
            item_snapshot(1, "chew-jetty", time(9, 0), time(10, 0)),
            item_snapshot(2, "armenian-street-art", time(9, 30), time(10, 30)),
        ],
    )
    (overlap,) = service.find_conflicts([day])
    assert overlap.message.endswith("overlap on Mon 1 Feb.")


def test_scheduler_can_leave_the_lowest_priority_out() -> None:
    """With a left_out list no day passes the limit and the low-priority choices wait."""
    window = DayWindow(start=8 * 3600, end=22 * 3600)
    names = ["armenian-street-art", "chew-jetty", "khoo-kongsi", "kapitan-keling-mosque",
             "fort-cornwallis", "chowrasta-market"]
    priorities = ["low", "high", "high", "medium", "low", "medium"]
    choices = [
        Choice(attraction=catalog.find_attraction("penang", name), priority=priority, reminders=[])
        for name, priority in zip(names, priorities)
    ]
    left_out: list[Choice] = []
    items = place_choices([DAY_1], [], choices, window, "driving", left_out=left_out)
    assert len(items) == MAX_ITEMS_PER_DAY
    assert {choice.attraction.attraction_id for choice in left_out} == {"armenian-street-art", "fort-cornwallis"}
    # Without the list everything is kept, as before.
    assert len(place_choices([DAY_1], [], choices, window, "driving")) == len(choices)

