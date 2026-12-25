"""Exercise the shared Trip API through HTTP with a temporary SQLite database."""

from collections.abc import Generator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlmodel import Session

from app.core.auth import get_current_user
from app.main import app
from app.trips.service import get_trip_for_user
from app.users.models import User
from app.users.schemas import UserRead

# Test setup only: feature modules themselves must never import users.models.


def make_trip_payload(**overrides: Any) -> dict[str, Any]:
    """Return a valid trip request, with any fields replaced by overrides."""
    payload: dict[str, Any] = {
        "origin": "Kuala Lumpur",
        "destination": "Penang",
        "start_date": "2026-12-01",
        "end_date": "2026-12-05",
        "travellers": 2,
        "budget": 1500.0,
        "interests": ["nature", "local markets"],
        "request_text": "A relaxing food trip for two.",
    }
    payload.update(overrides)
    return payload


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    """Start the app (which seeds the built-in accounts) signed in as Test User (ID 1)."""
    with TestClient(app) as test_client:
        response = test_client.post(
            "/api/users/login", json={"email": "test@taoas.local", "password": "123456"}
        )
        assert response.status_code == 200, response.text
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def other_user(client: TestClient, test_engine: Engine) -> UserRead:
    """Create a second account so ownership rules can be tested."""
    with Session(test_engine) as session:
        user = User(name="Other User", email="other@example.com")
        session.add(user)
        session.commit()
        session.refresh(user)
        return UserRead.model_validate(user)


def log_in_as(user: UserRead) -> None:
    """Make every following request act as the given user."""
    app.dependency_overrides[get_current_user] = lambda: user


def test_create_trip(client: TestClient) -> None:
    """Creating a trip stores every field and returns it with 201."""
    response = client.post("/api/trips", json=make_trip_payload())

    assert response.status_code == 201
    data = response.json()
    assert data["id"] >= 1
    assert data["user_id"] == 1
    assert data["origin"] == "Kuala Lumpur"
    assert data["destination"] == "Penang"
    assert data["start_date"] == "2026-12-01"
    assert data["end_date"] == "2026-12-05"
    assert data["travellers"] == 2
    assert data["budget"] == 1500.0
    assert data["currency"] == "MYR"
    assert data["interests"] == ["nature", "local markets"]
    assert data["request_text"] == "A relaxing food trip for two."
    assert data["created_at"]
    assert data["updated_at"]


def test_create_trip_uses_defaults(client: TestClient) -> None:
    """Optional fields fall back to their documented defaults."""
    payload = make_trip_payload()
    for field_name in ("travellers", "interests", "request_text"):
        del payload[field_name]

    response = client.post("/api/trips", json=payload)

    assert response.status_code == 201
    data = response.json()
    assert data["travellers"] == 1
    assert data["currency"] == "MYR"
    assert data["interests"] == []
    assert data["request_text"] is None


def test_create_trip_ignores_user_id_in_body(
    client: TestClient, other_user: UserRead
) -> None:
    """The owner always comes from login, never from the request body."""
    response = client.post(
        "/api/trips", json=make_trip_payload(user_id=other_user.id)
    )

    assert response.status_code == 201
    assert response.json()["user_id"] == 1


@pytest.mark.parametrize(
    "overrides",
    [
        {"travellers": 0},
        {"budget": -1},
        {"origin": ""},
        {"interests": "nature"},
    ],
)
def test_create_trip_rejects_invalid_fields(
    client: TestClient, overrides: dict[str, Any]
) -> None:
    """Invalid travellers, budget, text, or interests return 422."""
    response = client.post("/api/trips", json=make_trip_payload(**overrides))

    assert response.status_code == 422


def test_create_trip_rejects_end_before_start(client: TestClient) -> None:
    """A trip cannot end before it starts."""
    response = client.post(
        "/api/trips",
        json=make_trip_payload(start_date="2026-12-05", end_date="2026-12-01"),
    )

    assert response.status_code == 422
    assert "end_date must not be before start_date" in response.text


