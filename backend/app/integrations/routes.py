"""Travel distance and time between two points.

Providers: a mock (no internet) and openrouteservice. The openrouteservice
API key comes only from the registry (saved on the Data Sources page or
ROUTES_API_KEY in .env), never from code.
"""

import math
from abc import ABC, abstractmethod
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Literal

import httpx
from pydantic import BaseModel

from app.integrations.base import ExternalServiceError, get_json
from app.integrations.cache import TTLCache

RouteStatus = Literal["available", "unavailable"]


class RouteResult(BaseModel):
    """Distance and duration; both are None when route_status is "unavailable"."""

    distance_km: float | None
    duration_min: float | None
    route_status: RouteStatus
    source: str
    retrieved_at: datetime


def utc_now() -> datetime:
    """Return the current UTC time."""
    return datetime.now(timezone.utc)


class RouteProvider(ABC):
    """What every route provider must offer."""

    @abstractmethod
    def get_route(
        self,
        origin_lat: float,
        origin_lng: float,
        dest_lat: float,
        dest_lng: float,
        mode: str,
    ) -> RouteResult:
        """Return the route; route_status is "unavailable" if there is none.

        `mode` is "driving", "walking", "cycling" or "transit".

        Raises ExternalServiceError when the outside service fails.
        """


EARTH_RADIUS_KM = 6371.0
# Roads are not straight lines; real routes are roughly 30% longer.
ROAD_FACTOR = 1.3
# Average speeds used by the mock, in km/h.
MOCK_SPEEDS_KMH: dict[str, float] = {
    "driving": 40.0,
    "walking": 4.5,
    "cycling": 14.0,
    "transit": 25.0,
}


def straight_line_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Distance between two points on Earth (the haversine formula)."""
    lat1_rad, lat2_rad = math.radians(lat1), math.radians(lat2)
    delta_lat = math.radians(lat2 - lat1)
    delta_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(delta_lat / 2) ** 2
        + math.cos(lat1_rad) * math.cos(lat2_rad) * math.sin(delta_lng / 2) ** 2
    )
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(a))


class OpenRouteServiceProvider(RouteProvider):
    """Road routes from openrouteservice (free plan, needs an API key).

    Sign-up and API key: https://account.heigit.org
    The free plan allows a limited number of requests per minute and per day,
    so answers are cached. Public transport is not supported: "transit"
    returns "unavailable" without sending a request.
    """

    SOURCE = "openrouteservice"
    PROVIDER_ID = "openrouteservice"
    # api.openrouteservice.org was shut down in November 2026 (HTTP 410);
    # HeiGIT serves the same API, with the same keys, under api.heigit.org.
    URL = "https://api.heigit.org/openrouteservice/v2/directions/{profile}"
    # Our travel modes -> openrouteservice profiles.
    PROFILES: dict[str, str] = {
        "driving": "driving-car",
        "walking": "foot-walking",
        "cycling": "cycling-regular",
    }

    def __init__(
        self,
        api_key: str,
        http_client: httpx.Client | None = None,
        cache: TTLCache | None = None,
        now: Callable[[], datetime] = utc_now,
    ) -> None:
        """`http_client`, `cache` and `now` can be replaced in tests."""
        self.api_key = api_key
        self.http_client = http_client
        self.cache = cache
        self.now = now

    def get_route(
        self,
        origin_lat: float,
        origin_lng: float,
        dest_lat: float,
        dest_lng: float,
        mode: str,
    ) -> RouteResult:
        """Return the road route, or "unavailable" for an unsupported mode."""
        profile = self.PROFILES.get(mode)
        if profile is None:
            return RouteResult(
                distance_km=None,
                duration_min=None,
                route_status="unavailable",
                source=self.SOURCE,
                retrieved_at=self.now(),
            )
        # openrouteservice expects "longitude,latitude".
        start = f"{origin_lng:.6f},{origin_lat:.6f}"
        end = f"{dest_lng:.6f},{dest_lat:.6f}"
        # The key is never part of the cache key.
        cache_params = {"profile": profile, "start": start, "end": end}
        if self.cache is not None:
            cached = self.cache.get("routes", self.PROVIDER_ID, cache_params)
            if cached is not None:
                return cached

        data = get_json(
            self.SOURCE,
            self.URL.format(profile=profile),
            {"api_key": self.api_key, "start": start, "end": end},
            client=self.http_client,
        )
        result = self._parse(data)
        if self.cache is not None:
            self.cache.set("routes", self.PROVIDER_ID, cache_params, result)
        return result

    def _parse(self, data: object) -> RouteResult:
        """Read features[0].properties.summary: distance in metres, duration in seconds."""
        if not isinstance(data, dict):
            raise ExternalServiceError(self.SOURCE, "sent data in an unexpected format")
        features = data.get("features")
        if features == []:
            return RouteResult(
                distance_km=None,
                duration_min=None,
                route_status="unavailable",
                source=self.SOURCE,
                retrieved_at=self.now(),
            )
        try:
            summary = features[0]["properties"]["summary"]
            # A route between identical points has no distance or duration keys.
            distance_m = float(summary.get("distance", 0.0))
            duration_s = float(summary.get("duration", 0.0))
        except (KeyError, TypeError, ValueError, IndexError, AttributeError):
            raise ExternalServiceError(self.SOURCE, "sent data in an unexpected format")
        if not (math.isfinite(distance_m) and math.isfinite(duration_s)):
            raise ExternalServiceError(self.SOURCE, "sent data in an unexpected format")
        return RouteResult(
            distance_km=round(distance_m / 1000, 1),
            duration_min=round(duration_s / 60, 1),
            route_status="available",
            source=self.SOURCE,
            retrieved_at=self.now(),
        )


class MockRouteProvider(RouteProvider):
    """Estimates routes from the straight-line distance. No internet needed."""

    SOURCE = "Mock data"

    def __init__(self, now: Callable[[], datetime] = utc_now) -> None:
        self.now = now

    def get_route(
        self,
        origin_lat: float,
        origin_lng: float,
        dest_lat: float,
        dest_lng: float,
        mode: str,
    ) -> RouteResult:
        """Return a rough route; an unknown mode gives an "unavailable" result."""
        speed = MOCK_SPEEDS_KMH.get(mode)
        if speed is None:
            return RouteResult(
                distance_km=None,
                duration_min=None,
                route_status="unavailable",
                source=self.SOURCE,
                retrieved_at=self.now(),
            )
        distance = straight_line_km(origin_lat, origin_lng, dest_lat, dest_lng) * ROAD_FACTOR
        return RouteResult(
            distance_km=round(distance, 1),
            duration_min=float(round(distance / speed * 60)),
            route_status="available",
            source=self.SOURCE,
            retrieved_at=self.now(),
        )
