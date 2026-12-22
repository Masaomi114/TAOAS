"""Give modules the provider the integration lead chose for each service.

Use these functions in your module, never a provider class directly:

    from app.integrations.registry import get_geocoding_provider, get_weather_provider

    place = get_geocoding_provider(session).geocode(trip.destination)
    days = get_weather_provider(session).get_forecast(place.lat, place.lng, start, end)

Each call reads the current setting from the database (via
app.datasources.service.resolve_setting), so a change on the Data Sources
page applies to the very next request without restarting the backend.
"""

import logging
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

from sqlmodel import Session

from app.datasources.service import resolve_setting
from app.integrations.base import ExternalServiceError
from app.integrations.budget_quotes import (
    AccommodationQuoteProvider,
    TransportationQuoteProvider,
)
from app.integrations.cache import TTLCache, shared_cache
from app.integrations.catalog import get_service_info
from app.integrations.deepseek import DeepSeekProvider, LanguageProvider
from app.integrations.geocoding import (
    GeocodingProvider,
    MockGeocodingProvider,
    OpenMeteoGeocodingProvider,
)
from app.integrations.news import (
    GdeltNewsProvider,
    MockNewsProvider,
    NewsProvider,
    USStateTravelAdvisoryProvider,
)
from app.integrations.routes import MockRouteProvider, OpenRouteServiceProvider, RouteProvider
from app.integrations.weather import MockWeatherProvider, OpenMeteoProvider, WeatherProvider

logger = logging.getLogger(__name__)


# ---------- For modules ----------


def get_weather_provider(session: Session) -> WeatherProvider:
    """The weather provider chosen right now."""
    setting = resolve_setting(session, "weather")
    return build_weather_provider(setting.provider, setting.api_key, shared_cache)


def get_geocoding_provider(session: Session) -> GeocodingProvider:
    """The geocoding provider chosen right now."""
    setting = resolve_setting(session, "geocoding")
    return build_geocoding_provider(setting.provider, setting.api_key, shared_cache)


def get_news_provider(session: Session) -> NewsProvider:
    """The news provider chosen right now."""
    setting = resolve_setting(session, "news")
    return build_news_provider(setting.provider, setting.api_key, shared_cache)


def get_route_provider(session: Session) -> RouteProvider:
    """The route provider chosen right now."""
    setting = resolve_setting(session, "routes")
    return build_route_provider(setting.provider, setting.api_key, shared_cache)


def get_transportation_quote_provider(
    session: Session,
) -> TransportationQuoteProvider | None:
    """Return the selected fare provider, or None until one is configured.

    Fare vendors have not been chosen or added to the Data Sources catalog.
    This getter is the integration boundary the budget module uses meanwhile.
    """
    return None


def get_accommodation_quote_provider(
    session: Session,
) -> AccommodationQuoteProvider | None:
    """Return the selected stay provider, or None until one is configured."""
    return None


def get_language_provider() -> LanguageProvider:
    """Build the configured language provider from backend environment settings."""
    from app.core.config import settings

    return DeepSeekProvider(
        api_key=settings.deepseek_api_key,
        model=settings.deepseek_model,
        base_url=settings.deepseek_base_url,
        reasoning_effort=settings.deepseek_reasoning_effort,
    )


# ---------- Building providers ----------
# resolve_setting() only returns providers that are implemented and have the
# key they need, so "mock" at the end of each function is just a safe default.
# Only openrouteservice needs an api_key so far.


def build_weather_provider(
    provider_id: str, api_key: str | None, cache: TTLCache | None
) -> WeatherProvider:
    """Create the weather provider with this id."""
    if provider_id == "open-meteo":
        return OpenMeteoProvider(cache=cache)
    return MockWeatherProvider()


def build_geocoding_provider(
    provider_id: str, api_key: str | None, cache: TTLCache | None
) -> GeocodingProvider:
    """Create the geocoding provider with this id."""
    if provider_id == "open-meteo":
        return OpenMeteoGeocodingProvider(cache=cache)
    return MockGeocodingProvider()


def build_news_provider(
    provider_id: str, api_key: str | None, cache: TTLCache | None = None
) -> NewsProvider:
    """Create the news provider with this id."""
    if provider_id == "gdelt":
        return GdeltNewsProvider(cache=cache)
    if provider_id == "us-travel-advisories":
        return USStateTravelAdvisoryProvider(cache=cache)
    return MockNewsProvider()


def build_route_provider(
    provider_id: str, api_key: str | None, cache: TTLCache | None = None
) -> RouteProvider:
    """Create the route provider with this id."""
    if provider_id == "openrouteservice" and api_key:
        return OpenRouteServiceProvider(api_key=api_key, cache=cache)
    return MockRouteProvider()