def test_create_trip_allows_same_day_trip(client: TestClient) -> None:
    """A one-day trip may start and end on the same date."""
    response = client.post(
        "/api/trips",
        json=make_trip_payload(start_date="2026-12-01", end_date="2026-12-01"),
    )

    assert response.status_code == 201


def test_list_trips_returns_only_own_trips(
    client: TestClient, other_user: UserRead
) -> None:
    """Each user only sees their own trips."""
    client.post("/api/trips", json=make_trip_payload(destination="Penang"))
    client.post("/api/trips", json=make_trip_payload(destination="Melaka"))
    log_in_as(other_user)
    client.post("/api/trips", json=make_trip_payload(destination="Ipoh"))
    app.dependency_overrides.clear()

    response = client.get("/api/trips")

    assert response.status_code == 200
    destinations = [trip["destination"] for trip in response.json()]
    assert destinations == ["Penang", "Melaka"]


def test_list_trips_empty(client: TestClient) -> None:
    """A user without trips gets an empty list."""
    response = client.get("/api/trips")

    assert response.status_code == 200
    assert response.json() == []


def test_get_trip(client: TestClient) -> None:
    """A user can read their own trip by ID."""
    created = client.post("/api/trips", json=make_trip_payload()).json()

    response = client.get(f"/api/trips/{created['id']}")

    assert response.status_code == 200
    assert response.json() == created


def test_get_missing_trip_returns_404(client: TestClient) -> None:
    """An unknown trip ID returns 404."""
    response = client.get("/api/trips/999")

    assert response.status_code == 404
    assert response.json() == {"detail": "Trip not found"}


