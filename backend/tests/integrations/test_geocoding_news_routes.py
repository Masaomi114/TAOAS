"""Tests for the geocoding, news and route providers."""

from datetime import date

import httpx
import pytest

from app.integrations.base import ExternalServiceError
from app.integrations.cache import TTLCache
from app.integrations.geocoding import MockGeocodingProvider, OpenMeteoGeocodingProvider
from app.integrations.news import MockNewsProvider
from app.integrations.routes import MockRouteProvider
from tests.integrations.fake_services import FIXED_NOW, RecordingHandler, client_for, fixed_now

PENANG_ANSWER = {
    "results": [
        {
            "id": 1735106,
            "name": "George Town",
            "latitude": 5.41123,
            "longitude": 100.33543,
            "country": "Malaysia",
            "admin1": "Penang",
        }
    ],
    "generationtime_ms": 0.6,
}


def geocoder(handler: RecordingHandler, cache: TTLCache | None = None) -> OpenMeteoGeocodingProvider:
    """An OpenMeteoGeocodingProvider that talks to `handler`."""
    return OpenMeteoGeocodingProvider(http_client=client_for(handler), cache=cache, now=fixed_now)


def test_open_meteo_geocoding_finds_a_place() -> None:
    """The first result is returned with source and retrieved_at."""
    handler = RecordingHandler([httpx.Response(200, json=PENANG_ANSWER)])

    place = geocoder(handler).geocode("Penang")

    assert place is not None
    assert place.name == "George Town"
    assert place.country == "Malaysia"
    assert place.lat == pytest.approx(5.41123)
    assert place.lng == pytest.approx(100.33543)
    assert place.source == "Open-Meteo"
    assert place.retrieved_at == FIXED_NOW
    request = handler.requests[0]
    assert request.url.host == "geocoding-api.open-meteo.com"
    assert request.url.params["name"] == "Penang"
    assert request.url.params["count"] == "1"


def test_open_meteo_geocoding_not_found_returns_none() -> None:
    """Open-Meteo leaves out "results" when nothing matches."""
    handler = RecordingHandler([httpx.Response(200, json={"generationtime_ms": 0.2})])

    assert geocoder(handler).geocode("Nowhere-at-all") is None


def test_open_meteo_geocoding_errors_and_cache() -> None:
    """Errors are ExternalServiceError; found places are cached."""
    failing = RecordingHandler([httpx.Response(500), httpx.Response(500)])
    with pytest.raises(ExternalServiceError):
        geocoder(failing).geocode("Penang")

    handler = RecordingHandler([httpx.Response(200, json=PENANG_ANSWER)])
    provider = geocoder(handler, cache=TTLCache())
    provider.geocode("Penang")
    provider.geocode("  penang ")
    assert len(handler.requests) == 1


def test_blank_place_name_returns_none_without_a_request() -> None:
    """An empty name is not sent to Open-Meteo."""
    handler = RecordingHandler([])
    assert geocoder(handler).geocode("   ") is None
    assert handler.requests == []


def test_mock_geocoding() -> None:
    """The mock knows a few places and returns None for others."""
    provider = MockGeocodingProvider(now=fixed_now)

    place = provider.geocode("penang")
    assert place is not None
    assert (place.name, place.country, place.lat, place.lng) == (
        "Penang",
        "Malaysia",
        5.4141,
        100.3288,
    )
    assert place.source == "Mock data"
    assert provider.geocode("Atlantis") is None


def test_mock_news() -> None:
    """Mock articles have title, url, source and published_at within the range."""
    articles = MockNewsProvider().search("Penang", date(2026, 12, 1), date(2026, 12, 5))

    assert len(articles) == 2
    for article in articles:
        assert "Penang" in article.title
        assert article.url.startswith("https://")
        assert article.source == "Mock data"
        assert date(2026, 12, 1) <= article.published_at.date() <= date(2026, 12, 5)


def test_mock_route() -> None:
    """The mock estimates a realistic drive and marks unknown modes unavailable."""
    provider = MockRouteProvider(now=fixed_now)

    route = provider.get_route(5.4141, 100.3288, 5.2971, 100.2770, "driving")
    assert route.route_status == "available"
    assert 15 < route.distance_km < 25
    assert 20 <= route.duration_min <= 40
    assert route.source == "Mock data"
    assert route.retrieved_at == FIXED_NOW

    unknown = provider.get_route(5.4, 100.3, 5.3, 100.2, "teleport")
    assert unknown.route_status == "unavailable"
    assert unknown.distance_km is None
    assert unknown.duration_min is None
