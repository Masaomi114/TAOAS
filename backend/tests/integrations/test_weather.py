"""Tests for the weather providers. Open-Meteo is faked with httpx.MockTransport."""

from datetime import date

import httpx
import pytest

from app.integrations.base import ExternalServiceError
from app.integrations.cache import TTLCache
from app.integrations.weather import (
    HEAVY_RAIN_THRESHOLD_MM,
    HEAVY_RAIN_WARNING,
    THUNDERSTORM_WARNING,
    MockWeatherProvider,
    OpenMeteoProvider,
    condition_for_code,
    warnings_for,
)
from tests.integrations.fake_services import (
    FIXED_NOW,
    RecordingHandler,
    client_for,
    fixed_now,
    forecast_body,
    forecast_handler,
)

DEC_1 = date(2026, 12, 1)
DEC_3 = date(2026, 12, 3)


def open_meteo(handler: RecordingHandler, cache: TTLCache | None = None) -> OpenMeteoProvider:
    """An OpenMeteoProvider that talks to `handler` instead of the internet."""
    return OpenMeteoProvider(http_client=client_for(handler), cache=cache, now=fixed_now)


def test_normal_forecast() -> None:
    """One available day per requested date, with source and retrieved_at."""
    handler = RecordingHandler([forecast_handler])

    days = open_meteo(handler).get_forecast(5.4141, 100.3288, DEC_1, DEC_3)

    assert [day.date for day in days] == [DEC_1, date(2026, 12, 2), DEC_3]
    first = days[0]
    assert first.weather_status == "available"
    assert first.condition == "Partly cloudy"
    assert first.temp_min_c == 25.1
    assert first.temp_max_c == 32.4
    assert first.precipitation_mm == 1.5
    assert first.warnings == []
    assert first.source == "Open-Meteo"
    assert first.retrieved_at == FIXED_NOW

    params = handler.requests[0].url.params
    assert handler.requests[0].url.host == "api.open-meteo.com"
    assert params["latitude"] == "5.4141"
    assert params["longitude"] == "100.3288"
    assert params["timezone"] == "auto"
    assert params["daily"] == (
        "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum"
    )
    assert params["start_date"] == "2026-12-01"
    assert params["end_date"] == "2026-12-03"


def test_missing_values_make_the_day_unavailable() -> None:
    """A null value is never guessed: the whole day becomes unavailable."""
    body = forecast_body(DEC_1, DEC_3)
    body["daily"]["temperature_2m_max"][1] = None
    body["daily"]["precipitation_sum"][2] = None
    handler = RecordingHandler([httpx.Response(200, json=body)])

    days = open_meteo(handler).get_forecast(5.4, 100.3, DEC_1, DEC_3)

    assert [day.weather_status for day in days] == ["available", "unavailable", "unavailable"]
    missing = days[1]
    assert missing.condition is None
    assert missing.temp_min_c is None
    assert missing.temp_max_c is None
    assert missing.precipitation_mm is None
    assert missing.source == "Open-Meteo"


def test_dates_beyond_the_horizon_are_unavailable_and_not_requested() -> None:
    """Only dates Open-Meteo can cover are requested; later ones are unavailable."""
    handler = RecordingHandler([forecast_handler])

    days = open_meteo(handler).get_forecast(5.4, 100.3, date(2026, 12, 14), date(2026, 12, 17))

    # FIXED_NOW is 1 Dec, so the horizon ends on 15 Dec (14 days ahead).
    assert handler.requests[0].url.params["end_date"] == "2026-12-15"
    assert [day.weather_status for day in days] == [
        "available",
        "available",
        "unavailable",
        "unavailable",
    ]


def test_a_trip_far_in_the_future_makes_no_request() -> None:
    """When no date is coverable, Open-Meteo is not asked at all."""
    handler = RecordingHandler([])

    days = open_meteo(handler).get_forecast(5.4, 100.3, date(2027, 3, 1), date(2027, 3, 2))

    assert handler.requests == []
    assert [day.weather_status for day in days] == ["unavailable", "unavailable"]
    assert all(day.source == "Open-Meteo" for day in days)


def test_a_date_missing_from_the_answer_is_unavailable() -> None:
    """If Open-Meteo leaves out a requested day, that day is unavailable."""
    handler = RecordingHandler([httpx.Response(200, json=forecast_body(DEC_1, DEC_1))])

    days = open_meteo(handler).get_forecast(5.4, 100.3, DEC_1, date(2026, 12, 2))

    assert [day.weather_status for day in days] == ["available", "unavailable"]


