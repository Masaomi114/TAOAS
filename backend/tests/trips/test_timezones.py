"""Tests for the trips module's timezone mapping for trip snapshots."""

import pytest

from app.trips.timezones import resolve_destination_timezone


@pytest.mark.parametrize(
    ("destination", "expected_timezone"),
    [
        ("Kuala Lumpur", "Asia/Kuala_Lumpur"),
        ("Langkawi", "Asia/Kuala_Lumpur"),
        ("Penang", "Asia/Kuala_Lumpur"),
        ("Kuching", "Asia/Kuching"),
        ("Kota Kinabalu", "Asia/Kuching"),
        ("Johor", "Asia/Kuala_Lumpur"),
    ],
)
def test_resolves_supported_destinations(
    destination: str, expected_timezone: str
) -> None:
    """Each first-release destination resolves to its contract timezone."""
    assert resolve_destination_timezone(destination) == expected_timezone


def test_resolution_ignores_case_and_surrounding_spaces() -> None:
    """Catalog lookups tolerate user capitalization and outer whitespace."""
    assert resolve_destination_timezone("  kUaLa LuMpUr ") == "Asia/Kuala_Lumpur"


def test_resolution_uses_the_part_before_the_first_comma() -> None:
    """ "Melaka, Malaysia" and extra inner spaces still find the destination."""
    assert resolve_destination_timezone("Melaka,  Malaysia") == "Asia/Kuala_Lumpur"
    assert resolve_destination_timezone("Kota   Kinabalu, Sabah") == "Asia/Kuching"


@pytest.mark.parametrize(
    ("destination", "expected_timezone"),
    [
        ("Melaka", "Asia/Kuala_Lumpur"),
        ("Ipoh", "Asia/Kuala_Lumpur"),
        ("Cameron Highlands", "Asia/Kuala_Lumpur"),
        ("Putrajaya", "Asia/Kuala_Lumpur"),
        ("Miri", "Asia/Kuching"),
        ("Labuan", "Asia/Kuching"),
    ],
)
def test_resolves_itinerary_catalog_destinations(
    destination: str, expected_timezone: str
) -> None:
    """Destinations beyond the first six, as the itinerary catalog knows them."""
    assert resolve_destination_timezone(destination) == expected_timezone


def test_unsupported_destination_has_no_timezone() -> None:
    """Unknown destinations remain unsupported instead of getting a guessed zone."""
    assert resolve_destination_timezone("Tokyo") is None
    assert resolve_destination_timezone("") is None
