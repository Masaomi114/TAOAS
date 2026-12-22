"""Exercise the offline demo pack without reading any personal database."""

from fastapi.testclient import TestClient
from pytest import MonkeyPatch
import pytest

from scripts import seed_moments


def test_optional_collection(client: TestClient, trip: dict) -> None:
    """Real posts must stay separate from fictional likes and comments."""
    book = client.post("/api/journal", json={"trip_id": trip["id"], "title": "Original"}).json()
    client.post(f"/api/journal/{book['journal_id']}/entries", json={
        "place_name": "Home", "text": "Existing post", "in_moments": True, "public_moment": True,
    }).raise_for_status()
    assert seed_moments.run() == 20
    assert seed_moments.run() == 0
    client.cookies.clear()
    items = client.get("/api/journal/moments").json()["items"]
    assert len(items) == 21
    original = next(item for item in items if item["text"] == "Existing post")
    assert original["like_count"] == original["comment_count"] == 0
    samples = [item for item in items if item["sample_topic"]]
    assert len(samples) == 20
    assert sum(item["text"][0].isascii() for item in samples) == 10
    assert sum(item["comment_count"] for item in samples) == 5
    assert sum(item["like_count"] for item in samples) > 0
    for item in samples:
        assert item["photo_credit"] and item["source_url"].startswith("https://commons.wikimedia.org/")
        photo, = item["photo_paths"]
        assert client.get(photo).headers["content-type"] == "image/webp"


def test_failed_import_rolls_back(monkeypatch: MonkeyPatch) -> None:
    """A failed import on an empty database can be retried without name conflicts."""
    with monkeypatch.context() as patch:
        patch.setattr(seed_moments, "add_entry", lambda *args: None)
        with pytest.raises(RuntimeError, match="sample entry"):
            seed_moments.run()
    assert seed_moments.run() == 20
    assert seed_moments.run() == 0