def test_timeout_raises_external_service_error() -> None:
    """Two timeouts in a row become one readable ExternalServiceError."""
    handler = RecordingHandler([httpx.ReadTimeout("slow"), httpx.ReadTimeout("slow")])

    with pytest.raises(ExternalServiceError, match="did not answer"):
        open_meteo(handler).get_forecast(5.4, 100.3, DEC_1, DEC_1)


def test_server_error_then_success_on_retry() -> None:
    """A 500 answer is retried once and the second answer is used."""
    handler = RecordingHandler([httpx.Response(500), forecast_handler])

    days = open_meteo(handler).get_forecast(5.4, 100.3, DEC_1, DEC_1)

    assert len(handler.requests) == 2
    assert days[0].weather_status == "available"


def test_malformed_json() -> None:
    """A broken body gives ExternalServiceError, not a crash."""
    handler = RecordingHandler([httpx.Response(200, text="{not json")])

    with pytest.raises(ExternalServiceError, match="not valid JSON"):
        open_meteo(handler).get_forecast(5.4, 100.3, DEC_1, DEC_1)


def test_unexpected_json_shape() -> None:
    """Valid JSON without the "daily" block is also a readable error."""
    handler = RecordingHandler([httpx.Response(200, json={"error": True})])

    with pytest.raises(ExternalServiceError, match="unexpected format"):
        open_meteo(handler).get_forecast(5.4, 100.3, DEC_1, DEC_1)


def test_results_are_cached() -> None:
    """The same question within 30 minutes is answered from the cache."""
    handler = RecordingHandler([forecast_handler])
    provider = open_meteo(handler, cache=TTLCache())

    first = provider.get_forecast(5.4, 100.3, DEC_1, DEC_3)
    second = provider.get_forecast(5.4, 100.3, DEC_1, DEC_3)

    assert len(handler.requests) == 1
    assert second == first


def test_end_before_start_is_rejected() -> None:
    """A reversed date range is a programming error."""
    with pytest.raises(ValueError):
        MockWeatherProvider().get_forecast(5.4, 100.3, DEC_3, DEC_1)


def test_weather_codes_and_warnings() -> None:
    """The WMO table gives readable words; warnings follow the thresholds."""
    assert condition_for_code(0) == "Clear sky"
    assert condition_for_code(95) == "Thunderstorm"
    assert condition_for_code(1234) == "Unknown weather (code 1234)"

    assert warnings_for(2, 1.0) == []
    assert warnings_for(63, HEAVY_RAIN_THRESHOLD_MM) == [HEAVY_RAIN_WARNING]
    assert warnings_for(65, 10.0) == [HEAVY_RAIN_WARNING]
    assert warnings_for(95, 10.0) == [THUNDERSTORM_WARNING]
    assert warnings_for(99, 80.0) == [HEAVY_RAIN_WARNING, THUNDERSTORM_WARNING]


def test_open_meteo_thunderstorm_day_has_a_warning() -> None:
    """Warnings are attached to real Open-Meteo days too."""
    body = forecast_body(DEC_1, DEC_1)
    body["daily"]["weather_code"][0] = 95
    body["daily"]["precipitation_sum"][0] = 62.0
    handler = RecordingHandler([httpx.Response(200, json=body)])

    day = open_meteo(handler).get_forecast(5.4, 100.3, DEC_1, DEC_1)[0]

    assert day.condition == "Thunderstorm"
    assert day.warnings == [HEAVY_RAIN_WARNING, THUNDERSTORM_WARNING]


def test_mock_weather_has_realistic_and_unavailable_days() -> None:
    """The mock gives one result per date, including an unavailable day."""
    days = MockWeatherProvider(now=fixed_now).get_forecast(5.4, 100.3, DEC_1, date(2026, 12, 5))

    assert len(days) == 5
    assert all(day.source == "Mock data" for day in days)
    assert days[0].weather_status == "available"
    assert days[0].temp_max_c is not None
    assert days[1].warnings == [THUNDERSTORM_WARNING]
    unavailable = [day for day in days if day.weather_status == "unavailable"]
    assert len(unavailable) == 1
    assert unavailable[0].temp_max_c is None
    assert unavailable[0].condition is None
