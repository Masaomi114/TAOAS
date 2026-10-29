"""Fake Open-Meteo answers for tests, built with httpx.MockTransport.

No test may reach the internet. Each helper returns an httpx.Client whose
requests are answered by a Python function instead of a real server.
"""

from collections.abc import Callable
from datetime import date, datetime, timedelta, timezone
from typing import Any

import httpx

# A fixed "now" so tests do not depend on today's date.
FIXED_NOW = datetime(2026, 12, 1, 8, 0, tzinfo=timezone.utc)


def fixed_now() -> datetime:
    """Always 1 December 2026, 08:00 UTC."""
    return FIXED_NOW


def client_for(handler: Callable[[httpx.Request], httpx.Response]) -> httpx.Client:
    """An httpx.Client whose requests are answered by `handler`."""
    return httpx.Client(transport=httpx.MockTransport(handler))


def forecast_body(start: date, end: date) -> dict[str, Any]:
    """A realistic Open-Meteo forecast answer for every day from start to end."""
    times, codes, max_temps, min_temps, rain = [], [], [], [], []
    day = start
    while day <= end:
        times.append(day.isoformat())
        codes.append(2)
        max_temps.append(32.4)
        min_temps.append(25.1)
        rain.append(1.5)
        day += timedelta(days=1)
    return {
        "latitude": 5.41,
        "longitude": 100.33,
        "timezone": "Asia/Kuala_Lumpur",
        "daily_units": {"time": "iso8601", "temperature_2m_max": "°C"},
        "daily": {
            "time": times,
            "weather_code": codes,
            "temperature_2m_max": max_temps,
            "temperature_2m_min": min_temps,
            "precipitation_sum": rain,
        },
    }


def forecast_handler(request: httpx.Request) -> httpx.Response:
    """Answer like Open-Meteo: one day per date in start_date..end_date."""
    start = date.fromisoformat(request.url.params["start_date"])
    end = date.fromisoformat(request.url.params["end_date"])
    return httpx.Response(200, json=forecast_body(start, end))


class RecordingHandler:
    """A handler that answers with a list of prepared responses, in order.

    `requests` keeps every request, so tests can count calls and check them.
    An item may also be an exception, which is raised instead of answering.
    """

    def __init__(self, answers: list[httpx.Response | Exception | Callable[..., Any]]) -> None:
        self.answers = list(answers)
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        if callable(answer):
            return answer(request)
        return answer
