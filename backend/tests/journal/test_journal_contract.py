"""Contract tests for persistent trip journals."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.journal.models import JournalEntry

from app.journal.schemas import EntryRead, JournalRead, ShareRead
from tests.contract_helpers import assert_matches_schema

ENTRY = {
    "place_name": "Penang Hill",
    "text": "Watched the sunrise from Penang Hill.",
    "notes": "Take the first funicular to avoid queues.",
    "itinerary_item_id": 2,
    "photo_paths": ["photos/trip-1/penang-hill-sunrise.jpg"],
}


def create_journal(client: TestClient, trip: dict[str, Any]) -> JournalRead:
    """Create a journal for the trip and validate the response."""
    response = client.post("/api/journal", json={"trip_id": trip["id"], "title": "My trip"})
    assert response.status_code == 201, response.text
    return assert_matches_schema(response.json(), JournalRead)


def add_entry(client: TestClient, journal_id: int, **overrides: Any) -> EntryRead:
    """Add an entry and validate the response."""
    response = client.post(f"/api/journal/{journal_id}/entries", json={**ENTRY, **overrides})
    assert response.status_code == 201, response.text
    return assert_matches_schema(response.json(), EntryRead)


# ----- POST / and GET /trip/{trip_id} -----


def test_create_journal(client: TestClient, trip: dict[str, Any]) -> None:
    """A new journal belongs to the trip and has the given title."""
    journal = create_journal(client, trip)

    assert journal.trip_id == trip["id"]
    assert journal.title == "My trip"


def test_create_journal_rejects_empty_title(client: TestClient, trip: dict[str, Any]) -> None:
    """The title is required."""
    response = client.post("/api/journal", json={"trip_id": trip["id"], "title": ""})
    assert response.status_code == 422


def test_get_journal_for_trip(client: TestClient, trip: dict[str, Any]) -> None:
    """The trip's journal is returned with entries sorted by order."""
    created = create_journal(client, trip)
    add_entry(client, created.journal_id)

    response = client.get(f"/api/journal/trip/{trip['id']}")

    assert response.status_code == 200
    journal = assert_matches_schema(response.json(), JournalRead)
    assert journal.journal_id == created.journal_id
    assert journal.trip_id == trip["id"]
    orders = [entry.order for entry in journal.entries]
    assert orders == sorted(orders)
    for entry in journal.entries:
        assert_matches_schema(entry.model_dump(mode="json"), EntryRead)
        assert entry.journal_id == journal.journal_id


# ----- POST /{journal_id}/entries -----


def test_add_entry(client: TestClient, trip: dict[str, Any]) -> None:
    """A new entry repeats what was sent and starts unshared."""
    journal = create_journal(client, trip)

    entry = add_entry(client, journal.journal_id)

    assert entry.journal_id == journal.journal_id
    assert entry.text == ENTRY["text"]
    assert entry.notes == ENTRY["notes"]
    assert entry.itinerary_item_id == ENTRY["itinerary_item_id"]
    assert entry.photo_paths == ENTRY["photo_paths"]
    assert entry.is_shared is False


def test_add_entry_with_text_and_place(client: TestClient, trip: dict[str, Any]) -> None:
    """notes, itinerary_item_id and photo_paths are optional."""
    journal = create_journal(client, trip)

    response = client.post(
        f"/api/journal/{journal.journal_id}/entries", json={"text": "Short note.", "place_name": "  George Town  "}
    )

    assert response.status_code == 201
    entry = assert_matches_schema(response.json(), EntryRead)
    assert entry.place_name == "George Town"
    assert entry.notes is None
    assert entry.itinerary_item_id is None
    assert entry.photo_paths == []


def test_add_entry_to_unknown_journal_returns_404(client: TestClient) -> None:
    """An unknown journal returns 404."""
    response = client.post("/api/journal/999999/entries", json=ENTRY)
    assert response.status_code == 404


# ----- PATCH /entries/{entry_id} -----


def test_update_entry(client: TestClient, trip: dict[str, Any]) -> None:
    """Sent fields change, including is_shared and order."""
    journal = create_journal(client, trip)
    entry = add_entry(client, journal.journal_id)

    response = client.patch(
        f"/api/journal/entries/{entry.entry_id}",
        json={"text": "Edited text.", "is_shared": True, "order": 1},
    )

    assert response.status_code == 200
    updated = assert_matches_schema(response.json(), EntryRead)
    assert updated.entry_id == entry.entry_id
    assert updated.text == "Edited text."
    assert updated.is_shared is True
    assert updated.order == 1


