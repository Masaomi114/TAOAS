"""Turn a place name (e.g. a trip's destination) into coordinates.

Trips only store destination names, so modules call geocode() first and then
use the coordinates for weather or routes.
"""

from abc import ABC, abstractmethod
from collections.abc import Callable
from datetime import datetime, timezone

import httpx
from pydantic import BaseModel

from app.integrations.base import ExternalServiceError, get_json
from app.integrations.cache import TTLCache


class GeocodingResult(BaseModel):
    """The best match for a place name."""

    name: str
    country: str | None
    lat: float
    lng: float
    source: str
    retrieved_at: datetime


def utc_now() -> datetime:
    """Return the current UTC time."""
    return datetime.now(timezone.utc)


class GeocodingProvider(ABC):
    """What every geocoding provider must offer."""

    @abstractmethod
    def geocode(self, place_name: str) -> GeocodingResult | None:
        """Return the best match, or None when the place is not found.

        Raises ExternalServiceError when the outside service fails.
        """


class OpenMeteoGeocodingProvider(GeocodingProvider):
    """Place search from Open-Meteo (free, no API key).

    API documentation: https://open-meteo.com/en/docs/geocoding-api
    """

    SOURCE = "Open-Meteo"
    PROVIDER_ID = "open-meteo"
    URL = "https://geocoding-api.open-meteo.com/v1/search"

    def __init__(
        self,
        http_client: httpx.Client | None = None,
        cache: TTLCache | None = None,
        now: Callable[[], datetime] = utc_now,
    ) -> None:
        """`http_client`, `cache` and `now` can be replaced in tests."""
        self.http_client = http_client
        self.cache = cache
        self.now = now

    def geocode(self, place_name: str) -> GeocodingResult | None:
        """Return the first (most relevant) match from Open-Meteo, or None."""
        name = place_name.strip()
        if not name:
            return None
        cache_params = {"name": name.lower()}
        if self.cache is not None:
            cached = self.cache.get("geocoding", self.PROVIDER_ID, cache_params)
            if cached is not None:
                return cached

        data = get_json(
            self.SOURCE,
            self.URL,
            {"name": name, "count": 1, "language": "en", "format": "json"},
            client=self.http_client,
        )
        result = self._parse(data)
        # Only found places are cached, so a typo can be retried at once.
        if result is not None and self.cache is not None:
            self.cache.set("geocoding", self.PROVIDER_ID, cache_params, result)
        return result

    def _parse(self, data: object) -> GeocodingResult | None:
        """Read the first item of "results". No "results" key means not found."""
        if not isinstance(data, dict):
            raise ExternalServiceError(self.SOURCE, "sent data in an unexpected format")
        results = data.get("results") or []
        if not results:
            return None
        try:
            first = results[0]
            return GeocodingResult(
                name=first["name"],
                country=first.get("country"),
                lat=float(first["latitude"]),
                lng=float(first["longitude"]),
                source=self.SOURCE,
                retrieved_at=self.now(),
            )
        except (KeyError, TypeError, ValueError, IndexError):
            raise ExternalServiceError(self.SOURCE, "sent data in an unexpected format")


# A few well-known places for mock data: lower-case name -> (name, country, lat, lng).
MOCK_PLACES: dict[str, tuple[str, str, float, float]] = {
    "penang": ("Penang", "Malaysia", 5.4141, 100.3288),
    "george town": ("George Town", "Malaysia", 5.4141, 100.3288),
    "kuala lumpur": ("Kuala Lumpur", "Malaysia", 3.1412, 101.6865),
    "langkawi": ("Langkawi", "Malaysia", 6.3500, 99.8000),
    "ipoh": ("Ipoh", "Malaysia", 4.5975, 101.0901),
    "melaka": ("Melaka", "Malaysia", 2.1960, 102.2405),
    "malacca": ("Melaka", "Malaysia", 2.1960, 102.2405),
    "cameron highlands": ("Cameron Highlands", "Malaysia", 4.4718, 101.3767),
    "singapore": ("Singapore", "Singapore", 1.2897, 103.8501),
}


class MockGeocodingProvider(GeocodingProvider):
    """Coordinates for a fixed list of places (MOCK_PLACES). No internet needed."""

    SOURCE = "Mock data"

    def __init__(self, now: Callable[[], datetime] = utc_now) -> None:
        self.now = now

    def geocode(self, place_name: str) -> GeocodingResult | None:
        """Return the place from MOCK_PLACES, or None if it is not in the list."""
        place = MOCK_PLACES.get(place_name.strip().lower())
        if place is None:
            return None
        name, country, lat, lng = place
        return GeocodingResult(
            name=name,
            country=country,
            lat=lat,
            lng=lng,
            source=self.SOURCE,
            retrieved_at=self.now(),
        )
