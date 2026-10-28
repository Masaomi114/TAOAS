"""Smoke tests for the public health and module endpoints (no database needed)."""

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    """Use an in-process HTTP client; no running server is needed."""
    with TestClient(app) as test_client:
        yield test_client


def test_health(client: TestClient) -> None:
    """The application health check returns its documented response."""
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.parametrize(
    "module", ["trips", "destination", "budget", "itinerary", "journal"]
)
def test_module_ping(client: TestClient, module: str) -> None:
    """Every module is registered under its own API prefix."""
    response = client.get(f"/api/{module}/ping")
    assert response.status_code == 200
    assert response.json() == {"module": module, "status": "ok"}
