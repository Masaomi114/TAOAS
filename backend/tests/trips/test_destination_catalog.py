"""Tests for the trips module's initial Malaysian destination catalog."""

import pytest

from app.trips.destinations import resolve_destination_timezone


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


def test_unsupported_destination_has_no_timezone() -> None:
    """Unknown destinations remain unsupported instead of getting a guessed zone."""
    assert resolve_destination_timezone("Ipoh") is None
