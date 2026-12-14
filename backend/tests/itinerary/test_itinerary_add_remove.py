"""Adding and removing single visits, and the change_kind of each version."""

from collections.abc import Callable
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlmodel import Session

from app.itinerary import service
from app.trips.service import get_trip_for_user
from tests.itinerary.test_itinerary_api import all_items, check_snapshot, first_item, generate


def items_path(trip: dict[str, Any]) -> str:
    """The /items collection of a trip's itinerary."""
    return f"/api/itinerary/{trip['id']}/items"


def add(client: TestClient, trip: dict[str, Any], expected_version: int, **body: Any):
    """POST /{trip_id}/items; returns the raw response."""
    return client.post(items_path(trip), json={"expected_version": expected_version, **body})


def remove(client: TestClient, trip: dict[str, Any], item_id: int, expected_version: int):
    """DELETE /{trip_id}/items/{item_id}; returns the raw response."""
    return client.delete(f"{items_path(trip)}/{item_id}?expected_version={expected_version}")


def visit(snapshot, attraction_id: str):
    """The item of one attraction, or None."""
    return next((item for item in all_items(snapshot) if item.attraction.attraction_id == attraction_id), None)


# ----- change_kind -----


def test_every_version_says_how_it_was_made(client: TestClient, trip: dict[str, Any]) -> None:
    """generated -> item_updated -> item_added -> item_removed, also in the history list."""
    first = generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}]).json()
    assert first["change_kind"] == "generated"
    item = first_item(client, trip)
    updated = client.patch(
        f"{items_path(trip)}/{item['item_id']}", json={"locked": True, "expected_version": 1}
    ).json()
    assert updated["change_kind"] == "item_updated"
    added = add(client, trip, 2, attraction_id="entopia").json()
    assert added["change_kind"] == "item_added"
    removed = remove(client, trip, item["item_id"], 3).json()
    assert removed["change_kind"] == "item_removed"

    history = client.get(f"/api/itinerary/{trip['id']}/versions").json()["items"]
    assert [(v["version"], v["change_kind"]) for v in history] == [
        (4, "item_removed"),
        (3, "item_added"),
        (2, "item_updated"),
        (1, "generated"),
    ]
    assert client.get(f"/api/itinerary/{trip['id']}/versions/2").json() == updated


# ----- POST /{trip_id}/items -----


def test_add_at_an_exact_time_is_locked_and_saved(client: TestClient, trip: dict[str, Any]) -> None:
    """The visit goes exactly where asked, gets a new ID, is locked and is read back."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    response = add(
        client, trip, 1, attraction_id="entopia", day="2026-12-02", start_time="14:00:00",
        user_priority=1,
    )
    assert response.status_code == 200, response.text
    snapshot = check_snapshot(response.json(), trip)
    assert snapshot.version == 2
    added = visit(snapshot, "entopia")
    assert (str(added.start_time), added.locked, added.priority) == ("14:00:00", True, "high")
    assert next(day for day in snapshot.days if added in day.items).date.isoformat() == "2026-12-02"
    khoo = visit(snapshot, "khoo-kongsi")
    assert added.item_id not in (None, khoo.item_id) and len(all_items(snapshot)) == 2
    assert client.get(f"/api/itinerary/{trip['id']}").json() == response.json()


def test_add_without_a_time_finds_a_free_slot(client: TestClient, trip: dict[str, Any]) -> None:
    """Without day the best slot on any day is used; with day only, a slot on that day."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    anywhere = check_snapshot(add(client, trip, 1, attraction_id="entopia").json(), trip)
    placed = visit(anywhere, "entopia")
    window = anywhere.generation_input
    assert placed.locked and window.day_start_time <= placed.start_time
    assert placed.end_time <= window.day_end_time

    on_day = check_snapshot(
        add(client, trip, 2, attraction_id="chew-jetty", day="2026-12-04").json(), trip
    )
    jetty_day = next(day for day in on_day.days if visit_on(day, "chew-jetty"))
    assert jetty_day.date.isoformat() == "2026-12-04"


def visit_on(day, attraction_id: str) -> bool:
    """True when the day has a visit to this attraction."""
    return any(item.attraction.attraction_id == attraction_id for item in day.items)


def test_adding_to_a_full_day_is_saved_with_a_conflict(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """A manual fifth visit is not refused: the day shows a too_many_activities conflict."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-01")
    four = ["khoo-kongsi", "chew-jetty", "fort-cornwallis", "kapitan-keling-mosque"]
    generate(client, trip["id"], attractions=[{"attraction_id": a} for a in four])
    response = add(client, trip, 1, attraction_id="entopia")
    assert response.status_code == 200, response.text
    snapshot = check_snapshot(response.json(), trip)
    assert len(snapshot.days[0].items) == 5
    assert any(conflict.type == "too_many_activities" for conflict in snapshot.conflicts)


def test_add_takes_the_attraction_off_the_unscheduled_list(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """Adding a left-out attraction by hand removes it from the list."""
    from tests.itinerary.test_itinerary_api import OVERFLOW_CHOICES

    trip = make_trip(start_date="2026-12-01", end_date="2026-12-01")
    first = generate(client, trip["id"], attractions=OVERFLOW_CHOICES, overflow="unschedule").json()
    left_out = first["unscheduled"][0]["attraction"]["attraction_id"]
    added = check_snapshot(add(client, trip, 1, attraction_id=left_out).json(), trip)
    assert visit(added, left_out) is not None
    assert left_out not in {entry.attraction.attraction_id for entry in added.unscheduled}
    assert len(added.unscheduled) == len(first["unscheduled"]) - 1


def test_generation_keeps_an_added_visit(client: TestClient, trip: dict[str, Any]) -> None:
    """Added visits are locked, so planning again keeps them exactly."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    added = visit(
        check_snapshot(
            add(client, trip, 1, attraction_id="entopia", day="2026-12-03", start_time="10:00:00").json(),
            trip,
        ),
        "entopia",
    )
    again = check_snapshot(
        generate(client, trip["id"], expected_version=2, attractions=[{"attraction_id": "chew-jetty"}]).json(),
        trip,
    )
    kept = visit(again, "entopia")
    assert (kept.item_id, kept.start_time, kept.locked) == (added.item_id, added.start_time, True)


