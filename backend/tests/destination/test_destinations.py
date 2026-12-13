"""Destination catalog rules owned by the destination analysis module."""

import pytest

from app.destination.destinations import UnsupportedDestinationError, validate_destination


@pytest.mark.parametrize(
    "destination",
    ["Kuala Lumpur", "Langkawi", "Penang", "Kuching", "Kota Kinabalu", "Johor"],
)
def test_supported_destination_names_are_case_insensitive(destination: str) -> None:
    """The destination module accepts its supported city and region names."""
    validate_destination(destination.swapcase())


def test_unsupported_destination_is_rejected_by_destination_logic() -> None:
    """Destination analysis owns the supported-place restriction."""
    with pytest.raises(UnsupportedDestinationError, match="currently supports"):
        validate_destination("Ipoh")
