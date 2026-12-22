"""Verify public snapshots, photo membership and revocation."""

import re

from fastapi.testclient import TestClient

from app.core.config import settings
from tests.journal.test_journal_photos import image_source


def test_share_snapshot_is_private_until_created_and_can_be_revoked(client: TestClient, trip: dict, monkeypatch) -> None:
    book = client.post("/api/journal", json={"trip_id": trip["id"], "title": "Trip"}).json()
    entries = f"/api/journal/{book['journal_id']}/entries"
    assert client.post(entries, json={"place_name": "Penang", "text": "Unselected post"}).status_code == 201
    post = client.post(entries, json={
        "text": "Initial <script>snapshot</script>", "place_name": "George Town",
        "notes": "Owner-only note", "photos": [image_source("red")],
    }).json()
    post_path = f"/api/journal/entries/{post['entry_id']}"
    management = f"{post_path}/share-link"
    assert client.get(management).json() == {"url": None}
    journal = f"/api/journal/trip/{trip['id']}"
    assert client.get(journal).json()["entries"][1]["share_link_active"] is False
    created = client.post(management)
    assert created.status_code == 200, created.text
    url = created.json()["url"]
    assert client.get(journal).json()["entries"][1]["share_link_active"] is True
    assert client.post(management).json()["url"] == url

    signed_in_cookies = dict(client.cookies)
    client.cookies.clear()
    try:
        assert client.get(management).status_code == 401
        assert client.get(post["photo_paths"][0]).status_code == 401
        page = client.get(url)
        assert page.status_code == 200
        assert "Initial &lt;script&gt;snapshot&lt;/script&gt;" in page.text
        assert "George Town" in page.text
        assert "Owner-only note" not in page.text
        assert "Unselected post" not in page.text
        assert post["photo_paths"][0] not in page.text
        assert "no-store" in page.headers["cache-control"]
        photo_url = re.search(r'src="([^"]+)"', page.text)[1]
        image = client.get(photo_url)
        assert image.status_code == 200
        assert image.headers["content-type"] == "image/webp"
        assert "no-store" in image.headers["cache-control"]
        assert client.get(f"{url}/photos/2").status_code == 404
    finally:
        client.cookies.update(signed_in_cookies)

    assert client.patch(post_path, json={"text": "New private wording", "photos": []}).status_code == 200
    assert client.get(post["photo_paths"][0]).status_code == 404
    page = client.get(url)
    assert "Initial" in page.text and "New private wording" not in page.text
    assert client.get(photo_url).content == image.content

    assert client.delete(management).status_code == 204
    assert client.get(journal).json()["entries"][1]["share_link_active"] is False
    assert client.get(url).status_code == 404
    assert client.get(photo_url).status_code == 404
    assert client.get(management).json() == {"url": None}
    assert client.delete(management).status_code == 204
    assert client.get(journal).json()["entries"][1]["share_link_active"] is False

    new_link = client.post(management).json()["url"]
    assert new_link != url
    assert "New private wording" in client.get(new_link).text
    assert client.delete(f"/api/trips/{trip['id']}").status_code == 204
    assert client.get(new_link).status_code == 404


def test_deleting_post_removes_photos_and_share_but_keeps_other_posts(client: TestClient, trip: dict, monkeypatch) -> None:
    from app.core.auth import get_current_user
    from app.main import app
    from app.users.schemas import UserRead

    book = client.post("/api/journal", json={"trip_id": trip["id"], "title": "Trip"}).json()
    entries = f"/api/journal/{book['journal_id']}/entries"
    first = client.post(entries, json={"place_name": "Penang", "text": "Remove me", "photos": [image_source("red")]}).json()
    second = client.post(entries, json={"place_name": "Penang", "text": "Keep me", "photos": [image_source("blue")]}).json()
    post_path = f"/api/journal/entries/{first['entry_id']}"
    link = client.post(f"{post_path}/share-link").json()["url"]
    assert client.get(f"{link}/photos/1").status_code == 200

    profile = client.get("/api/users/me").json()
    with monkeypatch.context() as scoped:
        scoped.setitem(app.dependency_overrides, get_current_user, lambda: UserRead.model_validate(
            {**profile, "id": profile["id"] + 20},
        ))
        assert client.delete(post_path).status_code == 404
    assert client.get(link).status_code == 200

    assert client.delete(post_path).status_code == 204
    assert client.delete(post_path).status_code == 404
    assert client.get(link).status_code == 404
    assert client.get(f"{link}/photos/1").status_code == 404
    assert client.get(first["photo_paths"][0]).status_code == 404
    assert client.get(second["photo_paths"][0]).status_code == 200
    journal = client.get(f"/api/journal/trip/{trip['id']}").json()
    assert journal["entries"] == [{**second, "order": 1}]
    assert client.post(entries, json={"place_name": "Penang", "text": "New post"}).json()["order"] == 2
