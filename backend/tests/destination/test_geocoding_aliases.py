"""Tests for destination-name normalization before weather lookups."""

from datetime import datetime, timezone

from app.destination.service import _geocode_trip_destination
from app.integrations.geocoding import GeocodingResult


class RecordingGeocoder:
    """Return a known Langkawi result and record attempted names."""

    def __init__(self) -> None:
        self.queries: list[str] = []

    def geocode(self, place_name: str) -> GeocodingResult | None:
        self.queries.append(place_name)
        if place_name == "Langkawi":
            return GeocodingResult(
                name="Langkawi",
                country="Malaysia",
                lat=6.35,
                lng=99.8,
                source="Open-Meteo",
                retrieved_at=datetime.now(timezone.utc),
            )
        return None


def test_geocode_trip_destination_resolves_chinese_langkawi_name() -> None:
    """Chinese destination names should be retried with known English aliases."""
    geocoder = RecordingGeocoder()

    result = _geocode_trip_destination(geocoder, "马来西亚兰卡威")

    assert result is not None
    assert result.name == "Langkawi"
    assert geocoder.queries == ["马来西亚兰卡威", "Langkawi"]
