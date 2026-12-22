"""The trips timezone table must know every destination the itinerary catalog knows.

M3 builds itineraries for every name in catalog_data.DESTINATION_AREAS, and the
trips module's get_trip_snapshot_for_user() refuses destinations it has no
timezone for. If the two lists drift apart, a trip M3 can plan would be refused.
"""

import pytest

from app.itinerary import catalog, catalog_data
from app.trips.timezones import DESTINATION_TIMEZONES, resolve_destination_timezone


@pytest.mark.parametrize("name", sorted(catalog_data.DESTINATION_AREAS))
def test_every_itinerary_destination_has_the_same_trip_timezone(name: str) -> None:
    """Each catalog destination resolves in trips, to the timezone M3 uses."""
    assert resolve_destination_timezone(name) == catalog.resolve_timezone(name)


def test_trips_knows_no_destination_the_itinerary_catalog_lacks() -> None:
    """A trips-only name would get a snapshot that M3 then cannot plan."""
    assert set(DESTINATION_TIMEZONES) == set(catalog_data.DESTINATION_AREAS)


def test_both_modules_read_destination_names_the_same_way() -> None:
    """Commas, case and spaces are handled alike, so a name never resolves in only one."""
    for typed in ["Penang, Malaysia", "  KOTA   kinabalu ", "Melaka,Malaysia"]:
        assert resolve_destination_timezone(typed) == catalog.resolve_timezone(typed)
