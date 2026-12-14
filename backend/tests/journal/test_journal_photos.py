"""Photo publication, authorization and removal regression tests."""

from base64 import b64encode
from io import BytesIO
from zipfile import ZipFile

from fastapi.testclient import TestClient
from PIL import Image

from app.core.auth import get_current_user
from app.main import app
from app.users.schemas import UserRead


def image_source(color: str) -> str:
    output = BytesIO()
    with Image.new("RGB", (4, 4), color) as image:
        image.save(output, format="PNG")
    return "data:image/png;base64," + b64encode(output.getvalue()).decode("ascii")


def test_photo_only_post_keeps_and_removes_images(client: TestClient, trip: dict) -> None:
    book = client.post("/api/journal", json={"trip_id": trip["id"], "title": "Preview"}).json()
    path = f"/api/journal/{book['journal_id']}/entries"
    old = client.post(path, json={"place_name": "Penang", "text": "Existing text"}).json()
    posted = client.post(path, json={"place_name": "Penang", "text": "", "photos": [image_source("red"), image_source("blue")]})
    assert posted.status_code == 201, posted.text
    post = posted.json()
    first, second = post["photo_paths"]
    journal_path = f"/api/journal/trip/{trip['id']}"
    assert client.get(journal_path).json()["entries"] == [old, post]
    assert post["is_shared"] is False
    for photo in (first, second):
        response = client.get(photo)
        assert response.status_code == 200
        assert response.headers["content-type"] == "image/webp"
        assert response.headers["cache-control"] == "private, no-store"
        with Image.open(BytesIO(response.content)) as image:
            assert image.size == (4, 4)

    download = f"/api/journal/entries/{post['entry_id']}/photos.zip"
    archive = client.get(download)
    assert archive.status_code == 200
    assert archive.headers["content-type"] == "application/zip"
    with ZipFile(BytesIO(archive.content)) as photos:
        assert [photos.read(name) for name in photos.namelist()] == [
            client.get(first).content, client.get(second).content,
        ]

    current = client.get("/api/users/me").json()
    previous_override = app.dependency_overrides.get(get_current_user)
    app.dependency_overrides[get_current_user] = lambda: UserRead.model_validate(
        {**current, "id": current["id"] + 20}
    )
    try:
        assert client.get(first).status_code == 404
        assert client.get(download).status_code == 404
    finally:
        if previous_override is None:
            app.dependency_overrides.pop(get_current_user)
        else:
            app.dependency_overrides[get_current_user] = previous_override

    assert client.post(path, json={"place_name": "Penang", "text": "Another post", "photos": [first]}).status_code == 422
    update = f"/api/journal/entries/{post['entry_id']}"
    assert client.patch(update, json={"photos": []}).status_code == 422
    assert client.patch(update, json={"photos": [second, "data:image/png;base64,YQ=="]}).status_code == 422
    assert client.get(journal_path).json()["entries"] == [old, post]
    assert client.patch(update, json={"photos": [second]}).status_code == 200
    saved = client.get(journal_path).json()["entries"]
    assert saved[0] == old
    assert saved[1]["photo_paths"] == [second]
    assert client.get(first).status_code == 404
    assert client.get(second).status_code == 200


def test_invalid_upload_does_not_publish_partial_post(client: TestClient, trip: dict) -> None:
    book = client.post("/api/journal", json={"trip_id": trip["id"], "title": "Preview"}).json()
    path = f"/api/journal/{book['journal_id']}/entries"
    assert client.post(path, json={"place_name": "Penang", "text": "", "photos": [image_source("red"), "data:image/png;base64,YQ=="]}).status_code == 422
    assert client.post(path, json={"place_name": "Penang", "text": "", "photos": [image_source("red")] * 10}).status_code == 422
    assert client.get(f"/api/journal/trip/{trip['id']}").json()["entries"] == []
