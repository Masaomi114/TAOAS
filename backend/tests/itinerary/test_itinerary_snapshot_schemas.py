"""Itinerary snapshot validation, versioning and reference checks."""

from copy import deepcopy
from typing import Any

import pytest
from pydantic import ValidationError

from app.itinerary.schemas import (
    AttractionPage,
    GenerateSnapshotRequest,
    ItemReference,
    ItemSnapshotUpdate,
    ItineraryItemSnapshot,
    ItinerarySnapshot,
    ItineraryVersionPage,
)


@pytest.fixture
def snapshot_data() -> dict[str, Any]:
    """A real contract-shaped two-day Malaysia snapshot with sourced estimates."""
    item = {
        "item_id": 1042,
        "attraction": {
            "attraction_id": "museum-penang",
            "name": "Museum",
            "type": "cultural",
            "lat": 5.419,
            "lng": 100.336,
            "opening_hours": None,
            "opening_hours_status": "unavailable",
            "visit_duration_min": 90,
            "source": "Test catalog",
            "retrieved_at": "2026-11-01T00:00:00Z",
            "visit_duration_estimate": {
                "minutes": 90,
                "is_estimate": True,
                "source": "Test catalog duration estimate",
                "retrieved_at": "2026-11-01T00:00:00Z",
            },
        },
        "start_time": "09:00:00",
        "end_time": "10:30:00",
        "travel_time_from_previous_min": None,
        "travel_time_status": "not_applicable",
        "travel_time_source": None,
        "priority": "high",
        "locked": False,
        "reminders": [],
        "travel_time_estimate": None,
    }
    return {
        "trip_id": 12,
        "version": 1,
        "days": [
            {"date": "2026-12-01", "items": [item]},
            {"date": "2026-12-02", "items": []},
        ],
        "conflicts": [],
        "generated_at": "2026-11-09T02:00:00Z",
        "timezone": "Asia/Kuala_Lumpur",
        "input_snapshot": {
            "id": 12,
            "origin": "Kuala Lumpur",
            "destination": "Penang",
            "start_date": "2026-12-01",
            "end_date": "2026-12-02",
            "travellers": 2,
            "budget": 1000,
            "currency": "MYR",
            "interests": ["culture"],
            "request_text": None,
            "timezone": "Asia/Kuala_Lumpur",
            "updated_at": "2026-11-09T01:00:00Z",
        },
        "generation_input": {
            "attractions": [{"attraction_id": "museum-penang", "user_priority": 1}],
            "preserve_locked": True,
        },
        "is_stale": False,
    }


def test_snapshot_keeps_local_times_and_utc_instants(snapshot_data: dict[str, Any]) -> None:
    """Wall-clock activity times are not shifted by UTC serialization."""
    snapshot = ItinerarySnapshot.model_validate(snapshot_data)
    result = snapshot.model_dump(mode="json")
    assert result["days"][0]["items"][0]["start_time"] == "09:00:00"
    assert result["generated_at"].endswith("Z")
    assert result["input_snapshot"]["updated_at"].endswith("Z")
    assert result["timezone"] == "Asia/Kuala_Lumpur"


@pytest.mark.parametrize("timezone", ["Asia/Kuala_Lumpur", "Asia/Kuching"])
def test_both_malaysia_timezones_are_supported(
    snapshot_data: dict[str, Any], timezone: str
) -> None:
    """The East Malaysia IANA identity is preserved despite the same UTC offset."""
    snapshot_data["timezone"] = timezone
    snapshot_data["input_snapshot"]["timezone"] = timezone
    assert ItinerarySnapshot.model_validate(snapshot_data).timezone == timezone


def test_snapshot_timezone_must_match_trip_input(snapshot_data: dict[str, Any]) -> None:
    """A response cannot attach a different local zone to its frozen inputs."""
    snapshot_data["timezone"] = "Asia/Kuching"
    with pytest.raises(ValidationError, match="timezone must match"):
        ItinerarySnapshot.model_validate(snapshot_data)


def test_foreign_timezone_is_not_claimed_supported(snapshot_data: dict[str, Any]) -> None:
    """The Malaysia-only release does not silently accept an unsupported region."""
    snapshot_data["timezone"] = "Europe/London"
    with pytest.raises(ValidationError):
        ItinerarySnapshot.model_validate(snapshot_data)


@pytest.mark.parametrize("bad_timestamp", ["2026-11-09T02:00:00", "2026-11-09T10:00:00+08:00"])
def test_snapshot_requires_utc_timestamp(
    snapshot_data: dict[str, Any], bad_timestamp: str
) -> None:
    """Reject naive datetimes and non-UTC offsets rather than guessing."""
    snapshot_data["generated_at"] = bad_timestamp
    with pytest.raises(ValidationError):
        ItinerarySnapshot.model_validate(snapshot_data)