def test_update_trip(client: TestClient) -> None:
    """PATCH changes only the fields sent and refreshes updated_at."""
    created = client.post("/api/trips", json=make_trip_payload()).json()

    response = client.patch(
        f"/api/trips/{created['id']}",
        json={"budget": 2000, "interests": ["beaches"], "request_text": None},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["budget"] == 2000
    assert data["interests"] == ["beaches"]
    assert data["request_text"] is None
    assert data["destination"] == created["destination"]
    assert data["start_date"] == created["start_date"]
    assert data["created_at"] == created["created_at"]
    assert data["updated_at"] >= created["updated_at"]
    assert client.get(f"/api/trips/{created['id']}").json() == data


def test_update_trip_rejects_null_for_required_field(client: TestClient) -> None:
    """Required fields cannot be cleared with null."""
    created = client.post("/api/trips", json=make_trip_payload()).json()

    response = client.patch(f"/api/trips/{created['id']}", json={"origin": None})

    assert response.status_code == 422
    assert "origin cannot be null" in response.text


def test_update_trip_rejects_both_dates_reversed(client: TestClient) -> None:
    """PATCH with both dates reversed returns 422."""
    created = client.post("/api/trips", json=make_trip_payload()).json()

    response = client.patch(
        f"/api/trips/{created['id']}",
        json={"start_date": "2026-12-10", "end_date": "2026-12-09"},
    )

    assert response.status_code == 422
    assert "end_date must not be before start_date" in response.text


@pytest.mark.parametrize(
    "changes",
    [
        {"start_date": "2026-12-06"},  # after the stored end_date 2026-12-05
        {"end_date": "2026-11-30"},  # before the stored start_date 2026-12-01
    ],
)
def test_update_trip_rejects_single_date_conflicting_with_stored_date(
    client: TestClient, changes: dict[str, str]
) -> None:
    """Changing only one date is checked against the trip's other stored date."""
    created = client.post("/api/trips", json=make_trip_payload()).json()

    response = client.patch(f"/api/trips/{created['id']}", json=changes)

    assert response.status_code == 422
    assert response.json() == {
        "detail": [
            {
                "type": "value_error",
                "loc": ["body", "end_date"],
                "msg": "end_date must not be before start_date",
            }
        ]
    }
    unchanged = client.get(f"/api/trips/{created['id']}").json()
    assert unchanged["start_date"] == created["start_date"]
    assert unchanged["end_date"] == created["end_date"]


def test_update_trip_accepts_valid_single_date(client: TestClient) -> None:
    """Moving only the end date later is allowed."""
    created = client.post("/api/trips", json=make_trip_payload()).json()

    response = client.patch(
        f"/api/trips/{created['id']}", json={"end_date": "2026-12-08"}
    )

    assert response.status_code == 200
    assert response.json()["end_date"] == "2026-12-08"


def test_delete_trip(client: TestClient) -> None:
    """A deleted trip returns 204 and is gone afterwards."""
    created = client.post("/api/trips", json=make_trip_payload()).json()

    response = client.delete(f"/api/trips/{created['id']}")

    assert response.status_code == 204
    assert client.get(f"/api/trips/{created['id']}").status_code == 404
    assert client.delete(f"/api/trips/{created['id']}").status_code == 404


def test_user_cannot_access_another_users_trip(
    client: TestClient, other_user: UserRead
) -> None:
    """Another user's trip behaves as if it does not exist."""
    created = client.post("/api/trips", json=make_trip_payload()).json()
    trip_url = f"/api/trips/{created['id']}"
    log_in_as(other_user)

    assert client.get(trip_url).status_code == 404
    assert client.patch(trip_url, json={"budget": 1}).status_code == 404
    assert client.delete(trip_url).status_code == 404
    assert client.get("/api/trips").json() == []

    app.dependency_overrides.clear()
    assert client.get(trip_url).json() == created


def test_trip_endpoints_require_login(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Without signing in every trip endpoint returns 401."""
    client.cookies.clear()

    assert client.post("/api/trips", json=make_trip_payload()).status_code == 401
    assert client.get("/api/trips").status_code == 401
    assert client.get("/api/trips/1").status_code == 401
    assert client.patch("/api/trips/1", json={"budget": 1}).status_code == 401
    assert client.delete("/api/trips/1").status_code == 401


def test_get_trip_for_user_service(
    client: TestClient, test_engine: Engine, other_user: UserRead
) -> None:
    """The public service function only returns trips owned by the given user."""
    created = client.post("/api/trips", json=make_trip_payload()).json()

    with Session(test_engine) as session:
        trip = get_trip_for_user(session, created["id"], user_id=1)
        assert trip is not None
        assert trip.destination == "Penang"
        assert trip.interests == ["nature", "local markets"]
        assert get_trip_for_user(session, created["id"], other_user.id) is None
        assert get_trip_for_user(session, 999, user_id=1) is None


def test_unchanged_patch_keeps_timestamp_and_itinerary_fresh(
    client: TestClient,
) -> None:
    """T10 / AT08: empty or identical PATCH returns 200 without bumping updated_at or staling M3."""
    created = client.post("/api/trips", json=make_trip_payload()).json()
    trip_id = created["id"]

    generated = client.post(
        "/api/itinerary/generate",
        json={
            "trip_id": trip_id,
            "expected_version": 0,
            "attractions": [
                {"attraction_id": "khoo-kongsi", "user_priority": 1},
                {"attraction_id": "chew-jetty"},
            ],
        },
    )
    assert generated.status_code == 200, generated.text
    first_item_id = generated.json()["days"][0]["items"][0]["item_id"]
    locked = client.patch(
        f"/api/itinerary/{trip_id}/items/{first_item_id}",
        json={"locked": True, "expected_version": 1},
    )
    assert locked.status_code == 200, locked.text
    assert locked.json()["version"] == 2
    assert locked.json()["is_stale"] is False

    # Empty PATCH and identical 4-field PATCH from M2 TripSetupPanel must not bump updated_at.
    for identical_payload in (
        {},
        {
            "origin": created["origin"],
            "destination": created["destination"],
            "start_date": created["start_date"],
            "end_date": created["end_date"],
        },
        {
            "travellers": created["travellers"],
            "budget": created["budget"],
            "currency": created["currency"],
            "interests": list(created["interests"]),
            "request_text": created["request_text"],
        },
    ):
        patched = client.patch(f"/api/trips/{trip_id}", json=identical_payload)
        assert patched.status_code == 200, patched.text
        assert patched.json()["updated_at"] == created["updated_at"]

    itinerary = client.get(f"/api/itinerary/{trip_id}").json()
    assert itinerary["version"] == 2
    assert itinerary["is_stale"] is False

    # Real date change must update updated_at and mark M3 stale while preserving v2 read-only.
    moved = client.patch(
        f"/api/trips/{trip_id}",
        json={"start_date": "2026-12-02", "end_date": "2026-12-06"},
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["updated_at"] != created["updated_at"]
    stale_itinerary = client.get(f"/api/itinerary/{trip_id}").json()
    assert stale_itinerary["version"] == 2
    assert stale_itinerary["is_stale"] is True

    # Explicitly clearing request_text to null is a real change, then repeating null is a no-op.
    cleared = client.patch(f"/api/trips/{trip_id}", json={"request_text": None})
    assert cleared.status_code == 200
    assert cleared.json()["request_text"] is None
    cleared_updated_at = cleared.json()["updated_at"]
    repeated_clear = client.patch(f"/api/trips/{trip_id}", json={"request_text": None})
    assert repeated_clear.status_code == 200
    assert repeated_clear.json()["updated_at"] == cleared_updated_at


def test_out_of_catalog_destination_api_boundary_and_repair(
    client: TestClient,
) -> None:
    """TC-03 boundary: free-text destination allows plan/ledger, rejects analyze/snapshot/itinerary (422), and repairs cleanly via PATCH."""
    created = client.post("/api/trips", json=make_trip_payload(destination="Penang")).json()
    trip_id = created["id"]

    patched = client.patch(f"/api/trips/{trip_id}", json={"destination": "Russia"})
    assert patched.status_code == 200
    assert patched.json()["destination"] == "Russia"

    # Catalog-dependent operations return HTTP 422 on unsupported destinations
    analyze_res = client.post(
        "/api/destination/analyze",
        json={
            "trip_id": trip_id,
            "factors": [
                {"name": "cultural_sites", "weight": 0.5},
                {"name": "natural_attractions", "weight": 0.5},
            ],
        },
    )
    assert analyze_res.status_code == 422

    itinerary_res = client.post(
        "/api/itinerary/generate",
        json={"trip_id": trip_id, "attractions": [], "expected_version": 0},
    )
    assert itinerary_res.status_code == 422

    snapshot_res = client.post(
        "/api/budget/v1/estimate",
        json={
            "trip_id": trip_id,
            "transport_mode": "flight",
            "transport_price": 200,
            "accommodation_price_per_night": 200,
            "rooms": 1,
        },
    )
    assert snapshot_res.status_code == 422

    # Category budget plan and Expense Ledger remain usable on the same trip ID
    plan_res = client.post(
        f"/api/budget/v1/{trip_id}/plan",
        json={
            "adults": 2,
            "minors": 0,
            "travel": {"total_budget": 500},
            "accommodation": {"total_budget": 600},
            "other": {"total_budget": 400},
            "expected_currency": "MYR",
        },
    )
    assert plan_res.status_code == 200

    expense_res = client.post(
        f"/api/budget/v1/{trip_id}/expenses",
        json={
            "kind": "expense",
            "category": "other",
            "amount": 125,
            "expense_date": "2026-12-01",
            "description": "Local meal",
            "traveller_name": None,
            "expected_currency": "MYR",
        },
    )
    assert expense_res.status_code == 201

    summary_res = client.get(f"/api/budget/v1/{trip_id}/summary")
    assert summary_res.status_code == 200
    assert summary_res.json()["total_expenses"] == 125

    # Repairing destination in-place via PATCH restores catalog-dependent operations while preserving ledger
    repaired = client.patch(f"/api/trips/{trip_id}", json={"destination": "Penang"})
    assert repaired.status_code == 200
    assert repaired.json()["id"] == trip_id
    assert repaired.json()["destination"] == "Penang"

    analyze_after = client.post(
        "/api/destination/analyze",
        json={
            "trip_id": trip_id,
            "factors": [
                {"name": "cultural_sites", "weight": 0.5},
                {"name": "natural_attractions", "weight": 0.5},
            ],
        },
    )
    assert analyze_after.status_code == 200
    assert client.get(f"/api/budget/v1/{trip_id}/summary").json()["total_expenses"] == 125

