"""Exercise authentication through HTTP and the real startup lifecycle."""

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import inspect
from sqlalchemy.engine import Engine
from sqlmodel import Session, select

from app.core.config import settings
from app.main import app
from app.users.models import User


def test_me_returns_test_user(test_engine: Engine) -> None:
    """Fake authentication returns the seeded account without a password hash."""
    with TestClient(app) as client:
        with Session(test_engine) as session:
            user = session.get(User, 1)
            assert user is not None
            assert user.password_hash is None
            user.password_hash = "private-test-hash"
            session.add(user)
            session.commit()

        response = client.get("/api/users/me")

    assert response.status_code == 200
    data = response.json()
    assert data["id"] == 1
    assert data["name"] == "Test User"
    assert data["email"] == "test@taoas.local"
    assert data["created_at"]
    assert set(data) == {"id", "name", "email", "created_at"}


def test_me_rejects_requests_without_fake_auth(
    test_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Disabling fake authentication returns 401 and seeds no database tables."""
    monkeypatch.setattr(settings, "fake_auth", False)

    with TestClient(app) as client:
        response = client.get("/api/users/me")

    assert response.status_code == 401
    assert response.json() == {"detail": "Unauthorized"}
    assert response.headers["www-authenticate"] == "Bearer"
    assert not inspect(test_engine).has_table("user_account")


def test_disabled_fake_auth_rejects_existing_test_user(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """An existing seeded account cannot bypass the disabled auth flag."""
    with TestClient(app) as client:
        assert client.get("/api/users/me").status_code == 200

    monkeypatch.setattr(settings, "fake_auth", False)
    with TestClient(app) as client:
        assert client.get("/api/users/me").status_code == 401


def test_startup_preserves_existing_test_user(test_engine: Engine) -> None:
    """Repeated startups reuse the account and preserve its creation time."""
    with TestClient(app) as client:
        first_user = client.get("/api/users/me").json()

    with TestClient(app) as client:
        assert client.get("/api/users/me").json() == first_user

    with Session(test_engine) as session:
        assert len(session.exec(select(User)).all()) == 1


def test_startup_rejects_conflicting_account(test_engine: Engine) -> None:
    """Fake auth must not silently log in as an unrelated account at ID 1."""
    User.metadata.create_all(test_engine)
    with Session(test_engine) as session:
        session.add(User(id=1, name="Other User", email="other@example.com"))
        session.commit()

    with pytest.raises(ValueError, match="requires user ID 1 to be the test account"):
        with TestClient(app):
            pass