# ---------- "Test connection" on the Data Sources page ----------

# George Town, Penang: the place used for every test request.
TEST_PLACE_NAME = "Penang"
TEST_LAT = 5.4141
TEST_LNG = 100.3288
# Penang International Airport, the destination of the test route.
TEST_ROUTE_DEST_LAT = 5.2971
TEST_ROUTE_DEST_LNG = 100.2770


@dataclass
class ConnectionCheck:
    """The outcome of one test request."""

    ok: bool
    message: str
    latency_ms: int | None
    sample_summary: str | None


def run_connection_test(service: str, provider_id: str, api_key: str | None) -> ConnectionCheck:
    """Send one small real request through a provider, without the cache.

    Never raises: every problem becomes ok=False with a readable message.
    """
    info = get_service_info(service)
    provider_info = info.find_provider(provider_id) if info else None
    provider_name = provider_info.display_name if provider_info else provider_id

    started = time.perf_counter()
    try:
        ok, sample_summary = run_sample_request(service, provider_id, api_key)
    except ExternalServiceError as error:
        latency_ms = elapsed_ms(started)
        return ConnectionCheck(
            ok=False,
            message=f"{error.service} {error.message}.",
            latency_ms=latency_ms,
            sample_summary=None,
        )
    except Exception as error:  # noqa: BLE001 - the test must never crash the page.
        # Only the error type is logged: its text could contain a URL with a key.
        logger.error("Connection test for %s failed: %s", service, type(error).__name__)
        return ConnectionCheck(
            ok=False,
            message=f"Unexpected error while testing {provider_name} ({type(error).__name__}). "
            "See the backend log.",
            latency_ms=None,
            sample_summary=None,
        )

    latency_ms = elapsed_ms(started)
    if not ok:
        return ConnectionCheck(
            ok=False,
            message=f"{provider_name} answered, but {sample_summary}.",
            latency_ms=latency_ms,
            sample_summary=None,
        )
    if provider_id == "mock":
        message = "Mock data works. No outside service is called."
    else:
        message = f"{provider_name} answered in {latency_ms} ms."
    return ConnectionCheck(
        ok=True,
        message=message,
        latency_ms=latency_ms,
        sample_summary=sample_summary,
    )


def elapsed_ms(started: float) -> int:
    """Milliseconds since `started` (a time.perf_counter() value)."""
    return round((time.perf_counter() - started) * 1000)


def get_today() -> date:
    """Today's date in UTC."""
    return datetime.now(timezone.utc).date()


def run_sample_request(service: str, provider_id: str, api_key: str | None) -> tuple[bool, str]:
    """Ask the provider one small question.

    Returns (True, summary of the answer) or (False, what was missing).
    """
    today = get_today()

    if service == "weather":
        tomorrow = today + timedelta(days=1)
        provider = build_weather_provider(provider_id, api_key, cache=None)
        day = provider.get_forecast(TEST_LAT, TEST_LNG, tomorrow, tomorrow)[0]
        if day.weather_status != "available":
            return False, "it had no forecast for tomorrow in George Town, Penang"
        return True, (
            f"Tomorrow in George Town: {day.condition}, "
            f"{day.temp_min_c:.0f}–{day.temp_max_c:.0f} °C, {day.precipitation_mm:.1f} mm rain"
        )

    if service == "geocoding":
        provider = build_geocoding_provider(provider_id, api_key, cache=None)
        place = provider.geocode(TEST_PLACE_NAME)
        if place is None:
            return False, f"it found no place called {TEST_PLACE_NAME}"
        country = f", {place.country}" if place.country else ""
        return True, f"{place.name}{country}: {place.lat:.4f}, {place.lng:.4f}"

    if service == "news":
        provider = build_news_provider(provider_id, api_key, cache=None)
        articles = provider.search("Penang, Malaysia", today, today + timedelta(days=7))
        if not articles:
            return True, f"No recent articles about {TEST_PLACE_NAME}"
        return True, f"{len(articles)} articles, e.g. “{articles[0].title}”"

    if service == "routes":
        provider = build_route_provider(provider_id, api_key)
        route = provider.get_route(
            TEST_LAT, TEST_LNG, TEST_ROUTE_DEST_LAT, TEST_ROUTE_DEST_LNG, "driving"
        )
        if route.route_status != "available":
            return False, "it found no route from George Town to Penang Airport"
        return True, (
            f"George Town → Penang Airport by car: {route.distance_km:.1f} km, "
            f"{route.duration_min:.0f} min"
        )

    raise ValueError(f"Unknown service {service}")
