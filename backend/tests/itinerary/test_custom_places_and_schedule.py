"""Tests for trip-scoped custom places, geocoding, duration edits, and atomic schedule reflow."""

from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlmodel import Session

from app.itinerary import service
from app.itinerary.schemas import (
    CustomPlaceGeocodeResponse,
    CustomPlaceMutationResponse,
    CustomPlaceRead,
)
from app.trips.service import get_trip_for_user
from tests.contract_helpers import assert_matches_schema
from tests.itinerary.test_itinerary_api import all_items, check_snapshot, generate


def test_custom_places_require_login_and_trip_ownership(
    client: TestClient,
    other_users_trip_id: int,
) -> None:
    """Custom place and schedule endpoints enforce trip ownership with 404 isolation."""
    tid = other_users_trip_id
    for response in (
        client.get(f"/api/itinerary/{tid}/custom-places"),
        client.post(f"/api/itinerary/{tid}/custom-places", json={"name": "Secret Spot"}),
        client.post(f"/api/itinerary/{tid}/custom-places/geocode", json={"query": "George Town"}),
        client.patch(f"/api/itinerary/{tid}/custom-places/1", json={"name": "Changed"}),
        client.delete(f"/api/itinerary/{tid}/custom-places/1"),
        client.put(f"/api/itinerary/{tid}/schedule", json={"expected_version": 0, "days": []}),
    ):
        assert response.status_code == 404


def test_custom_place_fast_create_without_coords_makes_travel_honestly_unavailable(
    client: TestClient,
    make_trip: Callable[..., dict[str, Any]],
) -> None:
    """A name-only custom place has null coordinates and unavailable route times (never 0 min)."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-02")
    tid = trip["id"]

    created = client.post(f"/api/itinerary/{tid}/custom-places", json={"name": "Uncle Lim Kopitiam"})
    assert created.status_code == 201, created.text
    place = assert_matches_schema(created.json(), CustomPlaceRead)
    assert place.attraction.is_custom is True
    assert place.attraction.coordinates_status == "unavailable"
    assert place.attraction.lat is None and place.attraction.lng is None
    assert place.attraction.visit_duration_min == 60

    listed = client.get(f"/api/itinerary/{tid}/custom-places")
    assert listed.status_code == 200
    assert [entry["id"] for entry in listed.json()] == [place.id]

    # Bootstrap Version 1 directly from an empty trip (expected_version=0) via POST /items.
    bootstrapped = client.post(
        f"/api/itinerary/{tid}/items",
        json={
            "expected_version": 0,
            "attraction_id": place.attraction.attraction_id,
            "day": "2026-12-01",
            "start_time": "09:00:00",
        },
    )
    assert bootstrapped.status_code == 200, bootstrapped.text
    v1 = check_snapshot(bootstrapped.json(), trip)
    assert v1.version == 1
    assert v1.days[0].items[0].attraction.name == "Uncle Lim Kopitiam"
    assert v1.days[0].items[0].travel_time_status == "not_applicable"

    # Add a catalog attraction after the unlocated custom place: route time must be unavailable.
    added_after = client.post(
        f"/api/itinerary/{tid}/items",
        json={
            "expected_version": 1,
            "attraction_id": "khoo-kongsi",
            "day": "2026-12-01",
            "start_time": "11:00:00",
        },
    )
    assert added_after.status_code == 200, added_after.text
    v2 = check_snapshot(added_after.json(), trip)
    second_item = v2.days[0].items[1]
    assert second_item.attraction.attraction_id == "khoo-kongsi"
    assert second_item.travel_time_status == "unavailable"
    assert second_item.travel_time_from_previous_min is None
    assert second_item.travel_time_estimate is None


def test_custom_place_geocoding_and_live_metadata_sync(
    client: TestClient,
    make_trip: Callable[..., dict[str, Any]],
) -> None:
    """Geocoding matches Malaysia locations, rejects foreign ones, and updating coords refreshes routes."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-02")
    tid = trip["id"]

    # MockGeocodingProvider knows "George Town" (Malaysia) and "Singapore" (foreign -> filtered out).
    found = client.post(
        f"/api/itinerary/{tid}/custom-places/geocode",
        json={"query": "George Town"},
    )
    assert found.status_code == 200
    geo = assert_matches_schema(found.json(), CustomPlaceGeocodeResponse)
    assert geo.coordinates_status == "available"
    assert geo.lat is not None and geo.lng is not None and geo.source == "Mock data"

    foreign = client.post(
        f"/api/itinerary/{tid}/custom-places/geocode",
        json={"query": "Singapore"},
    )
    assert foreign.status_code == 200
    assert foreign.json()["coordinates_status"] == "unavailable"

    unknown = client.post(
        f"/api/itinerary/{tid}/custom-places/geocode",
        json={"query": "Nonexistent Moon Base"},
    )
    assert unknown.status_code == 200
    assert unknown.json()["coordinates_status"] == "unavailable"

    # Create a custom place without coordinates, schedule it twice (Day 1 & Day 2) alongside a catalog stop.
    cp = client.post(
        f"/api/itinerary/{tid}/custom-places",
        json={"name": "Boutique Hotel Rest", "type": "other", "visit_duration_min": 60},
    ).json()
    cp_id = cp["id"]
    attr_id = cp["attraction"]["attraction_id"]

    saved = client.put(
        f"/api/itinerary/{tid}/schedule",
        json={
            "expected_version": 0,
            "auto_reflow_days": ["2026-12-01", "2026-12-02"],
            "days": [
                {
                    "date": "2026-12-01",
                    "items": [
                        {"attraction_id": "khoo-kongsi", "locked": False},
                        {"attraction_id": attr_id, "locked": True},
                    ],
                },
                {
                    "date": "2026-12-02",
                    "items": [
                        {"attraction_id": attr_id, "visit_duration_min": 90, "locked": True},
                    ],
                },
            ],
        },
    )
    assert saved.status_code == 200, saved.text
    v1 = check_snapshot(saved.json(), trip)
    assert v1.days[0].items[1].travel_time_status == "unavailable"
    assert v1.days[0].items[1].item_id != v1.days[1].items[0].item_id

    # Update custom place with geocoded coordinates, historical type, and notes -> syncs both occurrences!
    patched = client.patch(
        f"/api/itinerary/{tid}/custom-places/{cp_id}",
        json={
            "name": "Heritage Hotel Rest",
            "type": "historical",
            "visit_duration_min": 75,
            "lat": geo.lat,
            "lng": geo.lng,
            "coord_source": geo.source,
            "notes": "Check-in desk on ground floor",
            "expected_version": 1,
        },
    )
    assert patched.status_code == 200, patched.text
    mutation = assert_matches_schema(patched.json(), CustomPlaceMutationResponse)
    assert mutation.itinerary is not None
    v2 = check_snapshot(mutation.itinerary.model_dump(mode="json"), trip)
    assert v2.version == 2

    day1_hotel = v2.days[0].items[1]
    day2_hotel = v2.days[1].items[0]
    assert day1_hotel.attraction.name == "Heritage Hotel Rest"
    assert day1_hotel.attraction.notes == "Check-in desk on ground floor"
    # Day 1 used the default 60m -> updated to new default 75m; Day 2 had per-visit 90m override -> preserved!
    assert day1_hotel.attraction.visit_duration_min == 75
    assert day2_hotel.attraction.visit_duration_min == 90
    # Coordinates now exist -> route time from Khoo Kongsi is now available!
    assert day1_hotel.travel_time_status == "available"
    assert day1_hotel.travel_time_from_previous_min is not None
    # Type became "historical" -> automatically received responsible-travel reminders.
    assert day1_hotel.reminders


