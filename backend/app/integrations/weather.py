"""Daily weather forecasts.

Every provider returns one DailyWeather per requested date, in date order.
A day the provider cannot cover (beyond its forecast horizon, or with missing
values) is still in the list, with null values and weather_status
"unavailable" (AGENTS.md rule 5). It is never guessed.
"""

from abc import ABC, abstractmethod
from collections.abc import Callable
from calendar import monthrange
from datetime import date, datetime, timedelta, timezone
from typing import Any, Literal

import httpx
from pydantic import BaseModel

from app.integrations.base import ExternalServiceError, get_json
from app.integrations.cache import TTLCache

WeatherStatus = Literal["available", "unavailable"]


class DailyWeather(BaseModel):
    """The forecast for one day. Values are None when weather_status is "unavailable"."""

    date: date
    condition: str | None
    temp_min_c: float | None
    temp_max_c: float | None
    precipitation_mm: float | None
    warnings: list[str]
    weather_status: WeatherStatus
    source: str
    retrieved_at: datetime


class DailyClimateNormal(BaseModel):
    """An estimate for a trip date based on the same dates in earlier years."""

    date: date
    temp_min_c: float
    temp_max_c: float
    precipitation_mm: float
    years_sampled: int
    source: str
    retrieved_at: datetime


def utc_now() -> datetime:
    """Return the current UTC time."""
    return datetime.now(timezone.utc)


def dates_between(start_date: date, end_date: date) -> list[date]:
    """Every date from start_date to end_date, including both."""
    if end_date < start_date:
        raise ValueError("end_date must not be before start_date")
    day_count = (end_date - start_date).days + 1
    return [start_date + timedelta(days=offset) for offset in range(day_count)]


def unavailable_day(day: date, source: str, retrieved_at: datetime) -> DailyWeather:
    """A day without forecast data."""
    return DailyWeather(
        date=day,
        condition=None,
        temp_min_c=None,
        temp_max_c=None,
        precipitation_mm=None,
        warnings=[],
        weather_status="unavailable",
        source=source,
        retrieved_at=retrieved_at,
    )


class WeatherProvider(ABC):
    """What every weather provider must offer."""

    @abstractmethod
    def get_forecast(
        self, lat: float, lng: float, start_date: date, end_date: date
    ) -> list[DailyWeather]:
        """Return one DailyWeather per date from start_date to end_date.

        Raises ExternalServiceError when the outside service fails as a whole.
        """

    def get_climate_normals(
        self, lat: float, lng: float, start_date: date, end_date: date
    ) -> list[DailyClimateNormal]:
        """Return historical same-season estimates when a future forecast is unavailable."""
        return []


# ---------- Weather codes and warnings ----------

# WMO weather codes used by Open-Meteo, turned into short readable words.
# Source: https://open-meteo.com/en/docs ("WMO Weather interpretation codes").
WMO_CONDITIONS: dict[int, str] = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Freezing fog",
    51: "Light drizzle",
    53: "Drizzle",
    55: "Heavy drizzle",
    56: "Light freezing drizzle",
    57: "Freezing drizzle",
    61: "Light rain",
    63: "Rain",
    65: "Heavy rain",
    66: "Light freezing rain",
    67: "Freezing rain",
    71: "Light snow",
    73: "Snow",
    75: "Heavy snow",
    77: "Snow grains",
    80: "Light rain showers",
    81: "Rain showers",
    82: "Violent rain showers",
    85: "Light snow showers",
    86: "Snow showers",
    95: "Thunderstorm",
    96: "Thunderstorm with hail",
    99: "Thunderstorm with heavy hail",
}

# Warning thresholds. Change them here so every provider uses the same rules.
# 50 mm of rain in one day is the usual meteorological line for "heavy rain";
# Malaysia's MetMalaysia also issues heavy rain warnings from about this level.
HEAVY_RAIN_THRESHOLD_MM = 50.0
# Weather codes that mean heavy rain even when the daily total is lower.
HEAVY_RAIN_CODES = {65, 67, 82}
# Weather codes that mean a thunderstorm.
THUNDERSTORM_CODES = {95, 96, 99}

HEAVY_RAIN_WARNING = "Heavy rain expected"
THUNDERSTORM_WARNING = "Thunderstorms expected"


def condition_for_code(code: int) -> str:
    """Return the readable condition for a WMO weather code."""
    return WMO_CONDITIONS.get(code, f"Unknown weather (code {code})")


