"""Guest access, owner checks and lifecycle of trip albums."""

import re

from fastapi.testclient import TestClient

from tests.journal.test_journal_photos import image_source
from tests.journal.test_moments import login


def test_album_lifecycle(client: TestClient, trip: dict) -> None:
    book = client.post("/api/journal", json={"trip_id": trip["id"], "title": "<Beach>"}).json()
    base = f"/api/journal/{book['journal_id']}"
    path = base + "/album-link"
    posts = [client.post(base + "/entries", json={
        "place_name": "Island", "text": text, "photos": [image_source("red")], "notes": "Secret",
    }).json() for text in ["First <script>", "Hidden", "Last stop"]]
    first, _, last = posts
    entry = f"/api/journal/entries/{first['entry_id']}"
    single = client.post(entry + "/share-link").json()["url"]
    selection = [{k: post[k] for k in ("entry_id", "updated_at")} for post in [last, first]]
    assert client.get(path).json()["url"] is None
    assert client.post(path, json={"posts": []}).status_code == 422
    for bad in [dict(selection[0], entry_id=99999), selection[1], dict(selection[0], updated_at="2020-01-01T00:00:00Z")]:
        assert client.post(path, json={"posts": [selection[1], bad]}).status_code == 409
    payload = {"posts": selection}
    url = client.post(path, json=payload).json()["url"]
    assert client.get(path).json()["url"] == url
    assert client.post(path, json=payload).status_code == 409
    assert client.patch(entry, json={"text": "Edited", "photos": []}).status_code == 200
    login(client, 1)
    assert client.get(path).status_code == 404
    assert client.post(path, json=payload).status_code == 404
    assert client.delete(path).status_code == 404
    client.cookies.clear()
    assert client.get(path).status_code == 401
    page = client.get(url)
    assert page.status_code == 200 and "no-store" in page.headers["cache-control"]
    assert "&lt;Beach&gt;" in page.text
    assert page.text.index("First &lt;script&gt;") < page.text.index("Last stop")
    assert not any(word in page.text for word in ("Secret", "Hidden", "Edited", "/journal/photos/"))
    images = re.findall(r'src="([^"]+)"', page.text)
    assert len(images) == 2
    assert all(client.get(image).status_code == 200 for image in images)
    assert client.get(url + "/photos/3/1").status_code == 404
    login(client, 0)
    assert client.delete(path).status_code == 204
    assert client.get(single).status_code == 200
    assert client.get(url).status_code == 404
    assert all(client.get(image).status_code == 404 for image in images)
    new = client.post(path, json={"posts": [selection[0]]}).json()["url"]
    assert url != new
    assert client.delete(f"/api/journal/entries/{last['entry_id']}").status_code == 204
    assert client.get(new).status_code == 404
    assert client.get(path).json()["url"] is None
