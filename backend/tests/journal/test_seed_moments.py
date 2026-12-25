"""Exercise the offline demo pack without reading any personal database."""

from pathlib import Path
import sys

from fastapi.testclient import TestClient
from pytest import MonkeyPatch
import pytest
from sqlalchemy.engine import Engine
from sqlmodel import Session, select

from app.journal.models import JournalEntry, JournalPublicMoment
from app.users.builtin_accounts import BUILTIN_ACCOUNTS
from app.users.models import User
from scripts import seed_demo, seed_moments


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


def test_empty_database_keeps_builtin_accounts_first(test_engine: Engine) -> None:
    """Seeding before the server boots still reserves the built-in accounts in order."""
    assert seed_moments.run() == 20
    with Session(test_engine) as session:
        users = session.exec(select(User).order_by(User.id)).all()
    builtin_emails = [account.email for account in BUILTIN_ACCOUNTS]
    assert [user.email for user in users[: len(builtin_emails)]] == builtin_emails
    assert users[0].id == 1


def test_bundled_moments_data_dir_is_preferred(tmp_path: Path, monkeypatch: MonkeyPatch) -> None:
    """Inside PyInstaller, stories and images are loaded from sys._MEIPASS/scripts/moments_data."""
    bundled = tmp_path / "scripts" / "moments_data"
    bundled.mkdir(parents=True)
    monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path), raising=False)
    assert seed_moments.get_moments_data_dir() == bundled


def test_colliding_sample_author_email_does_not_reuse_real_user(
    client: TestClient, test_engine: Engine
) -> None:
    """If a real user already registered mia@samples.invalid, seeding creates a separate sample account."""
    client.cookies.clear()
    registered = client.post(
        "/api/users/register",
        json={"email": "mia@samples.invalid", "password": "real-user-secret"},
    )
    assert registered.status_code == 201, registered.text
    real_mia_id = registered.json()["id"]

    assert seed_moments.run_with_status() == (20, 20)
    assert seed_moments.run_with_status() == (0, 20)

    # The real user signs in normally and owns zero sample trips or sample posts.
    client.cookies.clear()
    login = client.post(
        "/api/users/login",
        json={"email": "mia@samples.invalid", "password": "real-user-secret"},
    )
    assert login.status_code == 200
    assert client.get("/api/trips").json() == []

    feed_items = client.get("/api/journal/moments").json()["items"]
    mia_samples = [item for item in feed_items if item["sample_topic"] and item["author_name"] == "Mia"]
    assert len(mia_samples) >= 1
    assert client.patch(
        f"/api/journal/entries/{mia_samples[0]['entry_id']}",
        json={"text": "Attempted hijack"},
    ).status_code == 404

    with Session(test_engine) as session:
        mia_users = session.exec(
            select(User).where(User.email.like("mia%@samples.invalid")).order_by(User.id)
        ).all()
    assert len(mia_users) == 2
    assert mia_users[0].id == real_mia_id
    assert mia_users[0].email == "mia@samples.invalid"
    assert mia_users[1].email.startswith("mia-") and mia_users[1].email.endswith("@samples.invalid")


def test_partial_sample_count_is_reported_accurately(
    test_engine: Engine, capsys: pytest.CaptureFixture[str]
) -> None:
    """When only 19 sample stories remain, repeat runs report 19 instead of hardcoding 20."""
    assert seed_moments.main() == 0
    assert "Added 20 sample stories (20 present)." in capsys.readouterr().out

    with Session(test_engine) as session:
        one_sample_id = session.exec(
            select(JournalPublicMoment.entry_id).where(JournalPublicMoment.sample_topic.is_not(None))
        ).first()
        assert one_sample_id is not None
        entry = session.get(JournalEntry, one_sample_id)
        assert entry is not None
        session.delete(entry)
        session.commit()

    assert seed_moments.run_with_status() == (0, 19)
    assert seed_moments.main() == 0
    assert "19 sample stories already present. No changes." in capsys.readouterr().out

    assert seed_demo.main([]) == 0
    assert "Preset Travel Moments posts: 19 already present." in capsys.readouterr().out
