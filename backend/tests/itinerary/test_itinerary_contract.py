"""Contract tests for /api/itinerary.

These tests check the API contract, not the example attractions, so they must
keep passing after the stub logic in app/itinerary/service.py is replaced.
"""

from datetime import date, timedelta
from typing import Any

from fastapi.testclient import TestClient

from app.itinerary.schemas import Itinerary
from tests.contract_helpers import assert_matches_schema

# Kinds of places that must always come with responsible-travel reminders.
TYPES_NEEDING_REMINDERS = {"historical", "protected_area", "wildlife"}


def check_itinerary(data: Any, trip: dict[str, Any]) -> Itinerary:
    """Validate an itinerary response and the rules every itinerary follows."""
    itinerary = assert_matches_schema(data, Itinerary)
    assert itinerary.trip_id == trip["id"]

    # One day per date from start_date to end_date, in order.
    start = date.fromisoformat(trip["start_date"])
    end = date.fromisoformat(trip["end_date"])
    expected_dates = [start + timedelta(days=n) for n in range((end - start).days + 1)]
    assert [day.date for day in itinerary.days] == expected_dates

    item_ids = []
    for day in itinerary.days:
        starts = [item.start_time for item in day.items]
        assert starts == sorted(starts)
        for index, item in enumerate(day.items):
            item_ids.append(item.item_id)
            assert item.end_time >= item.start_time
            if index == 0:
                assert item.travel_time_status == "not_applicable"
            if item.travel_time_status != "available":
                assert item.travel_time_from_previous_min is None
            else:
                assert item.travel_time_from_previous_min is not None
                assert item.travel_time_source
            if item.attraction.opening_hours is None:
                assert item.attraction.opening_hours_status == "unavailable"
            if item.attraction.type in TYPES_NEEDING_REMINDERS:
                assert item.reminders, f"{item.attraction.type} needs reminders"

    assert len(item_ids) == len(set(item_ids)), "item_id values must be unique"
    for conflict in itinerary.conflicts:
        assert conflict.item_ids
        assert set(conflict.item_ids) <= set(item_ids)
    return itinerary


def all_items(itinerary: Itinerary) -> list[tuple[date, Any]]:
    """Return (date, item) pairs for every item in the itinerary."""
    return [(day.date, item) for day in itinerary.days for item in day.items]


def generate(client: TestClient, trip: dict[str, Any], attractions: list[dict]) -> Itinerary:
    """Call POST /generate and validate the result."""
    response = client.post(
        "/api/itinerary/generate", json={"trip_id": trip["id"], "attractions": attractions}
    )
    assert response.status_code == 200, response.text
    return check_itinerary(response.json(), trip)


# ----- POST /generate -----


def test_generate(client: TestClient, trip: dict[str, Any]) -> None:
    """Chosen attractions are scheduled with the priority the user picked."""
    itinerary = generate(
        client,
        trip,
        [
            {"attraction_id": "attr-old-town", "user_priority": 1},
            {"attraction_id": "attr-nature-park", "user_priority": 3},
            {"attraction_id": "attr-museum"},
        ],
    )

    priorities = {item.attraction.attraction_id: item.priority for _, item in all_items(itinerary)}
    assert priorities["attr-old-town"] == "high"
    assert priorities["attr-nature-park"] == "low"


def test_generate_without_attractions(client: TestClient, trip: dict[str, Any]) -> None:
    """An empty attraction list is allowed; the service chooses."""
    generate(client, trip, [])


def test_generate_rejects_invalid_priority(client: TestClient, trip: dict[str, Any]) -> None:
    """user_priority must be 1, 2 or 3."""
    response = client.post(
        "/api/itinerary/generate",
        json={"trip_id": trip["id"], "attractions": [{"attraction_id": "a", "user_priority": 4}]},
    )
    assert response.status_code == 422


# ----- GET /{trip_id} -----


def test_get_itinerary(client: TestClient, trip: dict[str, Any]) -> None:
    """After generating, the current itinerary can be read."""
    generate(client, trip, [])

    response = client.get(f"/api/itinerary/{trip['id']}")

    assert response.status_code == 200
    check_itinerary(response.json(), trip)