def test_update_entry_keeps_fields_not_sent(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Fields that are not in the PATCH body keep their saved values."""
    journal = create_journal(client, trip)
    entry = add_entry(client, journal.journal_id)

    response = client.patch(
        f"/api/journal/entries/{entry.entry_id}", json={"is_shared": True}
    )

    assert response.status_code == 200
    updated = assert_matches_schema(response.json(), EntryRead)
    assert updated.text == entry.text
    assert updated.notes == entry.notes
    assert updated.itinerary_item_id == entry.itinerary_item_id
    assert updated.photo_paths == entry.photo_paths


@pytest.mark.parametrize(
    "field_name",
    ["text", "is_shared", "order", "photo_paths", "verify_itinerary_item"],
)
def test_update_entry_rejects_null(
    client: TestClient, trip: dict[str, Any], field_name: str
) -> None:
    """Required entry fields cannot be set to null."""
    journal = create_journal(client, trip)
    entry = add_entry(client, journal.journal_id)

    response = client.patch(f"/api/journal/entries/{entry.entry_id}", json={field_name: None})

    assert response.status_code == 422


def test_update_unknown_entry_returns_404(client: TestClient) -> None:
    """An unknown entry returns 404."""
    response = client.patch("/api/journal/entries/999999", json={"is_shared": True})
    assert response.status_code == 404


# ----- POST /{journal_id}/share -----


def test_share_includes_only_selected_entries(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Entries that were not selected are NOT included in the share."""
    created = create_journal(client, trip)
    add_entry(client, created.journal_id, text="First entry.")
    add_entry(client, created.journal_id, text="Second entry.")
    journal = JournalRead.model_validate(
        client.get(f"/api/journal/trip/{trip['id']}").json()
    )
    assert len(journal.entries) >= 2
    selected_id = journal.entries[0].entry_id
    not_selected_ids = {entry.entry_id for entry in journal.entries[1:]}

    response = client.post(
        f"/api/journal/{journal.journal_id}/share", json={"entry_ids": [selected_id]}
    )

    assert response.status_code == 201
    share = assert_matches_schema(response.json(), ShareRead)
    assert share.share_id
    shared_ids = [entry.entry_id for entry in share.entries]
    assert shared_ids == [selected_id]
    assert not_selected_ids.isdisjoint(shared_ids)
    assert all(entry.is_shared for entry in share.entries)


def test_share_rejects_empty_selection(client: TestClient, trip: dict[str, Any]) -> None:
    """At least one entry must be selected."""
    journal = create_journal(client, trip)

    response = client.post(f"/api/journal/{journal.journal_id}/share", json={"entry_ids": []})

    assert response.status_code == 422


def test_share_unknown_entry_returns_404(client: TestClient, trip: dict[str, Any]) -> None:
    """An entry that is not in the journal returns 404."""
    journal = create_journal(client, trip)

    response = client.post(
        f"/api/journal/{journal.journal_id}/share", json={"entry_ids": [999999]}
    )

    assert response.status_code == 404


def test_share_unknown_journal_returns_404(client: TestClient) -> None:
    """An unknown journal returns 404."""
    response = client.post("/api/journal/999999/share", json={"entry_ids": [1]})
    assert response.status_code == 404


# ----- 404 and 401 -----


def trip_requests(trip_id: int) -> list[tuple[str, str, dict[str, Any] | None]]:
    """Every endpoint that takes a trip_id, as (method, url, json body)."""
    return [
        ("POST", "/api/journal", {"trip_id": trip_id, "title": "My trip"}),
        ("GET", f"/api/journal/trip/{trip_id}", None),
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
    requests = trip_requests(1) + [
        ("POST", "/api/journal/1/entries", ENTRY),
        ("PATCH", "/api/journal/entries/1", {"is_shared": True}),
        ("POST", "/api/journal/1/share", {"entry_ids": [1]}),
    ]
    for method, url, body in requests:
        assert client.request(method, url, json=body).status_code == 401, url
    assert client.get("/api/journal/ping").status_code == 200


def test_posts_persist_and_can_be_edited_independently(
    client: TestClient, trip: dict[str, Any],
) -> None:
    """Read again after each write, using a fresh API request."""
    path = f"/api/journal/trip/{trip['id']}"
    assert client.get(path).status_code == 404
    book = create_journal(client, trip)
    duplicate = client.post("/api/journal", json={"trip_id": trip["id"], "title": "Another"})
    assert duplicate.status_code == 409
    first = add_entry(client, book.journal_id, text="Morning walk", place_name="Penang Hill")
    second = add_entry(client, book.journal_id, text="Night market", place_name="George Town")
    entries = JournalRead.model_validate(client.get(path).json()).entries
    assert entries == [first, second]
    assert first.entry_id != second.entry_id
    assert not first.is_shared and not second.is_shared

    edited = client.patch(f"/api/journal/entries/{first.entry_id}", json={"text": "Sunrise walk"})
    assert edited.status_code == 200
    entries = JournalRead.model_validate(client.get(path).json()).entries
    assert entries[0].text == "Sunrise walk"
    assert entries[0].place_name == "Penang Hill"
    assert entries[1] == second

    assert client.delete(f"/api/trips/{trip['id']}").status_code == 204
    assert client.get(path).status_code == 404
    assert client.patch(f"/api/journal/entries/{first.entry_id}", json={"text": "Gone"}).status_code == 404


def test_new_posts_require_place_but_legacy_posts_remain_readable(client, trip, test_engine):
    journal = create_journal(client, trip)
    path = f"/api/journal/{journal.journal_id}/entries"
    for payload in ({"text": "Missing"}, {"text": "Blank", "place_name": "  "},
                    {"text": "Null", "place_name": None}):
        assert client.post(path, json=payload).status_code == 422

    with Session(test_engine) as session:
        session.add(JournalEntry(journal_id=journal.journal_id, text="Old post", position=1))
        session.commit()
    response = client.get(f"/api/journal/trip/{trip['id']}")
    assert response.status_code == 200
    entry = response.json()["entries"][0]
    assert entry["text"] == "Old post"
    assert entry["place_name"] is None


# ----- J10 (AT13): Verified itinerary item ownership and link status -----


def test_verified_itinerary_item_links_and_historical_or_missing_statuses(
    client: TestClient,
    make_trip,
    test_engine,
) -> None:
    """J10 / AT13: strict mode accepts own trip items, rejects foreign/fake IDs without harming photos, and tracks status."""
    from app.core.auth import get_current_user
    from app.main import app
    from app.users.models import User
    from app.users.schemas import UserRead

    own_trip = make_trip(destination="Penang", start_date="2027-01-08", end_date="2027-01-09")
    second_own_trip = make_trip(destination="Ipoh", start_date="2027-01-08", end_date="2027-01-09")

    own_itinerary = client.post(
        "/api/itinerary/generate",
        json={
            "trip_id": own_trip["id"],
            "expected_version": 0,
            "attractions": [{"attraction_id": "khoo-kongsi"}, {"attraction_id": "chew-jetty"}],
        },
    ).json()
    own_items = [item for day in own_itinerary["days"] for item in day["items"]]
    valid_item_id, removable_item_id = own_items[0]["item_id"], own_items[1]["item_id"]

    second_itinerary = client.post(
        "/api/itinerary/generate",
        json={"trip_id": second_own_trip["id"], "expected_version": 0, "attractions": []},
    ).json()
    second_trip_item_id = second_itinerary["days"][0]["items"][0]["item_id"]

    with Session(test_engine) as session:
        other = User(name="Second Owner", email="second-j10@example.com")
        session.add(other)
        session.commit()
        session.refresh(other)
        other_read = UserRead.model_validate(other)
    app.dependency_overrides[get_current_user] = lambda: other_read
    other_trip = client.post(
        "/api/trips",
        json={
            "origin": "Kuala Lumpur",
            "destination": "Penang",
            "start_date": "2027-01-08",
            "end_date": "2027-01-09",
            "budget": 1000,
        },
    ).json()
    other_itinerary = client.post(
        "/api/itinerary/generate",
        json={
            "trip_id": other_trip["id"],
            "expected_version": 0,
            "attractions": [{"attraction_id": "penang-hill"}],
        },
    ).json()
    other_user_item_id = other_itinerary["days"][0]["items"][0]["item_id"]
    app.dependency_overrides.clear()

    journal = create_journal(client, own_trip)
    entries_url = f"/api/journal/{journal.journal_id}/entries"

    # Empty / standalone post without itinerary_item_id resolves as unlinked.
    standalone = client.post(
        entries_url,
        json={"place_name": "Chulia Street", "text": "Late supper", "verify_itinerary_item": True},
    )
    assert standalone.status_code == 201, standalone.text
    assert standalone.json()["itinerary_item_status"] == "unlinked"

    # Valid stop in the same trip resolves as current.
    linked = client.post(
        entries_url,
        json={
            "place_name": "Chew Jetty",
            "text": "Morning boards over the water",
            "itinerary_item_id": removable_item_id,
            "verify_itinerary_item": True,
        },
    )
    assert linked.status_code == 201, linked.text
    linked_entry = linked.json()
    assert linked_entry["itinerary_item_id"] == removable_item_id
    assert linked_entry["itinerary_item_status"] == "current"

    # Strict writes reject 999999, non-positive IDs, another own trip's item, and another user's real item_id.
    for bad_id in (999999, 0, -5, second_trip_item_id, other_user_item_id):
        rejected_create = client.post(
            entries_url,
            json={
                "place_name": "Fake link",
                "text": "Should not save",
                "itinerary_item_id": bad_id,
                "verify_itinerary_item": True,
            },
        )
        assert rejected_create.status_code == 422, (bad_id, rejected_create.text)

        rejected_patch = client.patch(
            f"/api/journal/entries/{linked_entry['entry_id']}",
            json={
                "text": "Corrupted text that must roll back",
                "itinerary_item_id": bad_id,
                "verify_itinerary_item": True,
            },
        )
        assert rejected_patch.status_code == 422, (bad_id, rejected_patch.text)

    # Original text and link remain intact after rejected PATCH attempts.
    reloaded = client.get(f"/api/journal/trip/{own_trip['id']}").json()
    saved_linked = next(e for e in reloaded["entries"] if e["entry_id"] == linked_entry["entry_id"])
    assert saved_linked["text"] == "Morning boards over the water"
    assert saved_linked["itinerary_item_id"] == removable_item_id
    assert saved_linked["itinerary_item_status"] == "current"

    # Removing the stop from M3 turns the saved journal link into historical without losing the post.
    removed = client.delete(
        f"/api/itinerary/{own_trip['id']}/items/{removable_item_id}?expected_version=1"
    )
    assert removed.status_code == 200
    after_remove = client.get(f"/api/journal/trip/{own_trip['id']}").json()
    historical_entry = next(
        e for e in after_remove["entries"] if e["entry_id"] == linked_entry["entry_id"]
    )
    assert historical_entry["itinerary_item_status"] == "historical"

    # Rebinding to valid_item_id or unlinking with explicit null both work under strict verification.
    rebound = client.patch(
        f"/api/journal/entries/{linked_entry['entry_id']}",
        json={"itinerary_item_id": valid_item_id, "verify_itinerary_item": True},
    )
    assert rebound.status_code == 200
    assert rebound.json()["itinerary_item_status"] == "current"

    unlinked = client.patch(
        f"/api/journal/entries/{linked_entry['entry_id']}",
        json={"itinerary_item_id": None, "verify_itinerary_item": True},
    )
    assert unlinked.status_code == 200
    assert unlinked.json()["itinerary_item_id"] is None
    assert unlinked.json()["itinerary_item_status"] == "unlinked"

    # Legacy unverified or non-positive DB rows read safely as missing (never 500 and never public).
    with Session(test_engine) as session:
        session.add(
            JournalEntry(
                journal_id=journal.journal_id,
                place_name="Legacy row",
                text="Old invalid ref",
                notes="SECRET-NOTE-J10",
                itinerary_item_id=-1,
                position=3,
            )
        )
        session.commit()
    with_legacy = client.get(f"/api/journal/trip/{own_trip['id']}")
    assert with_legacy.status_code == 200
    legacy_read = next(e for e in with_legacy.json()["entries"] if e["place_name"] == "Legacy row")
    assert legacy_read["itinerary_item_status"] == "missing"

    share_link = client.post(f"/api/journal/entries/{legacy_read['entry_id']}/share-link").json()
    public_html = client.get(share_link["url"]).text
    assert "SECRET-NOTE-J10" not in public_html
    assert "itinerary_item" not in public_html
    assert "missing" not in public_html


def test_verify_itinerary_item_modes_and_deduplicated_resolution(
    client: TestClient,
    make_trip,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A12: test omitted/true/false/null verify_itinerary_item, deduplicated resolution, and non-rebinding."""
    import app.journal.service as journal_service

    trip = make_trip(destination="Penang", start_date="2027-01-08", end_date="2027-01-09")
    generated = client.post(
        "/api/itinerary/generate",
        json={
            "trip_id": trip["id"],
            "expected_version": 0,
            "attractions": [{"attraction_id": "khoo-kongsi"}, {"attraction_id": "chew-jetty"}],
        },
    ).json()
    items = [item for day in generated["days"] for item in day["items"]]
    first_item_id, second_item_id = items[0]["item_id"], items[1]["item_id"]

    journal = create_journal(client, trip)
    entries_url = f"/api/journal/{journal.journal_id}/entries"

    # Explicit null is rejected (422) on both create and update.
    assert (
        client.post(
            entries_url,
            json={"place_name": "Khoo Kongsi", "text": "Null verify", "verify_itinerary_item": None},
        ).status_code
        == 422
    )

    # Omitted and explicit false both preserve legacy unverified links without failing.
    omitted_create = client.post(
        entries_url,
        json={"place_name": "Legacy stop", "text": "Omitted verify", "itinerary_item_id": 999999},
    )
    assert omitted_create.status_code == 201
    assert omitted_create.json()["itinerary_item_status"] == "missing"

    false_create = client.post(
        entries_url,
        json={
            "place_name": "Legacy stop 2",
            "text": "Explicit false verify",
            "itinerary_item_id": 999998,
            "verify_itinerary_item": False,
        },
    )
    assert false_create.status_code == 201
    assert false_create.json()["itinerary_item_status"] == "missing"

    # Multiple entries sharing the same item_id only invoke resolve_item_reference once per unique ID on read.
    e1 = client.post(
        entries_url,
        json={
            "place_name": "Khoo Kongsi",
            "text": "Morning courtyards",
            "itinerary_item_id": first_item_id,
            "verify_itinerary_item": True,
        },
    ).json()
    e2 = client.post(
        entries_url,
        json={
            "place_name": "Khoo Kongsi",
            "text": "Afternoon carvings",
            "itinerary_item_id": first_item_id,
            "verify_itinerary_item": True,
        },
    ).json()
    assert e1["itinerary_item_status"] == "current"
    assert e2["itinerary_item_status"] == "current"

    called_ids: list[int | None] = []
    real_resolve = journal_service.resolve_item_reference

    def spy_resolve(session, trip_arg, item_id):
        called_ids.append(item_id)
        return real_resolve(session, trip_arg, item_id)

    monkeypatch.setattr(journal_service, "resolve_item_reference", spy_resolve)
    read_resp = client.get(f"/api/journal/trip/{trip['id']}")
    assert read_resp.status_code == 200
    assert called_ids.count(first_item_id) == 1

    # Removing first_item_id marks e1/e2 historical; text-only or explicit-false PATCH does not auto-rebind or reject.
    assert (
        client.delete(f"/api/itinerary/{trip['id']}/items/{first_item_id}?expected_version=1").status_code
        == 200
    )
    patched_omitted = client.patch(
        f"/api/journal/entries/{e1['entry_id']}",
        json={"text": "Edited historical text"},
    )
    assert patched_omitted.status_code == 200
    assert patched_omitted.json()["itinerary_item_id"] == first_item_id
    assert patched_omitted.json()["itinerary_item_status"] == "historical"

    patched_false = client.patch(
        f"/api/journal/entries/{e2['entry_id']}",
        json={"text": "Edited with false verify", "verify_itinerary_item": False},
    )
    assert patched_false.status_code == 200
    assert patched_false.json()["itinerary_item_id"] == first_item_id
    assert patched_false.json()["itinerary_item_status"] == "historical"

    # Re-linking with verify_itinerary_item=True validates against the trip and rejects invalid IDs.
    assert (
        client.patch(
            f"/api/journal/entries/{e1['entry_id']}",
            json={"itinerary_item_id": 999997, "verify_itinerary_item": True},
        ).status_code
        == 422
    )
    patched_true = client.patch(
        f"/api/journal/entries/{e1['entry_id']}",
        json={"itinerary_item_id": second_item_id, "verify_itinerary_item": True},
    )
    assert patched_true.status_code == 200
    assert patched_true.json()["itinerary_item_id"] == second_item_id
    assert patched_true.json()["itinerary_item_status"] == "current"