def test_smart_auto_reflow_respects_pinned_locks_and_moves_dragged_locks(
    client: TestClient,
    make_trip: Callable[..., dict[str, Any]],
    test_engine: Engine,
) -> None:
    """Dragging reorders chronologically, keeps unmoved locks fixed, and preserves journal item_ids."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-02")
    tid = trip["id"]

    # Generate v1 with two stops, then lock one stop at 09:00 on Day 1.
    v1 = check_snapshot(
        generate(
            client,
            tid,
            attractions=[
                {"attraction_id": "khoo-kongsi", "user_priority": 1},
                {"attraction_id": "chew-jetty", "user_priority": 2},
                {"attraction_id": "fort-cornwallis", "user_priority": 3},
            ],
        ).json(),
        trip,
    )
    items_v1 = all_items(v1)
    first_stop, second_stop, third_stop = items_v1[0], items_v1[1], items_v1[2]

    # Pin first_stop at 10:30 on Day 1 via single-item PATCH (also testing duration & priority update).
    v2_resp = client.patch(
        f"/api/itinerary/{tid}/items/{first_stop.item_id}",
        json={
            "day": "2026-12-01",
            "start_time": "10:30:00",
            "visit_duration_min": 60,
            "priority": "low",
            "locked": True,
            "expected_version": 1,
        },
    )
    assert v2_resp.status_code == 200, v2_resp.text
    v2 = check_snapshot(v2_resp.json(), trip)
    pinned = next(it for it in all_items(v2) if it.item_id == first_stop.item_id)
    assert (str(pinned.start_time), str(pinned.end_time), pinned.priority, pinned.locked) == (
        "10:30:00",
        "11:30:00",
        "low",
        True,
    )

    # Drag second_stop BEFORE pinned (10:30) and third_stop AFTER pinned on Day 1.
    # Because first_stop is NOT in moved_item_ids, it stays pinned at 10:30!
    reordered = client.put(
        f"/api/itinerary/{tid}/schedule",
        json={
            "expected_version": 2,
            "auto_reflow_days": ["2026-12-01", "2026-12-02"],
            "moved_item_ids": [second_stop.item_id, third_stop.item_id],
            "days": [
                {
                    "date": "2026-12-01",
                    "items": [
                        {
                            "item_id": second_stop.item_id,
                            "attraction_id": second_stop.attraction.attraction_id,
                            "visit_duration_min": 45,
                            "locked": False,
                        },
                        {
                            "item_id": first_stop.item_id,
                            "attraction_id": first_stop.attraction.attraction_id,
                            "visit_duration_min": 60,
                            "locked": True,
                        },
                        {
                            "item_id": third_stop.item_id,
                            "attraction_id": third_stop.attraction.attraction_id,
                            "locked": False,
                        },
                    ],
                },
                {"date": "2026-12-02", "items": []},
            ],
        },
    )
    assert reordered.status_code == 200, reordered.text
    v3 = check_snapshot(reordered.json(), trip)
    assert v3.change_kind == "schedule_updated"
    day1_ids = [it.item_id for it in v3.days[0].items]
    assert day1_ids == [second_stop.item_id, first_stop.item_id, third_stop.item_id]
    # Unmoved locked stop stayed pinned at 10:30!
    assert str(v3.days[0].items[1].start_time) == "10:30:00"
    assert v3.days[0].items[2].start_time > v3.days[0].items[1].end_time

    # Actively dragging the locked stop itself to Day 2 moves it cleanly.
    drag_locked = client.put(
        f"/api/itinerary/{tid}/schedule",
        json={
            "expected_version": 3,
            "auto_reflow_days": ["2026-12-01", "2026-12-02"],
            "moved_item_ids": [first_stop.item_id],
            "days": [
                {
                    "date": "2026-12-01",
                    "items": [
                        {
                            "item_id": second_stop.item_id,
                            "attraction_id": second_stop.attraction.attraction_id,
                            "visit_duration_min": 45,
                            "locked": False,
                        },
                        {
                            "item_id": third_stop.item_id,
                            "attraction_id": third_stop.attraction.attraction_id,
                            "locked": False,
                        },
                    ],
                },
                {
                    "date": "2026-12-02",
                    "items": [
                        {
                            "item_id": first_stop.item_id,
                            "attraction_id": first_stop.attraction.attraction_id,
                            "visit_duration_min": 60,
                            "locked": True,
                        }
                    ],
                },
            ],
        },
    )
    assert drag_locked.status_code == 200, drag_locked.text
    v4 = check_snapshot(drag_locked.json(), trip)
    assert [it.item_id for it in v4.days[1].items] == [first_stop.item_id]
    assert str(v4.days[1].items[0].start_time) == "09:00:00"

    # Journal soft-reference check: item_id is still current on its new day (2026-12-02).
    with Session(test_engine) as session:
        authorized = get_trip_for_user(session, tid, 1)
        ref = service.resolve_item_reference(session, authorized, first_stop.item_id)
        assert (ref.status, ref.version, ref.day.isoformat()) == ("current", 4, "2026-12-02")


def test_generate_and_cross_city_replan_with_custom_places(
    client: TestClient,
    make_trip: Callable[..., dict[str, Any]],
) -> None:
    """Same-city generate keeps locked custom places; destination change triggers 409 then /replan."""
    trip = make_trip(destination="Penang", start_date="2026-12-01", end_date="2026-12-02")
    tid = trip["id"]

    cp_locked = client.post(
        f"/api/itinerary/{tid}/custom-places",
        json={"name": "Penang Ferry Check-in", "visit_duration_min": 45},
    ).json()
    cp_unlocked = client.post(
        f"/api/itinerary/{tid}/custom-places",
        json={"name": "Chulia Hawker Supper", "type": "market", "visit_duration_min": 60},
    ).json()

    # Bootstrap with locked custom place, then run POST /generate including unlocked custom place + catalog.
    v1 = client.post(
        f"/api/itinerary/{tid}/items",
        json={
            "expected_version": 0,
            "attraction_id": cp_locked["attraction"]["attraction_id"],
            "day": "2026-12-01",
            "start_time": "09:00:00",
        },
    ).json()
    locked_item_id = v1["days"][0]["items"][0]["item_id"]

    v2_resp = generate(
        client,
        tid,
        expected_version=1,
        attractions=[
            {"attraction_id": cp_unlocked["attraction"]["attraction_id"], "user_priority": 1},
            {"attraction_id": "khoo-kongsi", "user_priority": 2},
        ],
    )
    assert v2_resp.status_code == 200, v2_resp.text
    v2 = check_snapshot(v2_resp.json(), trip)
    scheduled_ids = {it.attraction.attraction_id for it in all_items(v2)}
    assert {
        cp_locked["attraction"]["attraction_id"],
        cp_unlocked["attraction"]["attraction_id"],
        "khoo-kongsi",
    } <= scheduled_ids

    # Switch trip destination to Ipoh -> locked Penang custom place blocks normal generate (409),
    # and explicit /replan releases it cleanly.
    updated_trip = client.patch(f"/api/trips/{tid}", json={"destination": "Ipoh"}).json()
    assert generate(client, tid, expected_version=2).status_code == 409

    replanned = client.post(
        f"/api/itinerary/{tid}/replan",
        json={
            "expected_version": 2,
            "expected_trip_updated_at": updated_trip["updated_at"],
            "release_item_ids": [locked_item_id],
            "attractions": [],
        },
    )
    assert replanned.status_code == 200, replanned.text
    v3 = check_snapshot(replanned.json(), updated_trip)
    assert v3.version == 3
    assert locked_item_id not in {it.item_id for it in all_items(v3)}


def test_destination_synonyms_schedule_integrity_and_unsupported_destination_guards(
    client: TestClient,
    make_trip: Callable[..., dict[str, Any]],
) -> None:
    """Custom places survive destination synonyms, schedule rejects duplicate item_ids/dates, and TC-03 rejects non-Malaysia."""
    # 1. Synonym equivalence ("Pulau Pinang" -> "Penang"): custom places remain visible and schedulable.
    trip = make_trip(destination="Pulau Pinang", start_date="2026-12-01", end_date="2026-12-02")
    tid = trip["id"]
    cp = client.post(
        f"/api/itinerary/{tid}/custom-places",
        json={"name": "Armenian Street Tea House", "visit_duration_min": 60},
    )
    assert cp.status_code == 201, cp.text
    cp_attr_id = cp.json()["attraction"]["attraction_id"]

    renamed = client.patch(f"/api/trips/{tid}", json={"destination": "Penang"})
    assert renamed.status_code == 200
    listed = client.get(f"/api/itinerary/{tid}/custom-places")
    assert listed.status_code == 200
    assert [entry["attraction"]["attraction_id"] for entry in listed.json()] == [cp_attr_id]

    v1_resp = client.put(
        f"/api/itinerary/{tid}/schedule",
        json={
            "expected_version": 0,
            "auto_reflow_days": ["2026-12-01"],
            "days": [
                {"date": "2026-12-01", "items": [{"attraction_id": cp_attr_id, "locked": True}]},
                {"date": "2026-12-02", "items": []},
            ],
        },
    )
    assert v1_resp.status_code == 200, v1_resp.text
    first_item_id = v1_resp.json()["days"][0]["items"][0]["item_id"]

    # 2. Duplicate item_id across two days must return 422 instead of corrupting activity rows.
    dup_item = client.put(
        f"/api/itinerary/{tid}/schedule",
        json={
            "expected_version": 1,
            "auto_reflow_days": ["2026-12-01", "2026-12-02"],
            "days": [
                {"date": "2026-12-01", "items": [{"item_id": first_item_id, "attraction_id": cp_attr_id}]},
                {"date": "2026-12-02", "items": [{"item_id": first_item_id, "attraction_id": cp_attr_id}]},
            ],
        },
    )
    assert dup_item.status_code == 422

    # 3. Duplicate day dates in request.days must return 422 instead of silently overwriting a day.
    dup_day = client.put(
        f"/api/itinerary/{tid}/schedule",
        json={
            "expected_version": 1,
            "days": [
                {"date": "2026-12-01", "items": [{"item_id": first_item_id, "attraction_id": cp_attr_id}]},
                {"date": "2026-12-01", "items": []},
                {"date": "2026-12-02", "items": []},
            ],
        },
    )
    assert dup_day.status_code == 422

    # 4. Out-of-catalog destination ("Russia", TC-03) allows GET /custom-places ([]) and rejects POST /custom-places & geocode with 422.
    foreign_trip = make_trip(destination="Russia", start_date="2026-12-01", end_date="2026-12-02")
    ftid = foreign_trip["id"]
    assert client.get(f"/api/itinerary/{ftid}/custom-places").status_code == 200
    assert client.get(f"/api/itinerary/{ftid}/custom-places").json() == []
    assert client.post(f"/api/itinerary/{ftid}/custom-places", json={"name": "Red Square"}).status_code == 422
    assert client.post(f"/api/itinerary/{ftid}/custom-places/geocode", json={"query": "Moscow"}).status_code == 422