# ----- PATCH /{trip_id}/items/{item_id} -----


def get_current(client: TestClient, trip: dict[str, Any]) -> Itinerary:
    """Generate an itinerary, then return the current version."""
    generate(client, trip, [])
    response = client.get(f"/api/itinerary/{trip['id']}")
    return check_itinerary(response.json(), trip)


def test_update_item_time_and_lock(client: TestClient, trip: dict[str, Any]) -> None:
    """start_time and locked change, the visit length stays, version goes up."""
    current = get_current(client, trip)
    _, item = all_items(current)[0]
    duration = (item.end_time.hour * 60 + item.end_time.minute) - (
        item.start_time.hour * 60 + item.start_time.minute
    )

    response = client.patch(
        f"/api/itinerary/{trip['id']}/items/{item.item_id}",
        json={"start_time": "08:00:00", "locked": True},
    )

    assert response.status_code == 200
    updated = check_itinerary(response.json(), trip)
    assert updated.version > current.version
    changed = {i.item_id: i for _, i in all_items(updated)}[item.item_id]
    assert changed.locked is True
    assert changed.start_time.isoformat() == "08:00:00"
    assert (changed.end_time.hour * 60 + changed.end_time.minute) - 8 * 60 == duration


def test_update_item_moves_day(client: TestClient, trip: dict[str, Any]) -> None:
    """Changing day moves the item to that date."""
    current = get_current(client, trip)
    _, item = all_items(current)[0]

    response = client.patch(
        f"/api/itinerary/{trip['id']}/items/{item.item_id}", json={"day": trip["end_date"]}
    )

    assert response.status_code == 200
    updated = check_itinerary(response.json(), trip)
    new_dates = {i.item_id: d for d, i in all_items(updated)}
    assert new_dates[item.item_id].isoformat() == trip["end_date"]


def test_update_item_rejects_day_outside_trip(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """An item cannot be moved to a date outside the trip."""
    current = get_current(client, trip)
    _, item = all_items(current)[0]

    response = client.patch(
        f"/api/itinerary/{trip['id']}/items/{item.item_id}", json={"day": "2027-01-01"}
    )

    assert response.status_code == 422


def test_update_unknown_item_returns_404(client: TestClient, trip: dict[str, Any]) -> None:
    """An unknown item_id returns 404."""
    get_current(client, trip)

    response = client.patch(
        f"/api/itinerary/{trip['id']}/items/999999", json={"locked": True}
    )

    assert response.status_code == 404
    assert response.json() == {"detail": "Itinerary item not found"}


# ----- 404 and 401 -----


def trip_requests(trip_id: int) -> list[tuple[str, str, dict[str, Any] | None]]:
    """Every endpoint that takes a trip_id, as (method, url, json body)."""
    return [
        ("POST", "/api/itinerary/generate", {"trip_id": trip_id, "attractions": []}),
        ("GET", f"/api/itinerary/{trip_id}", None),
        ("PATCH", f"/api/itinerary/{trip_id}/items/1", {"locked": True}),
    ]


def test_missing_trip_returns_404(client: TestClient) -> None:
    """An unknown trip returns 404 "Trip not found"."""
    for method, url, body in trip_requests(999999):
        response = client.request(method, url, json=body)
        assert response.status_code == 404, url
        assert response.json() == {"detail": "Trip not found"}


def test_other_users_trip_returns_404(
    client: TestClient, other_users_trip_id: int
) -> None:
    """Another user's trip behaves as if it does not exist."""
    for method, url, body in trip_requests(other_users_trip_id):
        response = client.request(method, url, json=body)
        assert response.status_code == 404, url
        assert response.json() == {"detail": "Trip not found"}


def test_endpoints_require_login(client: TestClient, logged_out: None) -> None:
    """Without login every endpoint except ping returns 401."""
    for method, url, body in trip_requests(1):
        assert client.request(method, url, json=body).status_code == 401, url
    assert client.get("/api/itinerary/ping").status_code == 200
