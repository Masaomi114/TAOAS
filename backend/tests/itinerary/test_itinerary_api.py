"""HTTP contract tests for /api/itinerary (contracts/v1/itinerary.md).

The route provider is the default mock, so no test reaches the internet.
"""

from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.integrations.base import ExternalServiceError
from app.integrations.routes import RouteProvider, RouteResult
from app.itinerary import catalog_data, catalog_malaysia, service
from app.itinerary.schemas import AttractionPage, ItinerarySnapshot
from tests.contract_helpers import assert_matches_schema

SENSITIVE_TYPES = {"historical", "protected_area", "wildlife"}


def generate(client: TestClient, trip_id: int, expected_version: int = 0, **body: Any):
    """POST /generate with sensible defaults; returns the raw response."""
    payload = {"trip_id": trip_id, "attractions": [], "expected_version": expected_version, **body}
    return client.post("/api/itinerary/generate", json=payload)


def check_snapshot(data: Any, trip: dict[str, Any]) -> ItinerarySnapshot:
    """Validate a snapshot response and the rules every itinerary follows."""
    snapshot = assert_matches_schema(data, ItinerarySnapshot)
    assert snapshot.trip_id == trip["id"]
    start = date.fromisoformat(trip["start_date"])
    end = date.fromisoformat(trip["end_date"])
    expected = [start + timedelta(days=n) for n in range((end - start).days + 1)]
    assert [day.date for day in snapshot.days] == expected
    for day in snapshot.days:
        for item in day.items:
            if item.attraction.type in SENSITIVE_TYPES:
                assert item.reminders
            assert item.attraction.source and item.attraction.retrieved_at
    return snapshot


def all_items(snapshot: ItinerarySnapshot) -> list:
    """Every item of every day."""
    return [item for day in snapshot.days for item in day.items]


# ----- Login and ownership -----


def test_ping_is_public(client: TestClient, logged_out: None) -> None:
    """Ping needs no login."""
    response = client.get("/api/itinerary/ping")
    assert response.json() == {"module": "itinerary", "status": "ok"}


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("get", "/api/itinerary/attractions?trip_id=1", None),
        ("post", "/api/itinerary/generate", {"trip_id": 1, "attractions": [], "expected_version": 0}),
        ("get", "/api/itinerary/1", None),
        ("patch", "/api/itinerary/1/items/1", {"expected_version": 1}),
        ("post", "/api/itinerary/1/items", {"expected_version": 1, "attraction_id": "entopia"}),
        ("delete", "/api/itinerary/1/items/1?expected_version=1", None),
    ],
)
def test_endpoints_need_login(
    client: TestClient, logged_out: None, method: str, path: str, body: Any
) -> None:
    """Every endpoint except ping returns 401 without login."""
    response = client.request(method, path, json=body)
    assert response.status_code == 401


def test_other_users_trip_is_not_found(client: TestClient, other_users_trip_id: int) -> None:
    """Another user's trip looks exactly like a missing trip."""
    trip_id = other_users_trip_id
    for response in (
        client.get(f"/api/itinerary/attractions?trip_id={trip_id}"),
        generate(client, trip_id),
        client.get(f"/api/itinerary/{trip_id}"),
        client.patch(f"/api/itinerary/{trip_id}/items/1", json={"expected_version": 1}),
        client.post(
            f"/api/itinerary/{trip_id}/items", json={"expected_version": 1, "attraction_id": "entopia"}
        ),
        client.delete(f"/api/itinerary/{trip_id}/items/1?expected_version=1"),
    ):
        assert response.status_code == 404
        assert response.json() == {"detail": "Trip not found"}


# ----- Attraction catalog -----