def warnings_for(code: int, precipitation_mm: float) -> list[str]:
    """Return the warnings for one day, using the thresholds above."""
    warnings = []
    if precipitation_mm >= HEAVY_RAIN_THRESHOLD_MM or code in HEAVY_RAIN_CODES:
        warnings.append(HEAVY_RAIN_WARNING)
    if code in THUNDERSTORM_CODES:
        warnings.append(THUNDERSTORM_WARNING)
    return warnings


# ---------- Open-Meteo ----------


class OpenMeteoProvider(WeatherProvider):
    """Real forecasts from Open-Meteo (free, no API key).

    API documentation: https://open-meteo.com/en/docs
    """

    SOURCE = "Open-Meteo"
    PROVIDER_ID = "open-meteo"
    URL = "https://api.open-meteo.com/v1/forecast"
    ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
    # Open-Meteo forecasts up to 16 days ahead. We ask for at most 14 days so a
    # time-zone difference between our server and the destination never pushes
    # a date past the limit (Open-Meteo rejects the whole request then).
    FORECAST_HORIZON_DAYS = 14
    # Open-Meteo also has the recent past; one day back covers time zones that
    # are already "tomorrow" compared with our server.
    PAST_DAYS_ALLOWED = 1

    def __init__(
        self,
        http_client: httpx.Client | None = None,
        cache: TTLCache | None = None,
        now: Callable[[], datetime] = utc_now,
    ) -> None:
        """`http_client`, `cache` and `now` can be replaced in tests.

        With cache=None every call asks Open-Meteo (used by "Test connection").
        """
        self.http_client = http_client
        self.cache = cache
        self.now = now

    def get_forecast(
        self, lat: float, lng: float, start_date: date, end_date: date
    ) -> list[DailyWeather]:
        """Return one DailyWeather per date; uncovered days are "unavailable"."""
        requested_dates = dates_between(start_date, end_date)
        cache_params = {"lat": lat, "lng": lng, "start": start_date, "end": end_date}
        if self.cache is not None:
            cached = self.cache.get("weather", self.PROVIDER_ID, cache_params)
            if cached is not None:
                return cached

        retrieved_at = self.now()
        today = retrieved_at.date()
        first_allowed = today - timedelta(days=self.PAST_DAYS_ALLOWED)
        last_allowed = today + timedelta(days=self.FORECAST_HORIZON_DAYS)

        # Only ask for the dates Open-Meteo can answer.
        ask_from = max(start_date, first_allowed)
        ask_to = min(end_date, last_allowed)
        days_by_date: dict[date, DailyWeather] = {}
        if ask_from <= ask_to:
            data = get_json(
                self.SOURCE,
                self.URL,
                {
                    "latitude": lat,
                    "longitude": lng,
                    "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum",
                    "timezone": "auto",
                    "start_date": ask_from.isoformat(),
                    "end_date": ask_to.isoformat(),
                },
                client=self.http_client,
            )
            days_by_date = self._parse_daily(data, retrieved_at)

        result = [
            days_by_date.get(day) or unavailable_day(day, self.SOURCE, retrieved_at)
            for day in requested_dates
        ]
        if self.cache is not None:
            self.cache.set("weather", self.PROVIDER_ID, cache_params, result)
        return result

    def _parse_daily(self, data: Any, retrieved_at: datetime) -> dict[date, DailyWeather]:
        """Read Open-Meteo's "daily" block into DailyWeather objects by date.

        Open-Meteo sends parallel lists, for example:
            {"daily": {"time": ["2026-12-01", ...], "weather_code": [3, ...], ...}}
        A day with any missing value (null) becomes "unavailable".
        """
        try:
            daily = data["daily"]
            times = daily["time"]
            codes = daily["weather_code"]
            max_temps = daily["temperature_2m_max"]
            min_temps = daily["temperature_2m_min"]
            rain = daily["precipitation_sum"]
        except (KeyError, TypeError):
            raise ExternalServiceError(self.SOURCE, "sent data in an unexpected format")

        days: dict[date, DailyWeather] = {}
        for index, time_text in enumerate(times):
            try:
                day = date.fromisoformat(time_text)
                code = codes[index]
                temp_max = max_temps[index]
                temp_min = min_temps[index]
                precipitation = rain[index]
            except (IndexError, TypeError, ValueError):
                raise ExternalServiceError(self.SOURCE, "sent data in an unexpected format")

            if None in (code, temp_max, temp_min, precipitation):
                days[day] = unavailable_day(day, self.SOURCE, retrieved_at)
                continue
            days[day] = DailyWeather(
                date=day,
                condition=condition_for_code(int(code)),
                temp_min_c=float(temp_min),
                temp_max_c=float(temp_max),
                precipitation_mm=float(precipitation),
                warnings=warnings_for(int(code), float(precipitation)),
                weather_status="available",
                source=self.SOURCE,
                retrieved_at=retrieved_at,
            )
        return days

    def get_climate_normals(
        self, lat: float, lng: float, start_date: date, end_date: date
    ) -> list[DailyClimateNormal]:
        """Average the same trip dates across up to five recent completed years."""
        requested_dates = dates_between(start_date, end_date)
        cache_params = {"lat": lat, "lng": lng, "start": start_date, "end": end_date}
        if self.cache is not None:
            cached = self.cache.get("weather_climate", self.PROVIDER_ID, cache_params)
            if cached is not None:
                return cached

        retrieved_at = self.now()
        today = retrieved_at.date()
        samples: list[list[tuple[float, float, float]]] = [
            [] for _ in requested_dates
        ]
        duration = len(requested_dates)

        for year_offset in range(1, 6):
            historical_year = today.year - year_offset
            historical_start = _date_in_year(start_date, historical_year)
            historical_end = historical_start + timedelta(days=duration - 1)
            # Archive data is normally updated with a short delay.
            if historical_end > today - timedelta(days=5):
                continue
            data = get_json(
                self.SOURCE,
                self.ARCHIVE_URL,
                {
                    "latitude": lat,
                    "longitude": lng,
                    "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum",
                    "timezone": "auto",
                    "start_date": historical_start.isoformat(),
                    "end_date": historical_end.isoformat(),
                },
                client=self.http_client,
            )
            try:
                daily = data["daily"]
                mins = daily["temperature_2m_min"]
                maxs = daily["temperature_2m_max"]
                rain = daily["precipitation_sum"]
            except (KeyError, TypeError):
                raise ExternalServiceError(self.SOURCE, "sent data in an unexpected format")

            if min(len(mins), len(maxs), len(rain)) != duration:
                continue
            for index in range(duration):
                if None not in (mins[index], maxs[index], rain[index]):
                    samples[index].append(
                        (float(mins[index]), float(maxs[index]), float(rain[index]))
                    )

        result = []
        for day, values in zip(requested_dates, samples):
            if not values:
                continue
            result.append(
                DailyClimateNormal(
                    date=day,
                    temp_min_c=sum(item[0] for item in values) / len(values),
                    temp_max_c=sum(item[1] for item in values) / len(values),
                    precipitation_mm=sum(item[2] for item in values) / len(values),
                    years_sampled=len(values),
                    source=f"{self.SOURCE} historical same-season average",
                    retrieved_at=retrieved_at,
                )
            )
        if self.cache is not None:
            self.cache.set("weather_climate", self.PROVIDER_ID, cache_params, result)
        return result