def test_estimate_timestamp_also_requires_utc(snapshot_data: dict[str, Any]) -> None:
    """Provenance is held to the same timezone rule as the top-level result."""
    item = snapshot_data["days"][0]["items"][0]
    item["attraction"]["visit_duration_estimate"]["retrieved_at"] = "2026-11-01T08:00:00+08:00"
    with pytest.raises(ValidationError):
        ItinerarySnapshot.model_validate(snapshot_data)


def test_missing_or_reordered_dates_are_rejected(snapshot_data: dict[str, Any]) -> None:
    """A trip contains every date from its input snapshot, including empty days."""
    snapshot_data["days"].reverse()
    with pytest.raises(ValidationError, match="cover the input dates"):
        ItinerarySnapshot.model_validate(snapshot_data)
    snapshot_data["days"] = []
    with pytest.raises(ValidationError, match="cover the input dates"):
        ItinerarySnapshot.model_validate(snapshot_data)


def test_logical_item_id_cannot_repeat_across_days(snapshot_data: dict[str, Any]) -> None:
    """Journal references cannot resolve one ID to two activities in a version."""
    snapshot_data["days"][1]["items"] = deepcopy(snapshot_data["days"][0]["items"])
    with pytest.raises(ValidationError, match="logical item IDs must be unique"):
        ItinerarySnapshot.model_validate(snapshot_data)


def test_snapshot_cannot_reference_another_trip(snapshot_data: dict[str, Any]) -> None:
    """The frozen public trip input and result identity must be the same."""
    snapshot_data["input_snapshot"]["id"] = 99
    with pytest.raises(ValidationError, match="trip_id must match"):
        ItinerarySnapshot.model_validate(snapshot_data)


@pytest.mark.parametrize(
    ("start", "end"),
    [("23:30:00", "01:00:00"), ("23:30:00", "23:59:00"), ("09:00:00", "09:00:00")],
)
def test_overnight_or_clipped_activity_is_rejected(
    snapshot_data: dict[str, Any], start: str, end: str
) -> None:
    """The contract rejects midnight clipping and preserves full visit duration."""
    item = snapshot_data["days"][0]["items"][0]
    item["start_time"], item["end_time"] = start, end
    with pytest.raises(ValidationError):
        ItinerarySnapshot.model_validate(snapshot_data)


def test_local_times_must_not_contain_offsets(snapshot_data: dict[str, Any]) -> None:
    """An offset alone cannot replace the explicit destination IANA timezone."""
    snapshot_data["days"][0]["items"][0]["start_time"] = "09:00:00+08:00"
    with pytest.raises(ValidationError, match="must not contain a UTC offset"):
        ItinerarySnapshot.model_validate(snapshot_data)
    with pytest.raises(ValidationError, match="must not contain a UTC offset"):
        ItemSnapshotUpdate(expected_version=1, start_time="10:00:00Z")


def test_compare_and_swap_is_required_for_new_requests() -> None:
    """Zero is valid only as a generate expectation; edits expect a saved version."""
    request = GenerateSnapshotRequest(trip_id=12, attractions=[], expected_version=0)
    assert request.preserve_locked is True
    with pytest.raises(ValidationError):
        GenerateSnapshotRequest(trip_id=12, attractions=[])
    with pytest.raises(ValidationError):
        GenerateSnapshotRequest(trip_id=12, attractions=[], expected_version=-1)
    with pytest.raises(ValidationError):
        ItemSnapshotUpdate(expected_version=0)
    assert ItemSnapshotUpdate(expected_version=1, locked=None).locked is None


def test_generation_cannot_disable_lock_preservation() -> None:
    """Regeneration must not silently release fixed activities."""
    with pytest.raises(ValidationError):
        GenerateSnapshotRequest(
            trip_id=12, attractions=[], expected_version=1, preserve_locked=False
        )


def test_generation_rejects_ambiguous_duplicate_choices() -> None:
    """Repeated attraction IDs are not guessed to mean repeated visits."""
    with pytest.raises(ValidationError, match="duplicate IDs"):
        GenerateSnapshotRequest(
            trip_id=12,
            attractions=[{"attraction_id": "museum"}, {"attraction_id": "museum"}],
            expected_version=0,
        )


def test_unknown_route_stays_null_without_estimated_values(snapshot_data: dict[str, Any]) -> None:
    """An unavailable route is unknown, while an available zero-minute route is valid."""
    item = deepcopy(snapshot_data["days"][0]["items"][0])
    item["travel_time_status"] = "unavailable"
    assert ItineraryItemSnapshot.model_validate(item).travel_time_from_previous_min is None
    item["travel_time_from_previous_min"] = 0
    with pytest.raises(ValidationError, match="must have null values"):
        ItineraryItemSnapshot.model_validate(item)
    item.update(
        travel_time_status="available",
        travel_time_source="Test route estimate",
        travel_time_estimate={
            "minutes": 0,
            "is_estimate": True,
            "source": "Test route estimate",
            "retrieved_at": "2026-11-09T02:00:00Z",
        },
    )
    assert ItineraryItemSnapshot.model_validate(item).travel_time_from_previous_min == 0
    item["travel_time_estimate"]["source"] = "Different source"
    with pytest.raises(ValidationError, match="must agree"):
        ItineraryItemSnapshot.model_validate(item)


