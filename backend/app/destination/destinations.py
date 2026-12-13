"""Destination locations supported by the destination analysis module."""

SUPPORTED_DESTINATIONS = frozenset({
    "johor",
    "kota kinabalu",
    "kuala lumpur",
    "kuching",
    "langkawi",
    "penang",
})


class UnsupportedDestinationError(ValueError):
    """Raised when a destination analysis request names an unsupported place."""


def validate_destination(destination: str) -> None:
    """Reject places outside this module's supported destination catalog."""
    if destination.strip().casefold() not in SUPPORTED_DESTINATIONS:
        raise UnsupportedDestinationError(
            "Destination analysis currently supports Kuala Lumpur, Langkawi, "
            "Penang, Kuching, Kota Kinabalu, and Johor."
        )