def test_add_errors(client: TestClient, trip: dict[str, Any]) -> None:
    """404 without itinerary; 409 wrong version or duplicate; 422 bad attraction, day or time."""
    assert add(client, trip, 1, attraction_id="entopia").json() == {"detail": "Itinerary not found"}
    generate(client, trip["id"], attractions=[{"attraction_id": "penang-hill"}])

    assert add(client, trip, 7, attraction_id="entopia").status_code == 409
    duplicate = add(client, trip, 1, attraction_id="penang-hill")
    assert duplicate.status_code == 409
    assert duplicate.json() == {"detail": "Attraction is already in the itinerary"}

    unknown = add(client, trip, 1, attraction_id="eiffel-tower")
    assert unknown.status_code == 422
    assert unknown.json()["detail"][0]["loc"] == ["body", "attraction_id"]
    assert add(client, trip, 1, attraction_id="entopia", start_time="10:00:00").status_code == 422
    outside = add(client, trip, 1, attraction_id="entopia", day="2027-01-01")
    assert outside.json()["detail"][0]["loc"] == ["body", "day"]
    # Entopia takes 150 minutes: 23:00 would end after midnight.
    late = add(client, trip, 1, attraction_id="entopia", day="2026-12-01", start_time="23:00:00")
    assert late.json()["detail"][0]["loc"] == ["body", "start_time"]
    assert add(client, trip, 1, attraction_id="entopia", user_priority=4).status_code == 422
    assert client.post(items_path(trip), json={"attraction_id": "entopia"}).status_code == 422
    # Nothing was saved by the failed requests.
    assert client.get(f"/api/itinerary/{trip['id']}").json()["version"] == 1


def test_add_and_remove_are_blocked_when_the_trip_changed(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Like PATCH, edits of a stale version ask for regeneration first."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    item = first_item(client, trip)
    client.patch(f"/api/trips/{trip['id']}", json={"travellers": 3})
    for response in (add(client, trip, 1, attraction_id="entopia"), remove(client, trip, item["item_id"], 1)):
        assert response.status_code == 409
        assert response.json() == {"detail": "Trip changed; regenerate the itinerary before editing"}


# ----- DELETE /{trip_id}/items/{item_id} -----


def test_remove_a_locked_visit(
    client: TestClient, trip: dict[str, Any], test_engine: Engine
) -> None:
    """Locked visits can be removed; the ID is not reused and resolves as historical."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}, {"attraction_id": "entopia"}])
    item = first_item(client, trip)
    client.patch(f"{items_path(trip)}/{item['item_id']}", json={"locked": True, "expected_version": 1})
    response = remove(client, trip, item["item_id"], 2)
    assert response.status_code == 200, response.text
    snapshot = check_snapshot(response.json(), trip)
    assert snapshot.version == 3 and len(all_items(snapshot)) == 1
    assert item["item_id"] not in {i.item_id for i in all_items(snapshot)}
    assert snapshot.unscheduled == []
    remaining = all_items(snapshot)[0]
    assert remaining.travel_time_status == "not_applicable"

    with Session(test_engine) as session:
        trip_read = get_trip_for_user(session, trip["id"], 1)
        reference = service.resolve_item_reference(session, trip_read, item["item_id"])
    assert (reference.status, reference.version) == ("historical", 2)


def test_removing_every_visit_leaves_empty_days(client: TestClient, trip: dict[str, Any]) -> None:
    """The last visit can be removed; the days are then empty, not missing."""
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    item = first_item(client, trip)
    snapshot = check_snapshot(remove(client, trip, item["item_id"], 1).json(), trip)
    assert all_items(snapshot) == [] and snapshot.conflicts == []


def test_remove_errors(client: TestClient, trip: dict[str, Any]) -> None:
    """404 without itinerary or item; 409 wrong version; 422 without expected_version."""
    assert remove(client, trip, 1, 1).json() == {"detail": "Itinerary not found"}
    generate(client, trip["id"], attractions=[{"attraction_id": "khoo-kongsi"}])
    item = first_item(client, trip)
    assert remove(client, trip, item["item_id"], 2).status_code == 409
    missing = remove(client, trip, 999999, 1)
    assert missing.status_code == 404 and missing.json() == {"detail": "Itinerary item not found"}
    assert client.delete(f"{items_path(trip)}/{item['item_id']}").status_code == 422
    assert client.get(f"/api/itinerary/{trip['id']}").json()["version"] == 1
