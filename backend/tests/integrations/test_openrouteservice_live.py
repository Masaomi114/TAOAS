"""Opt-in live test against the real openrouteservice API.

Skipped unless TEST_ORS_API_KEY is set. Run it with test-ors.cmd (asks for
the key, hidden) instead of setting the variable by hand. It sends about 20
requests, well inside the free plan's per-minute limit. The key is never
printed; failures show only openrouteservice's error message.
"""

import os
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.integrations import base
from app.integrations.routes import OpenRouteServiceProvider
from app.integrations.registry import TEST_LAT, TEST_LNG, TEST_ROUTE_DEST_LAT, TEST_ROUTE_DEST_LNG
from app.itinerary.schemas import ItinerarySnapshot
from tests.contract_helpers import assert_matches_schema

API_KEY = os.environ.get("TEST_ORS_API_KEY", "")
pytestmark = pytest.mark.skipif(not API_KEY, reason="set TEST_ORS_API_KEY (use test-ors.cmd)")

# Saved at import time, before conftest replaces it with a client that refuses the internet.
REAL_MAKE_CLIENT = base.make_client


@pytest.fixture
def internet(monkeypatch: pytest.MonkeyPatch) -> None:
    """Allow real HTTP requests for this test only."""
    monkeypatch.setattr(base, "make_client", REAL_MAKE_CLIENT)


def test_george_town_to_airport_by_each_mode(internet: None) -> None:
    """Real road routes are plausible, ordered by speed, and transit stays unavailable."""
    provider = OpenRouteServiceProvider(api_key=API_KEY)
    started = datetime.now(timezone.utc)
    minutes: dict[str, float] = {}
    for mode in ("driving", "cycling", "walking"):
        route = provider.get_route(TEST_LAT, TEST_LNG, TEST_ROUTE_DEST_LAT, TEST_ROUTE_DEST_LNG, mode)
        print(f"\n  {mode}: {route.distance_km} km, {route.duration_min} min")
        assert route.route_status == "available"
        assert route.source == "openrouteservice"
        assert route.retrieved_at >= started
        # Straight line is about 14 km; real roads are longer, but not absurdly so.
        assert route.distance_km is not None and 12 <= route.distance_km <= 40
        assert route.duration_min is not None and route.duration_min > 0
        minutes[mode] = route.duration_min
    assert minutes["driving"] < minutes["cycling"] < minutes["walking"]

    transit = provider.get_route(TEST_LAT, TEST_LNG, TEST_ROUTE_DEST_LAT, TEST_ROUTE_DEST_LNG, "transit")
    assert transit.route_status == "unavailable" and transit.duration_min is None


def test_generated_itinerary_uses_real_travel_times(
    internet: None,
    monkeypatch: pytest.MonkeyPatch,
    client: TestClient,
    make_trip: Any,
) -> None:
    """Through the whole app: every leg between two visits has an openrouteservice time."""
    monkeypatch.setattr(settings, "routes_provider", "openrouteservice")
    monkeypatch.setattr(settings, "routes_api_key", API_KEY)
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-02")
    started = datetime.now(timezone.utc)

    response = client.post(
        "/api/itinerary/generate",
        json={"trip_id": trip["id"], "attractions": [], "expected_version": 0, "travel_mode": "driving"},
    )
    assert response.status_code in (200, 201), response.text
    snapshot = assert_matches_schema(response.json(), ItinerarySnapshot)

    legs = 0
    for day in snapshot.days:
        for previous, item in zip(day.items, day.items[1:]):
            legs += 1
            print(
                f"\n  {previous.attraction.name} -> {item.attraction.name}: "
                f"{item.travel_time_from_previous_min} min"
            )
            assert item.travel_time_status == "available"
            assert item.travel_time_source == "openrouteservice"
            estimate = item.travel_time_estimate
            assert estimate is not None and estimate.is_estimate is True
            assert estimate.retrieved_at >= started - timedelta(seconds=5)
            # Penang is small: no drive between two places takes over two hours.
            assert 0 <= item.travel_time_from_previous_min <= 120
    assert legs >= 1