def test_available_route_needs_explicit_estimate_and_provenance(snapshot_data: dict[str, Any]) -> None:
    """A bare numeric route time cannot be presented as sourced external data."""
    item = snapshot_data["days"][0]["items"][0]
    item.update(travel_time_status="available", travel_time_from_previous_min=10)
    with pytest.raises(ValidationError, match="requires minutes and provenance"):
        ItineraryItemSnapshot.model_validate(item)


def test_first_activity_has_no_preceding_route(snapshot_data: dict[str, Any]) -> None:
    """Unavailable describes an attempted route, rather than the first activity."""
    snapshot_data["days"][0]["items"][0]["travel_time_status"] = "unavailable"
    with pytest.raises(ValidationError, match="only the first item"):
        ItinerarySnapshot.model_validate(snapshot_data)


def test_opening_hours_status_cannot_hide_an_unknown_value(snapshot_data: dict[str, Any]) -> None:
    """Null opening hours cannot be labeled available."""
    snapshot_data["days"][0]["items"][0]["attraction"]["opening_hours_status"] = "available"
    with pytest.raises(ValidationError, match="opening_hours_status must agree"):
        ItinerarySnapshot.model_validate(snapshot_data)


def test_conflict_ids_belong_to_snapshot(snapshot_data: dict[str, Any]) -> None:
    """Conflict output cannot point at an activity omitted from the response."""
    snapshot_data["conflicts"] = [{"type": "overlap", "item_ids": [99], "message": "Overlap"}]
    with pytest.raises(ValidationError, match="reference items in this version"):
        ItinerarySnapshot.model_validate(snapshot_data)


def test_unscheduled_list_is_optional_unique_and_separate(snapshot_data: dict[str, Any]) -> None:
    """Old responses still validate; a left-out attraction is listed once and not scheduled."""
    assert ItinerarySnapshot.model_validate(snapshot_data).unscheduled == []
    scheduled = snapshot_data["days"][0]["items"][0]["attraction"]
    other = {**scheduled, "attraction_id": "other-place", "name": "Other place"}
    entry = {"attraction": other, "priority": "low", "reason": "no_room", "message": "No room."}
    snapshot_data["unscheduled"] = [entry]
    assert ItinerarySnapshot.model_validate(snapshot_data).unscheduled[0].reason == "no_room"
    snapshot_data["unscheduled"] = [entry, entry]
    with pytest.raises(ValidationError, match="must be unique"):
        ItinerarySnapshot.model_validate(snapshot_data)
    snapshot_data["unscheduled"] = [{**entry, "attraction": scheduled}]
    with pytest.raises(ValidationError, match="must not also be scheduled"):
        ItinerarySnapshot.model_validate(snapshot_data)


@pytest.mark.parametrize(
    "reference",
    [
        {"item_id": 1042, "version": 2, "day": "2026-12-01", "status": "current"},
        {"item_id": 1042, "version": 1, "day": "2026-12-01", "status": "historical"},
        {"item_id": 1042, "version": None, "day": None, "status": "missing"},
        {"item_id": None, "version": None, "day": None, "status": "unlinked"},
    ],
)
def test_soft_reference_states_have_unambiguous_null_rules(reference: dict[str, Any]) -> None:
    """Journal can distinguish history from a deleted or intentionally absent link."""
    assert ItemReference.model_validate(reference).status == reference["status"]


def test_missing_reference_does_not_claim_a_version() -> None:
    """A missing activity must not invent a corresponding historical record."""
    with pytest.raises(ValidationError, match="keeps only the item ID"):
        ItemReference(item_id=1042, version=2, day=None, status="missing")


def test_cursor_page_consistency() -> None:
    """No next page means a null cursor, never an ambiguous non-null cursor."""
    assert AttractionPage(items=[], next_cursor=None, has_more=False).items == []
    with pytest.raises(ValidationError, match="must agree"):
        AttractionPage(items=[], next_cursor="opaque", has_more=False)
    with pytest.raises(ValidationError, match="must agree"):
        ItineraryVersionPage(items=[], next_cursor=None, has_more=True)


def test_history_page_rejects_duplicate_versions() -> None:
    """Each version appears only once within a page."""
    summary = {"trip_id": 12, "version": 2, "generated_at": "2026-11-09T02:00:00Z", "is_current": True}
    with pytest.raises(ValidationError, match="unique and descending"):
        ItineraryVersionPage(items=[summary, summary], next_cursor=None, has_more=False)