def test_attractions_are_paged_by_name_with_provenance(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Pages are ordered by name, carry source data, and the cursor walks all items."""
    seen: list[str] = []
    names: list[str] = []
    cursor = None
    while True:
        url = f"/api/itinerary/attractions?trip_id={trip['id']}&limit=5"
        if cursor:
            url += f"&cursor={cursor}"
        response = client.get(url)
        assert response.status_code == 200
        page = assert_matches_schema(response.json(), AttractionPage)
        for item in page.items:
            seen.append(item.attraction_id)
            names.append(item.name.lower())
            assert item.visit_duration_estimate.is_estimate is True
        if not page.has_more:
            break
        cursor = page.next_cursor
    assert len(seen) == len(set(seen)) >= 15
    assert names == sorted(names)


def test_attraction_cursor_is_bound_to_its_trip(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """A cursor from one trip, or a damaged cursor, is rejected with 422."""
    first, second = make_trip(), make_trip()
    page = client.get(f"/api/itinerary/attractions?trip_id={first['id']}&limit=2").json()
    cursor = page["next_cursor"]
    other = client.get(f"/api/itinerary/attractions?trip_id={second['id']}&cursor={cursor}")
    assert other.status_code == 422
    broken = client.get(f"/api/itinerary/attractions?trip_id={first['id']}&cursor=abc")
    assert broken.status_code == 422
    assert broken.json()["detail"][0]["loc"] == ["query", "cursor"]


def test_destination_without_catalog_has_an_empty_page(
    client: TestClient, make_trip: Callable[..., dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A supported destination without attractions yet returns no items, not invented ones."""
    monkeypatch.setitem(catalog_data.CURATED_ATTRACTIONS_BY_REGION, "sarawak", [])
    monkeypatch.setitem(catalog_malaysia.ATTRACTIONS_BY_REGION, "sarawak", [])
    trip = make_trip(destination="Kuching")
    page = client.get(f"/api/itinerary/attractions?trip_id={trip['id']}").json()
    assert page == {"items": [], "next_cursor": None, "has_more": False}


# ----- Generate and read -----


def test_get_before_generate_is_404(client: TestClient, trip: dict[str, Any]) -> None:
    """GET never generates anything by itself."""
    response = client.get(f"/api/itinerary/{trip['id']}")
    assert response.status_code == 404
    assert response.json() == {"detail": "Itinerary not found"}


def test_generate_saves_version_one_and_get_reads_it_back(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """The generated snapshot is saved and GET returns exactly the same content."""
    response = generate(client, trip["id"])
    assert response.status_code == 200
    snapshot = check_snapshot(response.json(), trip)
    assert snapshot.version == 1
    assert snapshot.timezone == "Asia/Kuala_Lumpur"
    assert snapshot.is_stale is False
    assert all_items(snapshot), "the automatic pick should schedule Penang attractions"

    read = client.get(f"/api/itinerary/{trip['id']}")
    assert read.status_code == 200
    assert read.json() == response.json()
    assert client.get(f"/api/itinerary/{trip['id']}").json()["version"] == 1


def test_generate_uses_chosen_attractions_and_priorities(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Chosen attractions are scheduled once each, with the user's priority."""
    response = generate(
        client,
        trip["id"],
        attractions=[
            {"attraction_id": "khoo-kongsi", "user_priority": 3},
            {"attraction_id": "penang-hill", "user_priority": 1},
        ],
    )
    snapshot = check_snapshot(response.json(), trip)
    by_id = {item.attraction.attraction_id: item for item in all_items(snapshot)}
    assert set(by_id) == {"khoo-kongsi", "penang-hill"}
    assert by_id["penang-hill"].priority == "high"
    assert by_id["khoo-kongsi"].priority == "low"
    assert by_id["khoo-kongsi"].reminders  # historical places always get reminders


def test_generate_respects_window_and_known_opening_hours(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Planned visits stay inside the requested window and known opening hours."""
    response = generate(
        client,
        trip["id"],
        attractions=[{"attraction_id": "khoo-kongsi"}, {"attraction_id": "entopia"}],
        day_start_time="10:00:00",
        day_end_time="16:00:00",
    )
    snapshot = check_snapshot(response.json(), trip)
    assert snapshot.generation_input.day_start_time.hour == 10
    for item in all_items(snapshot):
        assert item.start_time.hour >= 10
        assert (item.end_time.hour, item.end_time.minute) <= (16, 0)
    assert [c for c in snapshot.conflicts if c.type == "outside_opening_hours"] == []


def test_mock_travel_times_are_marked_as_estimates(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """Travel after the first item of a day has minutes, a source and is_estimate."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-01")
    response = generate(
        client,
        trip["id"],
        attractions=[{"attraction_id": "khoo-kongsi"}, {"attraction_id": "chew-jetty"}],
    )
    items = all_items(check_snapshot(response.json(), trip))
    assert items[0].travel_time_status == "not_applicable"
    second = items[1]
    assert second.travel_time_status == "available"
    assert second.travel_time_source == "Mock data"
    assert second.travel_time_estimate.is_estimate is True
    assert second.travel_time_estimate.minutes == second.travel_time_from_previous_min


class FailingRouteProvider(RouteProvider):
    """A provider whose outside service is always down."""

    def get_route(self, *args: Any) -> RouteResult:
        """Always fail like a broken network."""
        raise ExternalServiceError("openrouteservice", "could not be reached")


def test_route_failure_makes_travel_unavailable_not_zero(
    client: TestClient, make_trip: Callable[..., dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A failing provider never stops generation and never becomes 0 minutes."""
    monkeypatch.setattr(service, "get_route_provider", lambda session: FailingRouteProvider())
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-01")
    response = generate(
        client,
        trip["id"],
        attractions=[{"attraction_id": "khoo-kongsi"}, {"attraction_id": "chew-jetty"}],
    )
    assert response.status_code == 200
    second = all_items(check_snapshot(response.json(), trip))[1]
    assert second.travel_time_status == "unavailable"
    assert second.travel_time_from_previous_min is None
    assert second.travel_time_estimate is None


def test_more_attractions_than_fit_are_kept_with_conflicts(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """Nothing the user chose is dropped; the overflow is reported as conflicts."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-01")
    chosen = ["penang-hill", "entopia", "kek-lok-si-temple", "khoo-kongsi", "chew-jetty", "fort-cornwallis"]
    response = generate(client, trip["id"], attractions=[{"attraction_id": a} for a in chosen])
    snapshot = check_snapshot(response.json(), trip)
    assert {item.attraction.attraction_id for item in all_items(snapshot)} == set(chosen)
    assert any(conflict.type == "too_many_activities" for conflict in snapshot.conflicts)
    # Visits that ran past the planned day are flagged, never silently kept in the evening.
    late = {item.item_id for item in all_items(snapshot) if (item.end_time.hour, item.end_time.minute) > (18, 0)}
    assert late
    flagged = {
        conflict.item_ids[0] for conflict in snapshot.conflicts if conflict.type == "outside_day_window"
    }
    assert flagged == late


def test_moving_a_visit_into_the_evening_is_a_conflict(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """A visit the user moves past the planned day end is reported, not refused."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-01")
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    item = all_items(check_snapshot(client.get(f"/api/itinerary/{trip['id']}").json(), trip))[0]
    response = client.patch(
        f"/api/itinerary/{trip['id']}/items/{item.item_id}",
        json={"start_time": "20:00:00", "expected_version": 1},
    )
    assert response.status_code == 200
    snapshot = check_snapshot(response.json(), trip)
    window = [c for c in snapshot.conflicts if c.type == "outside_day_window"]
    assert [c.item_ids for c in window] == [[item.item_id]]
    assert "outside the planned day 09:00-18:00" in window[0].message


OVERFLOW_CHOICES = [
    {"attraction_id": "penang-hill", "user_priority": 3},
    {"attraction_id": "entopia", "user_priority": 1},
    {"attraction_id": "kek-lok-si-temple", "user_priority": 1},
    {"attraction_id": "khoo-kongsi", "user_priority": 2},
    {"attraction_id": "chew-jetty", "user_priority": 2},
    {"attraction_id": "fort-cornwallis", "user_priority": 3},
]


def test_overflow_unschedule_leaves_out_the_lowest_priority(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """Only on request: at most 4 a day, high priority kept, the rest listed with a reason."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-01")
    response = generate(client, trip["id"], attractions=OVERFLOW_CHOICES, overflow="unschedule")
    assert response.status_code == 200, response.text
    snapshot = check_snapshot(response.json(), trip)
    scheduled = {item.attraction.attraction_id for item in all_items(snapshot)}
    left_out = {entry.attraction.attraction_id for entry in snapshot.unscheduled}
    assert len(scheduled) <= 4 and scheduled | left_out == {c["attraction_id"] for c in OVERFLOW_CHOICES}
    assert not scheduled & left_out
    assert {"entopia", "kek-lok-si-temple"} <= scheduled  # high priority always kept first
    assert {entry.priority for entry in snapshot.unscheduled} <= {"medium", "low"}
    assert all(entry.reason == "no_room" and entry.message for entry in snapshot.unscheduled)
    assert not any(conflict.type == "too_many_activities" for conflict in snapshot.conflicts)
    assert snapshot.generation_input.overflow == "unschedule"
    # Saved with the version and read back exactly.
    assert client.get(f"/api/itinerary/{trip['id']}").json() == response.json()


def test_edits_keep_the_unscheduled_list_and_keep_mode_clears_it(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """A PATCH does not re-plan; planning again with "keep" schedules everything."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-01")
    first = generate(client, trip["id"], attractions=OVERFLOW_CHOICES, overflow="unschedule").json()
    assert first["unscheduled"]
    item = first["days"][0]["items"][0]
    edited = client.patch(
        f"/api/itinerary/{trip['id']}/items/{item['item_id']}", json={"locked": True, "expected_version": 1}
    ).json()
    assert edited["version"] == 2 and edited["unscheduled"] == first["unscheduled"]
    kept = generate(client, trip["id"], expected_version=2, attractions=OVERFLOW_CHOICES).json()
    assert kept["unscheduled"] == [] and kept["generation_input"]["overflow"] == "keep"
    assert len(check_snapshot(kept, trip).days[0].items) == len(OVERFLOW_CHOICES)
    # History is unchanged.
    assert client.get(f"/api/itinerary/{trip['id']}/versions/1").json() == first


def test_automatic_picks_that_do_not_fit_are_not_listed(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """The traveller never chose them, so they are not reported as left out."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-01")
    response = generate(client, trip["id"], overflow="unschedule", day_start_time="09:00:00",
                        day_end_time="11:00:00")
    snapshot = check_snapshot(response.json(), trip)
    assert snapshot.unscheduled == []


def test_overflow_must_be_known(client: TestClient, trip: dict[str, Any]) -> None:
    """Only "keep" and "unschedule" are accepted."""
    assert generate(client, trip["id"], overflow="drop").status_code == 422


def test_generate_rejects_unknown_and_duplicate_attractions(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Unknown catalog IDs and duplicates are 422; nothing is saved."""
    unknown = generate(client, trip["id"], attractions=[{"attraction_id": "made-up-place"}])
    assert unknown.status_code == 422
    assert unknown.json()["detail"][0]["loc"] == ["body", "attractions", 0, "attraction_id"]
    duplicate = generate(
        client, trip["id"], attractions=[{"attraction_id": "entopia"}, {"attraction_id": "entopia"}]
    )
    assert duplicate.status_code == 422
    assert client.get(f"/api/itinerary/{trip['id']}").status_code == 404


@pytest.mark.parametrize(
    "body",
    [
        {"preserve_locked": False},
        {"day_start_time": "18:00:00", "day_end_time": "09:00:00"},
        {"travel_mode": "teleport"},
    ],
)
def test_generate_rejects_invalid_options(
    client: TestClient, trip: dict[str, Any], body: dict[str, Any]
) -> None:
    """preserve_locked must stay true and the day window must make sense."""
    assert generate(client, trip["id"], **body).status_code == 422


def test_generate_requires_expected_version(client: TestClient, trip: dict[str, Any]) -> None:
    """expected_version is mandatory."""
    response = client.post(
        "/api/itinerary/generate", json={"trip_id": trip["id"], "attractions": []}
    )
    assert response.status_code == 422


def test_unsupported_destination_is_rejected(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """M3 never guesses a timezone for a destination outside its directory."""
    trip = make_trip(destination="Atlantis")
    response = generate(client, trip["id"])
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "trip_id"]


def test_empty_catalog_gives_empty_days(
    client: TestClient, make_trip: Callable[..., dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A supported destination without attractions gets correct empty days."""
    monkeypatch.setitem(catalog_data.CURATED_ATTRACTIONS_BY_REGION, "sabah", [])
    monkeypatch.setitem(catalog_malaysia.ATTRACTIONS_BY_REGION, "sabah", [])
    trip = make_trip(destination="Kota Kinabalu")
    response = generate(client, trip["id"])
    snapshot = check_snapshot(response.json(), trip)
    assert snapshot.timezone == "Asia/Kuching"
    assert all_items(snapshot) == []


# ----- Versions -----


def test_version_conflicts_are_409_and_change_nothing(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """A stale expected_version is refused; the current version stays."""
    assert generate(client, trip["id"]).status_code == 200
    again = generate(client, trip["id"], expected_version=0)
    assert again.status_code == 409
    assert again.json() == {"detail": "Itinerary version conflict"}
    assert generate(client, trip["id"], expected_version=1).json()["version"] == 2
    assert client.get(f"/api/itinerary/{trip['id']}").json()["version"] == 2


def first_item(client: TestClient, trip: dict[str, Any]) -> dict[str, Any]:
    """The first scheduled item of the current version."""
    data = client.get(f"/api/itinerary/{trip['id']}").json()
    return next(item for day in data["days"] for item in day["items"])


def test_patch_saves_a_new_version_and_keeps_the_item_id(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Moving an item creates version 2 with the same logical ID and visit length."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    item = first_item(client, trip)
    response = client.patch(
        f"/api/itinerary/{trip['id']}/items/{item['item_id']}",
        json={"start_time": "10:00:00", "locked": True, "expected_version": 1},
    )
    assert response.status_code == 200
    snapshot = check_snapshot(response.json(), trip)
    assert snapshot.version == 2
    moved = next(i for i in all_items(snapshot) if i.item_id == item["item_id"])
    assert (str(moved.start_time), str(moved.end_time), moved.locked) == ("10:00:00", "11:00:00", True)
    assert client.get(f"/api/itinerary/{trip['id']}").json() == response.json()


def test_patch_without_changes_does_not_create_a_version(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Explicit nulls and identical values return the current version."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    item = first_item(client, trip)
    path = f"/api/itinerary/{trip['id']}/items/{item['item_id']}"
    for body in (
        {"expected_version": 1},
        {"day": None, "start_time": None, "locked": None, "expected_version": 1},
        {"start_time": item["start_time"], "locked": False, "expected_version": 1},
    ):
        response = client.patch(path, json=body)
        assert response.status_code == 200
        assert response.json()["version"] == 1


def test_patch_errors(client: TestClient, trip: dict[str, Any]) -> None:
    """Missing version 422, wrong version 409, unknown item 404, bad day/time 422."""
    path_base = f"/api/itinerary/{trip['id']}/items"
    assert client.patch(f"{path_base}/1", json={"expected_version": 1}).json() == {
        "detail": "Itinerary not found"
    }
    generate(client, trip["id"], attractions=[{"attraction_id": "penang-hill"}])
    item = first_item(client, trip)
    path = f"{path_base}/{item['item_id']}"
    assert client.patch(path, json={}).status_code == 422
    assert client.patch(path, json={"expected_version": 5}).status_code == 409
    missing = client.patch(f"{path_base}/999999", json={"expected_version": 1})
    assert missing.status_code == 404
    assert missing.json() == {"detail": "Itinerary item not found"}
    outside = client.patch(path, json={"day": "2027-01-01", "expected_version": 1})
    assert outside.status_code == 422
    assert outside.json()["detail"][0]["loc"] == ["body", "day"]
    # Penang Hill takes 180 minutes: 22:00 would end after midnight.
    late = client.patch(path, json={"start_time": "22:00:00", "expected_version": 1})
    assert late.status_code == 422
    assert late.json()["detail"][0]["loc"] == ["body", "start_time"]


def test_moving_only_the_day_keeps_the_start_time(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Changing the day keeps the start time; it does not search for a free slot."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    item = first_item(client, trip)
    response = client.patch(
        f"/api/itinerary/{trip['id']}/items/{item['item_id']}",
        json={"day": trip["end_date"], "expected_version": 1},
    )
    snapshot = check_snapshot(response.json(), trip)
    last_day = snapshot.days[-1]
    assert [i.item_id for i in last_day.items] == [item["item_id"]]
    assert str(last_day.items[0].start_time) == item["start_time"]


def test_manual_overlap_is_saved_with_a_conflict(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """A user may create an overlap; it is reported, not refused."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-01")
    generate(
        client,
        trip["id"],
        attractions=[{"attraction_id": "khoo-kongsi"}, {"attraction_id": "chew-jetty"}],
    )
    data = client.get(f"/api/itinerary/{trip['id']}").json()
    first, second = data["days"][0]["items"]
    response = client.patch(
        f"/api/itinerary/{trip['id']}/items/{second['item_id']}",
        json={"start_time": first["start_time"], "expected_version": 1},
    )
    assert response.status_code == 200
    overlap = [c for c in response.json()["conflicts"] if c["type"] == "overlap"]
    assert overlap and set(overlap[0]["item_ids"]) == {first["item_id"], second["item_id"]}


def test_regenerate_keeps_locked_items_exactly(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """A locked item keeps its ID, day and time even when it is not requested again."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    item = first_item(client, trip)
    client.patch(
        f"/api/itinerary/{trip['id']}/items/{item['item_id']}",
        json={"start_time": "14:00:00", "locked": True, "expected_version": 1},
    )
    response = generate(
        client, trip["id"], expected_version=2, attractions=[{"attraction_id": "penang-hill"}]
    )
    snapshot = check_snapshot(response.json(), trip)
    assert snapshot.version == 3
    kept = next(i for i in all_items(snapshot) if i.item_id == item["item_id"])
    assert kept.locked and str(kept.start_time) == "14:00:00"
    assert {i.attraction.attraction_id for i in all_items(snapshot)} == {"khoo-kongsi", "penang-hill"}


def test_regenerate_reuses_ids_of_kept_activities(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """An unlocked activity chosen again keeps its ID; a removed ID is never reused."""
    first = generate(
        client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}, {"attraction_id": "entopia"}]
    ).json()
    ids = {i["attraction"]["attraction_id"]: i["item_id"] for d in first["days"] for i in d["items"]}
    second = generate(
        client, trip["id"], expected_version=1,
        attractions=[{"attraction_id": "khoo-kongsi"}, {"attraction_id": "penang-hill"}],
    ).json()
    new_ids = {i["attraction"]["attraction_id"]: i["item_id"] for d in second["days"] for i in d["items"]}
    assert new_ids["khoo-kongsi"] == ids["khoo-kongsi"]
    assert new_ids["penang-hill"] not in ids.values()


def test_locked_item_outside_new_trip_dates_is_409(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """When the trip is shortened, a locked item that no longer fits blocks regeneration."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    item = first_item(client, trip)
    client.patch(
        f"/api/itinerary/{trip['id']}/items/{item['item_id']}",
        json={"day": trip["end_date"], "locked": True, "expected_version": 1},
    )
    client.patch(f"/api/trips/{trip['id']}", json={"end_date": trip["start_date"]})
    response = generate(client, trip["id"], expected_version=2)
    assert response.status_code == 409
    assert response.json() == {"detail": "Locked itinerary items cannot fit the trip"}
    assert client.get(f"/api/itinerary/{trip['id']}").json()["version"] == 2


def test_trip_change_marks_stale_and_blocks_patch(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """After the trip changes, GET shows is_stale and PATCH asks for regeneration."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    item = first_item(client, trip)
    client.patch(f"/api/trips/{trip['id']}", json={"travellers": 3})
    current = client.get(f"/api/itinerary/{trip['id']}").json()
    assert current["is_stale"] is True
    assert current["input_snapshot"]["travellers"] == 2
    response = client.patch(
        f"/api/itinerary/{trip['id']}/items/{item['item_id']}",
        json={"locked": True, "expected_version": 1},
    )
    assert response.status_code == 409
    assert response.json() == {"detail": "Trip changed; regenerate the itinerary before editing"}


def test_deleting_the_trip_removes_the_itinerary(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Itinerary rows are deleted with their trip."""
    generate(client, trip["id"])
    assert client.delete(f"/api/trips/{trip['id']}").status_code == 204
    assert client.get(f"/api/itinerary/{trip['id']}").status_code == 404


# ----- Nationwide catalog and reminder sources -----


MELAKA_FAKE = [
    {
        "attraction_id": "test-mosque",
        "name": "Test Mosque",
        "type": "cultural",
        "lat": 2.1946,
        "lng": 102.2487,
        "hours": ("09:00", "17:00"),
        "visit_duration_min": 45,
        "tags": ["temple", "culture"],
        "osm_tags": {"amenity": "place_of_worship", "religion": "muslim", "fee": "no"},
        "osm": "node/1",
        "wikidata": "Q1",
        "sitelinks": 3,
    },
    {
        "attraction_id": "test-fort",
        "name": "Test Fort",
        "type": "historical",
        "lat": 2.1915,
        "lng": 102.2490,
        "hours": None,
        "visit_duration_min": 60,
        "tags": ["history"],
        "osm_tags": {"historic": "fort", "heritage": "1"},
        "osm": "way/2",
        "wikidata": "Q2",
        "sitelinks": 20,
    },
]


def test_other_states_use_the_generated_catalog_with_reminder_sources(
    client: TestClient, make_trip: Callable[..., dict[str, Any]], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A Melaka trip plans generated attractions; tag facts name their OSM tag as source."""
    monkeypatch.setitem(catalog_data.CURATED_ATTRACTIONS_BY_REGION, "melaka", [])
    monkeypatch.setitem(catalog_malaysia.ATTRACTIONS_BY_REGION, "melaka", MELAKA_FAKE)
    trip = make_trip(destination="Malacca")
    page = client.get(f"/api/itinerary/attractions?trip_id={trip['id']}").json()
    assert [item["attraction_id"] for item in page["items"]] == ["test-fort", "test-mosque"]
    assert page["items"][0]["source"] == catalog_malaysia.SOURCE

    response = generate(client, trip["id"], attractions=[{"attraction_id": "test-mosque"}, {"attraction_id": "test-fort"}])
    assert response.status_code == 200, response.text
    snapshot = check_snapshot(response.json(), trip)
    mosque = next(item for item in all_items(snapshot) if item.attraction.attraction_id == "test-mosque")
    sources = {note.text: note.source for note in mosque.reminder_notes}
    assert [note.text for note in mosque.reminder_notes] == mosque.reminders
    assert sources["Entry is free."].startswith("OpenStreetMap tag fee=no")
    assert snapshot.timezone == "Asia/Kuala_Lumpur"
    # Saved with their sources and read back exactly.
    assert client.get(f"/api/itinerary/{trip['id']}").json() == response.json()


def test_penang_reminders_are_marked_as_m3_guidance(client: TestClient, trip: dict[str, Any]) -> None:
    """Hand-checked Penang entries have no OSM tags: only M3's kind-of-place guidance."""
    snapshot = check_snapshot(generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}]).json(), trip)
    notes = all_items(snapshot)[0].reminder_notes
    assert notes and all(note.source.startswith("M3 ") for note in notes)


# ----- I10 (AT09): Cross-city lock guard -----


def test_cross_destination_locked_item_is_rejected_on_generate(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """I10 / AT09: Penang lock must never leak into Ipoh on ordinary generate."""
    trip = make_trip(destination="Penang", start_date="2027-01-08", end_date="2027-01-10")
    v1 = generate(
        client,
        trip["id"],
        attractions=[{"attraction_id": "khoo-kongsi"}, {"attraction_id": "chew-jetty"}],
    ).json()
    locked_id = v1["days"][0]["items"][0]["item_id"]
    v2 = client.patch(
        f"/api/itinerary/{trip['id']}/items/{locked_id}",
        json={"locked": True, "expected_version": 1},
    ).json()
    assert v2["version"] == 2

    client.patch(f"/api/trips/{trip['id']}", json={"destination": "Ipoh"})
    assert client.get(f"/api/itinerary/{trip['id']}").json()["is_stale"] is True

    # Ordinary generate with empty attractions must return 409 and NOT create an Ipoh v3 with khoo-kongsi.
    blocked = generate(client, trip["id"], expected_version=2, attractions=[])
    assert blocked.status_code == 409
    assert blocked.json() == {"detail": "Locked itinerary items cannot fit the trip"}
    current = client.get(f"/api/itinerary/{trip['id']}").json()
    assert current["version"] == 2
    assert current["is_stale"] is True
    assert client.get(f"/api/itinerary/{trip['id']}/versions/2").json() == {
        **v2,
        "is_stale": True,
    }


# ----- I11 (AT10): Explicit user-confirmed replan recovery -----


def test_replan_recovers_cross_destination_and_blocks_duplicate_or_wrong_releases(
    client: TestClient, make_trip: Callable[..., dict[str, Any]], other_users_trip_id: int
) -> None:
    """I11 / AT09 & AT10: replan validates ownership, trip timestamp, version, and exact incompatible locks."""
    trip = make_trip(destination="Penang", start_date="2027-01-08", end_date="2027-01-10")
    v1 = generate(
        client,
        trip["id"],
        attractions=[{"attraction_id": "khoo-kongsi"}, {"attraction_id": "chew-jetty"}],
    ).json()
    locked_id = v1["days"][0]["items"][0]["item_id"]
    v2 = client.patch(
        f"/api/itinerary/{trip['id']}/items/{locked_id}",
        json={"locked": True, "expected_version": 1},
    ).json()
    updated_trip = client.patch(f"/api/trips/{trip['id']}", json={"destination": "Ipoh"}).json()

    replan_url = f"/api/itinerary/{trip['id']}/replan"
    # Malformed empty or duplicate release_item_ids -> 422
    assert (
        client.post(
            replan_url,
            json={
                "expected_version": 2,
                "expected_trip_updated_at": updated_trip["updated_at"],
                "release_item_ids": [],
                "attractions": [],
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            replan_url,
            json={
                "expected_version": 2,
                "expected_trip_updated_at": updated_trip["updated_at"],
                "release_item_ids": [locked_id, locked_id],
                "attractions": [],
            },
        ).status_code
        == 422
    )
    # Wrong ID, stale trip timestamp, or other user's trip -> 409 / 409 / 404
    assert (
        client.post(
            replan_url,
            json={
                "expected_version": 2,
                "expected_trip_updated_at": updated_trip["updated_at"],
                "release_item_ids": [999999],
                "attractions": [],
            },
        ).status_code
        == 409
    )
    assert (
        client.post(
            replan_url,
            json={
                "expected_version": 2,
                "expected_trip_updated_at": "2026-01-01T00:00:00Z",
                "release_item_ids": [locked_id],
                "attractions": [],
            },
        ).status_code
        == 409
    )
    assert (
        client.post(
            f"/api/itinerary/{other_users_trip_id}/replan",
            json={
                "expected_version": 1,
                "expected_trip_updated_at": updated_trip["updated_at"],
                "release_item_ids": [locked_id],
                "attractions": [],
            },
        ).status_code
        == 404
    )

    # Exact release_item_ids creates v3 for Ipoh without Penang attractions, leaving v2 intact.
    recovered = client.post(
        replan_url,
        json={
            "expected_version": 2,
            "expected_trip_updated_at": updated_trip["updated_at"],
            "release_item_ids": [locked_id],
            "attractions": [],
        },
    )
    assert recovered.status_code == 200, recovered.text
    v3 = check_snapshot(recovered.json(), updated_trip)
    assert v3.version == 3
    assert v3.is_stale is False
    ipoh_catalog_ids = {
        a["attraction_id"]
        for a in client.get(f"/api/itinerary/attractions?trip_id={trip['id']}&limit=100").json()["items"]
    }
    scheduled_ids = {item.attraction.attraction_id for item in all_items(v3)}
    assert "khoo-kongsi" not in scheduled_ids
    assert scheduled_ids <= ipoh_catalog_ids

    # Concurrent second tab retrying with expected_version=2 gets 409; historical v2 remains readable.
    duplicate_tab = client.post(
        replan_url,
        json={
            "expected_version": 2,
            "expected_trip_updated_at": updated_trip["updated_at"],
            "release_item_ids": [locked_id],
            "attractions": [],
        },
    )
    assert duplicate_tab.status_code == 409
    assert client.get(f"/api/itinerary/{trip['id']}").json()["version"] == 3
    assert client.get(f"/api/itinerary/{trip['id']}/versions/2").json() == {
        **v2,
        "is_stale": True,
    }


def test_date_shift_replan_keeps_compatible_locks_and_rejects_releasing_valid_locks(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """I11 / AT10: shifting dates releases only out-of-range locks; valid locks stay and cannot be dropped."""
    trip = make_trip(destination="Penang", start_date="2027-01-08", end_date="2027-01-10")
    v1 = generate(
        client,
        trip["id"],
        attractions=[{"attraction_id": "khoo-kongsi"}, {"attraction_id": "chew-jetty"}],
    ).json()
    items = [item for day in v1["days"] for item in day["items"]]
    kept_id, shifted_out_id = items[0]["item_id"], items[1]["item_id"]
    kept_attr = items[0]["attraction"]["attraction_id"]
    shifted_attr = items[1]["attraction"]["attraction_id"]

    assert (
        client.patch(
            f"/api/itinerary/{trip['id']}/items/{kept_id}",
            json={"day": "2027-01-09", "start_time": "10:00:00", "locked": True, "expected_version": 1},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/itinerary/{trip['id']}/items/{shifted_out_id}",
            json={"day": "2027-01-08", "start_time": "10:00:00", "locked": True, "expected_version": 2},
        ).status_code
        == 200
    )

    # Shift start_date to 2027-01-09..11: kept_id (Jan 9) is still valid, shifted_out_id (Jan 8) is not.
    moved_trip = client.patch(
        f"/api/trips/{trip['id']}",
        json={"start_date": "2027-01-09", "end_date": "2027-01-11"},
    ).json()
    assert generate(client, trip["id"], expected_version=3).status_code == 409

    # Omitting an incompatible lock or trying to also release kept_id must be rejected with 409.
    over_release = client.post(
        f"/api/itinerary/{trip['id']}/replan",
        json={
            "expected_version": 3,
            "expected_trip_updated_at": moved_trip["updated_at"],
            "release_item_ids": [kept_id, shifted_out_id],
            "attractions": [],
        },
    )
    assert over_release.status_code == 409
    assert client.get(f"/api/itinerary/{trip['id']}").json()["version"] == 3

    # Releasing only shifted_out_id while re-selecting shifted_attr keeps kept_id locked and reuses shifted_out_id.
    replan_ok = client.post(
        f"/api/itinerary/{trip['id']}/replan",
        json={
            "expected_version": 3,
            "expected_trip_updated_at": moved_trip["updated_at"],
            "release_item_ids": [shifted_out_id],
            "attractions": [{"attraction_id": shifted_attr, "user_priority": 1}],
        },
    )
    assert replan_ok.status_code == 200, replan_ok.text
    v4 = check_snapshot(replan_ok.json(), moved_trip)
    assert v4.version == 4
    by_attr = {item.attraction.attraction_id: item for item in all_items(v4)}
    assert by_attr[kept_attr].item_id == kept_id
    assert by_attr[kept_attr].locked is True
    assert by_attr[shifted_attr].item_id == shifted_out_id
    assert by_attr[shifted_attr].locked is False


def test_overlapping_locks_missing_release_invalid_attraction_and_foreign_item_on_replan(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """A11: overlapping locks, partial release, invalid attraction_id, and another trip's item_id never save bad versions."""
    trip = make_trip(destination="Penang", start_date="2027-01-08", end_date="2027-01-09")
    other_own_trip = make_trip(destination="Ipoh", start_date="2027-01-08", end_date="2027-01-09")
    other_v1 = generate(client, other_own_trip["id"], attractions=[]).json()
    foreign_item_id = other_v1["days"][0]["items"][0]["item_id"]

    v1 = generate(
        client,
        trip["id"],
        attractions=[{"attraction_id": "khoo-kongsi"}, {"attraction_id": "chew-jetty"}],
    ).json()
    items = [item for day in v1["days"] for item in day["items"]]
    first_id, second_id = items[0]["item_id"], items[1]["item_id"]

    # Manually move and lock both visits onto overlapping slots on the same day.
    assert (
        client.patch(
            f"/api/itinerary/{trip['id']}/items/{first_id}",
            json={"day": "2027-01-08", "start_time": "10:00:00", "locked": True, "expected_version": 1},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/itinerary/{trip['id']}/items/{second_id}",
            json={"day": "2027-01-08", "start_time": "10:15:00", "locked": True, "expected_version": 2},
        ).status_code
        == 200
    )
    latest_trip = client.get(f"/api/trips/{trip['id']}").json()

    # Ordinary generate rejects overlapping locked items without advancing version 3.
    assert generate(client, trip["id"], expected_version=3, attractions=[]).status_code == 409
    assert client.get(f"/api/itinerary/{trip['id']}").json()["version"] == 3

    replan_url = f"/api/itinerary/{trip['id']}/replan"
    # Missing one of the two overlapping locked items -> 409
    assert (
        client.post(
            replan_url,
            json={
                "expected_version": 3,
                "expected_trip_updated_at": latest_trip["updated_at"],
                "release_item_ids": [first_id],
                "attractions": [],
            },
        ).status_code
        == 409
    )
    # Submitting another trip's item_id -> 409
    assert (
        client.post(
            replan_url,
            json={
                "expected_version": 3,
                "expected_trip_updated_at": latest_trip["updated_at"],
                "release_item_ids": [first_id, second_id, foreign_item_id],
                "attractions": [],
            },
        ).status_code
        == 409
    )
    # Submitting an invalid attraction_id -> 422
    assert (
        client.post(
            replan_url,
            json={
                "expected_version": 3,
                "expected_trip_updated_at": latest_trip["updated_at"],
                "release_item_ids": [first_id, second_id],
                "attractions": [{"attraction_id": "not-a-real-attraction"}],
            },
        ).status_code
        == 422
    )
    assert client.get(f"/api/itinerary/{trip['id']}").json()["version"] == 3

    # Releasing the exact conflicting pair recovers to version 4 without conflicts.
    recovered = client.post(
        replan_url,
        json={
            "expected_version": 3,
            "expected_trip_updated_at": latest_trip["updated_at"],
            "release_item_ids": [first_id, second_id],
            "attractions": [{"attraction_id": "khoo-kongsi"}, {"attraction_id": "chew-jetty"}],
        },
    )
    assert recovered.status_code == 200, recovered.text
    v4 = check_snapshot(recovered.json(), latest_trip)
    assert v4.version == 4
    assert v4.conflicts == []
