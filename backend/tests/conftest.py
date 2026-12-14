"""Keep every test, including application startup, off the local database."""

from collections.abc import Callable, Generator
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlmodel import Session, create_engine

from app.core import db
from app.core.auth import get_current_user
from app.core.config import settings
from app.integrations import base
from app.integrations.cache import shared_cache
from app.main import app
from app.users import security
from app.users.builtin_accounts import INITIAL_PASSWORD, TEST_ACCOUNT
from app.users.models import User
from app.users.schemas import UserRead


@pytest.fixture(autouse=True)
def test_engine(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Generator[Engine, None, None]:
    """Use a fresh temporary SQLite file for each test and close it afterward."""
    database_url = f"sqlite:///{tmp_path / 'test.sqlite3'}"
    engine = create_engine(database_url, connect_args={"check_same_thread": False})
    # Enforce foreign keys like the app does, so missing references fail here too.
    db.enable_sqlite_foreign_keys(engine)
    monkeypatch.setattr(settings, "database_url", database_url)
    monkeypatch.setattr(settings, "fake_auth", True)
    # Real password hashing is slow on purpose; tests only need it to work.
    monkeypatch.setattr(security, "PBKDF2_ITERATIONS", 1_000)
    monkeypatch.setattr(db, "engine", engine)
    try:
        yield engine
    finally:
        engine.dispose()


def refuse_real_network(request: httpx.Request) -> httpx.Response:
    """Fail loudly if a test tries to reach the internet."""
    raise AssertionError(
        f"Tests must not make real network requests ({request.url.host}). "
        "Pass an httpx.Client with httpx.MockTransport instead."
    )


@pytest.fixture(autouse=True)
def isolated_data_sources(monkeypatch: pytest.MonkeyPatch) -> Generator[None, None, None]:
    """Ignore data-source settings from a developer's .env and block real HTTP calls.

    Every test starts with an empty integrations cache and providers set to
    the default ("mock"). Tests that need other values set them themselves.
    """
    for name in (
        "weather_provider",
        "geocoding_provider",
        "news_provider",
        "routes_provider",
        "news_api_key",
        "routes_api_key",
        "settings_encryption_key",
    ):
        monkeypatch.setattr(settings, name, None)
    # Retries happen without the real 0.5 second wait.
    monkeypatch.setattr(base, "pause", lambda seconds: None)
    monkeypatch.setattr(
        base, "make_client", lambda: httpx.Client(transport=httpx.MockTransport(refuse_real_network))
    )
    shared_cache.clear()
    yield
    shared_cache.clear()


# ----- Shared fixtures for the module contract tests -----

EXAMPLE_TRIP: dict[str, Any] = {
    "origin": "Kuala Lumpur",
    "destination": "Penang",
    "start_date": "2026-12-01",
    "end_date": "2026-12-05",
    "travellers": 2,
    "budget": 1500.0,
    "currency": "MYR",
    "interests": ["nature", "local markets"],
    "request_text": "A relaxing nature trip for two.",
}


def sign_in(test_client: TestClient, email: str = TEST_ACCOUNT.email) -> None:
    """Sign a test client in as a built-in account (sets the login cookie)."""
    response = test_client.post(
        "/api/users/login", json={"email": email, "password": INITIAL_PASSWORD}
    )
    assert response.status_code == 200, response.text


@pytest.fixture
def client(test_engine: Engine) -> Generator[TestClient, None, None]:
    """Start the app (which seeds the built-in accounts) signed in as Test User (ID 1)."""
    with TestClient(app) as test_client:
        sign_in(test_client)
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def make_trip(client: TestClient) -> Callable[..., dict[str, Any]]:
    """Return a function that creates a trip through /api/trips.

    Any keyword argument replaces a field of EXAMPLE_TRIP.
    """

    def _make_trip(**overrides: Any) -> dict[str, Any]:
        response = client.post("/api/trips", json={**EXAMPLE_TRIP, **overrides})
        assert response.status_code == 201, response.text
        return response.json()

    return _make_trip


@pytest.fixture
def trip(make_trip: Callable[..., dict[str, Any]]) -> dict[str, Any]:
    """A trip owned by the logged-in test user, from 2026-12-01 to 2026-12-05."""
    return make_trip()


@pytest.fixture
def other_users_trip_id(client: TestClient, test_engine: Engine) -> int:
    """Create a trip owned by a second user and return its ID."""
    # Test setup only: feature modules themselves must never import users.models.
    with Session(test_engine) as session:
        user = User(name="Other User", email="other@example.com")
        session.add(user)
        session.commit()
        session.refresh(user)
        other_user = UserRead.model_validate(user)

    app.dependency_overrides[get_current_user] = lambda: other_user
    response = client.post("/api/trips", json=EXAMPLE_TRIP)
    app.dependency_overrides.clear()
    assert response.status_code == 201
    return response.json()["id"]


@pytest.fixture
def logged_out(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Sign the client out, so protected endpoints return 401."""
    client.cookies.clear()

