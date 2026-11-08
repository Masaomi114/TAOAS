"""Tests for provider selection in app/integrations/registry.py."""

from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlmodel import Session

from app.core.config import settings
from app.integrations import base, registry
from app.integrations.geocoding import MockGeocodingProvider, OpenMeteoGeocodingProvider
from app.integrations.news import MockNewsProvider
from app.integrations.routes import MockRouteProvider
from app.integrations.weather import MockWeatherProvider, OpenMeteoProvider
from tests.integrations.fake_services import RecordingHandler, client_for, forecast_handler


def test_default_is_mock_for_every_service(client: TestClient, test_engine: Engine) -> None:
    """With nothing configured, every service uses mock data."""
    with Session(test_engine) as session:
        assert isinstance(registry.get_weather_provider(session), MockWeatherProvider)
        assert isinstance(registry.get_geocoding_provider(session), MockGeocodingProvider)
        assert isinstance(registry.get_news_provider(session), MockNewsProvider)
        assert isinstance(registry.get_route_provider(session), MockRouteProvider)


def test_environment_variable_selects_the_provider(
    client: TestClient, test_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """WEATHER_PROVIDER / GEOCODING_PROVIDER from .env are used when nothing is saved."""
    monkeypatch.setattr(settings, "weather_provider", "open-meteo")
    monkeypatch.setattr(settings, "geocoding_provider", "open-meteo")

    with Session(test_engine) as session:
        assert isinstance(registry.get_weather_provider(session), OpenMeteoProvider)
        assert isinstance(registry.get_geocoding_provider(session), OpenMeteoGeocodingProvider)


def test_saved_setting_beats_environment_and_applies_immediately(
    client: TestClient, test_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A provider saved on the Data Sources page wins, from the very next call."""
    monkeypatch.setattr(settings, "weather_provider", "open-meteo")

    response = client.patch("/api/datasources/weather", json={"provider": "mock"})
    assert response.status_code == 200
    with Session(test_engine) as session:
        assert isinstance(registry.get_weather_provider(session), MockWeatherProvider)

    client.patch("/api/datasources/weather", json={"provider": "open-meteo"})
    with Session(test_engine) as session:
        assert isinstance(registry.get_weather_provider(session), OpenMeteoProvider)


def test_unknown_environment_provider_falls_back_to_mock(
    client: TestClient, test_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A typo in .env never crashes a module; mock is used and a warning is shown."""
    monkeypatch.setattr(settings, "weather_provider", "openmeteo")

    with Session(test_engine) as session:
        assert isinstance(registry.get_weather_provider(session), MockWeatherProvider)

    weather = next(item for item in client.get("/api/datasources").json() if item["service"] == "weather")
    assert weather["provider"] == "mock"
    assert weather["value_source"] == "default"
    assert "openmeteo" in weather["warning"]
    assert "WEATHER_PROVIDER" in weather["warning"]


def test_not_implemented_environment_provider_falls_back_to_mock(
    client: TestClient, test_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A "coming soon" provider in .env is not used."""
    monkeypatch.setattr(settings, "news_provider", "newsapi")
    monkeypatch.setattr(settings, "news_api_key", "env-news-key-9999")

    with Session(test_engine) as session:
        assert isinstance(registry.get_news_provider(session), MockNewsProvider)


def test_changing_the_setting_clears_that_services_cache(
    client: TestClient, test_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Weather is cached, and a PATCH for weather empties the weather cache."""
    handler = RecordingHandler([forecast_handler, forecast_handler])
    monkeypatch.setattr(base, "make_client", lambda: client_for(handler))
    client.patch("/api/datasources/weather", json={"provider": "open-meteo"})
    today = date.today()

    with Session(test_engine) as session:
        registry.get_weather_provider(session).get_forecast(5.4, 100.3, today, today)
        registry.get_weather_provider(session).get_forecast(5.4, 100.3, today, today)
    assert len(handler.requests) == 1  # The second call used the cache.

    client.patch("/api/datasources/weather", json={"provider": "mock"})
    client.patch("/api/datasources/weather", json={"provider": "open-meteo"})
    with Session(test_engine) as session:
        registry.get_weather_provider(session).get_forecast(5.4, 100.3, today, today)
    assert len(handler.requests) == 2  # The cache was cleared, so it asked again.


def test_connection_test_never_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    """Even an unexpected exception becomes ok=False with a readable message."""

    def broken(*args: object) -> tuple[bool, str]:
        raise RuntimeError("boom with https://example.com/?key=secret")

    monkeypatch.setattr(registry, "run_sample_request", broken)

    check = registry.run_connection_test("weather", "open-meteo", None)

    assert check.ok is False
    assert "RuntimeError" in check.message
    assert "secret" not in check.message


def test_connection_test_for_each_mock_provider() -> None:
    """Every mock provider passes its own connection test."""
    for service in ("weather", "geocoding", "news", "routes"):
        check = registry.run_connection_test(service, "mock", None)
        assert check.ok, (service, check.message)
        assert check.sample_summary
        assert check.latency_ms is not None


def test_open_meteo_connection_test_uses_no_cache(monkeypatch: pytest.MonkeyPatch) -> None:
    """Two tests in a row both ask Open-Meteo (the test must be a real request)."""
    handler = RecordingHandler([forecast_handler, forecast_handler, httpx.Response(500), httpx.Response(500)])
    monkeypatch.setattr(base, "make_client", lambda: client_for(handler))

    assert registry.run_connection_test("weather", "open-meteo", None).ok
    assert registry.run_connection_test("weather", "open-meteo", None).ok
    failed = registry.run_connection_test("weather", "open-meteo", None)

    assert len(handler.requests) == 4
    assert failed.ok is False
    assert failed.message == "Open-Meteo had a server problem (HTTP 500); tried 2 times."
