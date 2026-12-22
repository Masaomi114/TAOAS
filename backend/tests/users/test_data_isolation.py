"""Two signed-in accounts never see or change each other's data, in any module."""

from collections.abc import Generator

from fastapi.testclient import TestClient
import pytest

from app.main import app
from app.users.builtin_accounts import INITIAL_PASSWORD

OWNER = "jitianjiao@student.usm.my"
OTHER = "linhuajian@student.usm.my"

TRIP = {
    "origin": "Kuala Lumpur",
    "destination": "Penang",
    "start_date": "2026-12-01",
    "end_date": "2026-12-03",
    "travellers": 2,
    "budget": 1500.0,
    "interests": ["food"],
    "request_text": None,
}


@pytest.fixture
def clients() -> Generator[tuple[TestClient, TestClient], None, None]:
    """Two browsers (separate cookie jars): the owner and another account."""
    with TestClient(app) as owner:
        other = TestClient(app)
        for client, email in ((owner, OWNER), (other, OTHER)):
            response = client.post(
                "/api/users/login", json={"email": email, "password": INITIAL_PASSWORD}
            )
            assert response.status_code == 200, response.text
        yield owner, other


def test_each_account_sees_only_its_own_trips_and_module_data(
    clients: tuple[TestClient, TestClient],
) -> None:
    """The other account gets 404 for the owner's trip in trips, destination,
    budget, itinerary and journal, and its own lists stay empty."""
    owner, other = clients
    assert owner.get("/api/users/me").json()["email"] == OWNER
    assert other.get("/api/users/me").json()["email"] == OTHER

    trip = owner.post("/api/trips", json=TRIP).json()
    trip_id = trip["id"]
    journal = owner.post("/api/journal", json={"trip_id": trip_id, "title": "Mine"}).json()
    entry = owner.post(
        f"/api/journal/{journal['journal_id']}/entries", json={"text": "Private day one", "place_name": "George Town"}
    ).json()

    assert [item["id"] for item in owner.get("/api/trips").json()] == [trip_id]
    assert other.get("/api/trips").json() == []

    for method, path, body in (
        ("GET", f"/api/trips/{trip_id}", None),
        ("PATCH", f"/api/trips/{trip_id}", {"budget": 1}),
        ("DELETE", f"/api/trips/{trip_id}", None),
        ("GET", f"/api/destination/{trip_id}/summary", None),
        ("POST", "/api/destination/analyze",
         {"trip_id": trip_id, "factors": [{"name": "weather", "weight": 1}]}),
        ("GET", f"/api/budget/{trip_id}", None),
        ("POST", "/api/budget/estimate", {"trip_id": trip_id}),
        ("GET", f"/api/itinerary/{trip_id}", None),
        ("POST", "/api/itinerary/generate", {"trip_id": trip_id}),
        ("GET", f"/api/journal/trip/{trip_id}", None),
        ("POST", "/api/journal", {"trip_id": trip_id, "title": "Not mine"}),
        ("POST", f"/api/journal/{journal['journal_id']}/entries", {"text": "Not mine", "place_name": "X"}),
        ("PATCH", f"/api/journal/entries/{entry['entry_id']}", {"text": "Changed"}),
        ("DELETE", f"/api/journal/entries/{entry['entry_id']}", None),
        ("GET", f"/api/journal/entries/{entry['entry_id']}/share-link", None),
    ):
        response = other.request(method, path, json=body)
        assert response.status_code in (404, 422), (method, path, response.status_code)
        assert response.status_code != 200

    # Nothing the other account tried changed the owner's data.
    assert owner.get(f"/api/trips/{trip_id}").json() == trip
    owner_journal = owner.get(f"/api/journal/trip/{trip_id}").json()
    assert [item["text"] for item in owner_journal["entries"]] == ["Private day one"]


def test_signing_out_and_in_as_someone_else_switches_the_data(
    clients: tuple[TestClient, TestClient],
) -> None:
    """One browser: after logout and a new login, only the new account's trips show."""
    owner, _ = clients
    owner.post("/api/trips", json=TRIP)
    assert len(owner.get("/api/trips").json()) == 1

    assert owner.post("/api/users/logout").status_code == 204
    assert owner.get("/api/trips").status_code == 401
    owner.post("/api/users/login", json={"email": OTHER, "password": INITIAL_PASSWORD})
    assert owner.get("/api/trips").json() == []