def _date_in_year(value: date, year: int) -> date:
    """Map a calendar date to a nearby year, clamping leap day when needed."""
    day = min(value.day, monthrange(year, value.month)[1])
    return date(year, value.month, day)


# ---------- Mock data ----------

# (condition, min °C, max °C, rain mm, WMO code) for a typical week in Penang.
# None means "this day is unavailable", so pages can test that case too.
MOCK_PATTERN: list[tuple[str, float, float, float, int] | None] = [
    ("Partly cloudy", 25.0, 32.0, 1.2, 2),
    ("Thunderstorm", 24.5, 31.0, 38.4, 95),
    None,
    ("Rain showers", 24.0, 30.5, 12.6, 81),
    ("Mainly clear", 25.5, 33.0, 0.0, 1),
]


class MockWeatherProvider(WeatherProvider):
    """Fixed, realistic weather. No internet needed.

    The days repeat the 5-day MOCK_PATTERN from start_date onward; the third
    day of every five is "unavailable".
    """

    SOURCE = "Mock data"

    def __init__(self, now: Callable[[], datetime] = utc_now) -> None:
        self.now = now

    def get_forecast(
        self, lat: float, lng: float, start_date: date, end_date: date
    ) -> list[DailyWeather]:
        """Return mock weather for each date."""
        retrieved_at = self.now()
        result = []
        for index, day in enumerate(dates_between(start_date, end_date)):
            pattern = MOCK_PATTERN[index % len(MOCK_PATTERN)]
            if pattern is None:
                result.append(unavailable_day(day, self.SOURCE, retrieved_at))
                continue
            condition, temp_min, temp_max, rain, code = pattern
            result.append(
                DailyWeather(
                    date=day,
                    condition=condition,
                    temp_min_c=temp_min,
                    temp_max_c=temp_max,
                    precipitation_mm=rain,
                    warnings=warnings_for(code, rain),
                    weather_status="available",
                    source=self.SOURCE,
                    retrieved_at=retrieved_at,
                )
            )
        return result
