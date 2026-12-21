"""Verify audience boundaries through real authenticated requests."""

from fastapi.testclient import TestClient

from app.users.builtin_accounts import BUILTIN_ACCOUNTS, INITIAL_PASSWORD
from tests.journal.test_journal_photos import image_source

FEED = "/api/journal/moments"


def login(client: TestClient, index: int) -> None:
    response = client.post("/api/users/login", json={
        "email": BUILTIN_ACCOUNTS[index].email, "password": INITIAL_PASSWORD,
    })
    assert response.status_code == 200


def test_member_feed_and_withdrawal(client: TestClient, trip: dict) -> None:
    book = client.post("/api/journal", json={"trip_id": trip["id"], "title": "Test"}).json()
    entries = f"/api/journal/{book['journal_id']}/entries"
    data = {"text": "Sunset", "place_name": "Penang", "notes": "Private note", "photos": [image_source("red")]}
    post = client.post(entries, json=data).json()
    entry = f"/api/journal/entries/{post['entry_id']}"
    like = f"{FEED}/{post['entry_id']}/like"
    assert not post["in_moments"]
    link = client.post(entry + "/share-link").json()["url"]
    assert client.get(FEED).json()["items"] == []
    assert client.patch(like, json={"liked": True}).status_code == 404
    assert client.patch(entry, json={"in_moments": True}).json()["in_moments"]
    second = client.post(entries, json={**data, "text": "Later", "in_moments": True}).json()
    login(client, 1)
    items = client.get(FEED).json()["items"]
    assert [item["text"] for item in items] == ["Later", "Sunset"]
    assert items[1]["author_name"] == BUILTIN_ACCOUNTS[0].name
    assert not {"notes", "email", "journal_id", "trip_id", "user_id"} & items[1].keys()
    photo = items[1]["photo_paths"][0]
    assert client.get(photo).status_code == 200
    assert client.get(post["photo_paths"][0]).status_code == 404
    assert client.get(photo.replace(f"/{post['entry_id']}/", f"/{second['entry_id']}/")).status_code == 404
    assert client.patch(entry, json={"in_moments": False}).status_code == 404
    for liked in (True, True, False, True):
        assert client.patch(like, json={"liked": liked}).json() == {"liked": liked, "like_count": int(liked)}
    assert client.get(FEED).json()["items"][1]["liked"]
    client.cookies.clear()
    assert client.get(FEED).json() == {"items": [], "has_more": False}
    assert client.get(photo).status_code == 404
    assert client.patch(like, json={"liked": True}).status_code == 401
    login(client, 0)
    assert not client.get(FEED).json()["items"][1]["liked"]
    assert client.patch(entry, json={"text": "Edited"}).json()["in_moments"]
    assert not client.patch(entry, json={"in_moments": False}).json()["in_moments"]
    assert client.get(photo).status_code == 404
    assert client.get(link).status_code == 200
    assert client.patch(entry, json={"in_moments": True}).status_code == 200
    assert client.get(FEED).json()["items"][0]["like_count"] == 0
    assert client.delete(entry).status_code == 204
    assert client.get(photo).status_code == 404
    assert client.patch(like, json={"liked": True}).status_code == 404


def test_guest_publication_and_member_comments(client: TestClient, trip: dict) -> None:
    book = client.post("/api/journal", json={"trip_id": trip["id"], "title": "Guest"}).json()
    entries = f"/api/journal/{book['journal_id']}/entries"
    post = client.post(entries, json={
        "place_name": "Penang", "text": "Tea", "notes": "secret", "in_moments": True,
        "photos": [image_source("blue")], "public_moment": True,
    }).json()
    entry = f"/api/journal/entries/{post['entry_id']}"
    comments = f"{FEED}/{post['entry_id']}/comments"
    client.cookies.clear()
    items = client.get(FEED).json()["items"]
    assert len(items) == 1 and items[0]["public_moment"] and "notes" not in items[0]
    photo = items[0]["photo_paths"][0]
    assert client.get(photo).status_code == 200
    assert client.get(comments).status_code == 401
    assert client.post(comments, json={"text": "Hello"}).status_code == 401
    assert client.patch(f"{FEED}/{post['entry_id']}/like", json={"liked": True}).status_code == 401
    login(client, 1)
    for invalid in [{"text": "  "}, {"text": "a"*501}, {"text": "ok", "author_name": "fake"}]:
        assert client.post(comments, json=invalid).status_code == 422
    result = client.post(comments, json={"text": "  Nice view!  "})
    assert result.status_code == 201
    assert result.json()["author_name"] == BUILTIN_ACCOUNTS[1].name
    login(client, 0)
    assert client.get(comments).json()[0]["text"] == "Nice view!"
    assert client.get(FEED).json()["items"][0]["comment_count"] == 1
    assert client.patch(entry, json={"public_moment": False}).status_code == 200
    client.cookies.clear()
    assert not client.get(FEED).json()["items"]
    assert client.get(photo).status_code == 404
    login(client, 0)
    assert client.get(photo).status_code == 200
    assert client.patch(entry, json={"in_moments": False}).status_code == 200
    assert client.get(comments).status_code == 404
    assert client.post(comments, json={"text": "late"}).status_code == 404
    assert client.patch(entry, json={"in_moments": True}).status_code == 200
    assert client.get(comments).json() == []


def test_partial_update_preserves_public_post_and_interactions(client: TestClient, trip: dict) -> None:
    """Order and caption edits must leave the audience, itinerary link and reactions intact."""
    book = client.post("/api/journal", json={"trip_id": trip["id"], "title": "Updates"}).json()
    path = f"/api/journal/{book['journal_id']}/entries"
    client.post(path, json={"place_name": "Town", "text": "First stop"}).raise_for_status()
    post = client.post(path, json={
        "place_name": "Beach", "text": "Sunset", "itinerary_item_id": 42,
        "in_moments": True, "public_moment": True,
    }).json()
    entry_id = post["entry_id"]
    entry = f"/api/journal/entries/{entry_id}"
    login(client, 1)
    assert client.patch(f"{FEED}/{entry_id}/like", json={"liked": True}).status_code == 200
    assert client.post(f"{FEED}/{entry_id}/comments", json={"text": "Great!"}).status_code == 201
    login(client, 0)
    assert client.post(entry + "/share-link").status_code == 200
    for patch in ({"order": 1}, {"text": "Updated caption"}, {"order": 2}):
        response = client.patch(entry, json=patch)
        assert response.status_code == 200
        updated = response.json()
        assert updated["in_moments"] is True
        assert updated["public_moment"] is True
        assert updated["itinerary_item_id"] == 42
        assert updated["itinerary_item_status"] == "missing"
        assert updated["share_link_active"] is True
        journal = client.get(f"/api/journal/trip/{trip['id']}").json()
        current = next(row for row in journal["entries"] if row["entry_id"] == entry_id)
        for field in ("in_moments", "public_moment", "share_link_active", "itinerary_item_status"):
            assert current[field] == updated[field]
        assert all(updated[key] == value for key, value in patch.items())
        item, = client.get(FEED).json()["items"]
        assert item["entry_id"] == entry_id
        assert item["like_count"] == item["comment_count"] == 1
    for flag in ("in_moments", "public_moment"):
        assert client.patch(entry, json={flag: None}).status_code == 422
