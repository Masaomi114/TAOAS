"""Destination locations supported by the destination analysis module.

The list of supported places is owned by the trips module, so every TAOAS module
accepts the same destinations: all Malaysian states, federal territories, cities,
islands and highlands that the itinerary attraction catalog covers.
"""

from app.trips.service import is_supported_destination


class UnsupportedDestinationError(ValueError):
    """Raised when a destination analysis request names an unsupported place."""


def validate_destination(destination: str) -> None:
    """Reject places outside the shared TAOAS destination catalog."""
    if not is_supported_destination(destination):
        raise UnsupportedDestinationError(
            "Destination analysis currently supports Malaysian destinations in the "
            "TAOAS catalog: states, federal territories, cities, islands and highlands "
            "such as Kuala Lumpur, Penang, Melaka, Ipoh, Langkawi, Cameron Highlands, "
            "Kuching and Kota Kinabalu."
        )
