"""Tests for version history and the journal's item references (M3 phase 2)."""

from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlmodel import Session

from app.itinerary import service
from app.itinerary.schemas import ItemReference, ItineraryVersionPage
from tests.contract_helpers import assert_matches_schema


def generate(client: TestClient, trip_id: int, expected_version: int, attractions: list[str]):
    """Generate with the given catalog IDs and return the JSON body."""
    response = client.post(
        "/api/itinerary/generate",
        json={
            "trip_id": trip_id,
            "expected_version": expected_version,
            "attractions": [{"attraction_id": item} for item in attractions],
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def item_ids(snapshot: dict[str, Any]) -> dict[str, int]:
    """attraction_id -> item_id of a snapshot."""
    return {
        item["attraction"]["attraction_id"]: item["item_id"]
        for day in snapshot["days"]
        for item in day["items"]
    }


def make_versions(client: TestClient, trip_id: int, count: int) -> None:
    """Create versions 1..count (each regeneration is a new version)."""
    for version in range(count):
        generate(client, trip_id, version, ["khoo-kongsi"])


# ----- GET /{trip_id}/versions -----


def test_version_list_is_empty_before_generation(client: TestClient, trip: dict[str, Any]) -> None:
    """No itinerary yet: an empty page, not 404."""
    response = client.get(f"/api/itinerary/{trip['id']}/versions")
    assert response.status_code == 200
    assert response.json() == {"items": [], "next_cursor": None, "has_more": False}


def test_versions_are_listed_newest_first_across_pages(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Pages walk every version once, newest first, and only the newest is current."""
    make_versions(client, trip["id"], 5)
    seen: list[int] = []
    current: list[int] = []
    cursor = None
    while True:
        url = f"/api/itinerary/{trip['id']}/versions?limit=2"
        if cursor:
            url += f"&cursor={cursor}"
        page = assert_matches_schema(client.get(url).json(), ItineraryVersionPage)
        seen += [item.version for item in page.items]
        current += [item.version for item in page.items if item.is_current]
        if not page.has_more:
            break
        cursor = page.next_cursor
    assert seen == [5, 4, 3, 2, 1]
    assert current == [5]


def test_versions_saved_while_paging_do_not_repeat_items(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """The cursor keeps the first page's upper bound."""
    make_versions(client, trip["id"], 3)
    first = client.get(f"/api/itinerary/{trip['id']}/versions?limit=2").json()
    assert [item["version"] for item in first["items"]] == [3, 2]
    generate(client, trip["id"], 3, ["entopia"])
    second = client.get(
        f"/api/itinerary/{trip['id']}/versions?limit=2&cursor={first['next_cursor']}"
    ).json()
    assert [item["version"] for item in second["items"]] == [1]
    assert second["has_more"] is False


def test_version_cursor_errors(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """A damaged cursor, another trip's cursor or an attraction cursor is 422."""
    first, second = make_trip(), make_trip()
    make_versions(client, first["id"], 3)
    cursor = client.get(f"/api/itinerary/{first['id']}/versions?limit=1").json()["next_cursor"]
    catalog_cursor = client.get(
        f"/api/itinerary/attractions?trip_id={first['id']}&limit=1"
    ).json()["next_cursor"]
    for trip_id, bad_cursor in (
        (second["id"], cursor),
        (first["id"], catalog_cursor),
        (first["id"], "not-a-cursor"),
        (first["id"], cursor[:-4] + "AAAA"),
    ):
        response = client.get(f"/api/itinerary/{trip_id}/versions?cursor={bad_cursor}")
        assert response.status_code == 422
        assert response.json()["detail"][0]["loc"] == ["query", "cursor"]


@pytest.mark.parametrize("query", ["limit=0", "limit=101"])
def test_version_page_size_is_bounded(
    client: TestClient, trip: dict[str, Any], query: str
) -> None:
    """limit must be 1..100."""
    assert client.get(f"/api/itinerary/{trip['id']}/versions?{query}").status_code == 422


# ----- GET /{trip_id}/versions/{version} -----


def test_old_versions_stay_exactly_as_saved(client: TestClient, trip: dict[str, Any]) -> None:
    """Editing creates a new version; reading version 1 still gives the original."""
    original = generate(client, trip["id"], 0, ["khoo-kongsi"])
    item_id = item_ids(original)["khoo-kongsi"]
    client.patch(
        f"/api/itinerary/{trip['id']}/items/{item_id}",
        json={"start_time": "15:00:00", "expected_version": 1},
    )
    old = client.get(f"/api/itinerary/{trip['id']}/versions/1")
    assert old.status_code == 200
    assert old.json() == original
    newest = client.get(f"/api/itinerary/{trip['id']}/versions/2").json()
    assert newest == client.get(f"/api/itinerary/{trip['id']}").json()


def test_missing_and_invalid_versions(client: TestClient, trip: dict[str, Any]) -> None:
    """Unknown version 404, version 0 is 422, another user's trip is 404."""
    generate(client, trip["id"], 0, ["khoo-kongsi"])
    missing = client.get(f"/api/itinerary/{trip['id']}/versions/9")
    assert missing.status_code == 404
    assert missing.json() == {"detail": "Itinerary version not found"}
    assert client.get(f"/api/itinerary/{trip['id']}/versions/0").status_code == 422


def test_other_users_history_is_hidden(client: TestClient, other_users_trip_id: int) -> None:
    """History endpoints never reveal another user's trip."""
    for path in ("versions", "versions/1"):
        response = client.get(f"/api/itinerary/{other_users_trip_id}/{path}")
        assert response.status_code == 404
        assert response.json() == {"detail": "Trip not found"}


def test_history_endpoints_need_login(client: TestClient, logged_out: None) -> None:
    """401 without login."""
    assert client.get("/api/itinerary/1/versions").status_code == 401
    assert client.get("/api/itinerary/1/versions/1").status_code == 401


def test_reading_history_never_creates_versions(client: TestClient, trip: dict[str, Any]) -> None:
    """GET calls are read-only."""
    generate(client, trip["id"], 0, ["khoo-kongsi"])
    for _ in range(2):
        client.get(f"/api/itinerary/{trip['id']}/versions")
        client.get(f"/api/itinerary/{trip['id']}/versions/1")
    assert client.get(f"/api/itinerary/{trip['id']}").json()["version"] == 1


# ----- resolve_item_reference (public service for the journal) -----


def trip_read(test_engine: Engine, trip_id: int, user_id: int = 1):
    """Look up an authorized trip the way another module would."""
    from app.trips.service import get_trip_for_user

    with Session(test_engine) as session:
        return get_trip_for_user(session, trip_id, user_id)


def resolve(test_engine: Engine, trip: Any, item_id: int | None) -> ItemReference:
    """Call the public function with a fresh session."""
    with Session(test_engine) as session:
        return service.resolve_item_reference(session, trip, item_id)


def test_item_reference_covers_all_four_states(
    client: TestClient,
    make_trip: Callable[..., dict[str, Any]],
    test_engine: Engine,
) -> None:
    """current, historical, missing (also for another trip's ID) and unlinked."""
    trip = make_trip()
    other = make_trip()
    first = generate(client, trip["id"], 0, ["khoo-kongsi", "entopia"])
    ids = item_ids(first)
    generate(client, trip["id"], 1, ["khoo-kongsi"])  # entopia is removed in version 2
    other_ids = item_ids(generate(client, other["id"], 0, ["penang-hill"]))
    authorized = trip_read(test_engine, trip["id"])

    current = resolve(test_engine, authorized, ids["khoo-kongsi"])
    assert (current.status, current.version) == ("current", 2)
    assert current.day is not None

    historical = resolve(test_engine, authorized, ids["entopia"])
    assert (historical.status, historical.version) == ("historical", 1)

    assert resolve(test_engine, authorized, other_ids["penang-hill"]).status == "missing"
    assert resolve(test_engine, authorized, 999999).model_dump() == {
        "item_id": 999999, "version": None, "day": None, "status": "missing",
    }
    assert resolve(test_engine, authorized, None).status == "unlinked"


def test_item_reference_without_itinerary_is_missing(
    client: TestClient, trip: dict[str, Any], test_engine: Engine
) -> None:
    """A trip that was never planned has no items to link."""
    authorized = trip_read(test_engine, trip["id"])
    assert resolve(test_engine, authorized, 1).status == "missing"


def test_get_itinerary_version_service(
    client: TestClient, trip: dict[str, Any], test_engine: Engine
) -> None:
    """The public function returns a snapshot or None."""
    generate(client, trip["id"], 0, ["khoo-kongsi"])
    authorized = trip_read(test_engine, trip["id"])
    with Session(test_engine) as session:
        assert service.get_itinerary_version(session, authorized, 1).version == 1
        assert service.get_itinerary_version(session, authorized, 2) is None
