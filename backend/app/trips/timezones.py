"""The initial supported Malaysian destination and timezone catalog.

The six destinations are drawn from Tourism Malaysia's official domestic
travel overview. Sabah and Sarawak destinations use the v1 contract's
Asia/Kuching identifier; the remaining destinations use Asia/Kuala_Lumpur.
"""

from typing import Literal

DestinationTimezone = Literal["Asia/Kuala_Lumpur", "Asia/Kuching"]

DESTINATION_TIMEZONES: dict[str, DestinationTimezone] = {
    "kuala lumpur": "Asia/Kuala_Lumpur",
    "langkawi": "Asia/Kuala_Lumpur",
    "penang": "Asia/Kuala_Lumpur",
    "kuching": "Asia/Kuching",
    "kota kinabalu": "Asia/Kuching",
    "johor": "Asia/Kuala_Lumpur",
}


def resolve_destination_timezone(destination: str) -> DestinationTimezone | None:
    """Return the catalog timezone, ignoring case and surrounding spaces."""
    return DESTINATION_TIMEZONES.get(destination.strip().casefold())
