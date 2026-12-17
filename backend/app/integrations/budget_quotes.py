"""Provider interfaces for intercity fares and locally bookable stays.

Concrete vendors are intentionally not selected yet. The budget module asks
the integration registry for these interfaces and treats an absent provider
as unavailable; it never calls a vendor directly.
"""

from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal, Protocol

RecommendationTransportMode = Literal["flight", "train"]
AccommodationKind = Literal["hotel", "homestay"]
AccommodationPriceBasis = Literal["per_night", "per_room_night", "per_stay"]


@dataclass(frozen=True)
class TransportationQuote:
    """One whole-party round-trip quote returned by a fare provider."""

    option_id: str
    method: RecommendationTransportMode
    departure_date: date
    return_date: date
    departure_location: str
    arrival_location: str
    departure_time: datetime | None
    arrival_time: datetime | None
    service_number: str | None
    total_price: float | None
    currency: str | None
    source: str
    retrieved_at: datetime
    booking_url: str | None
    return_departure_time: datetime | None = None
    return_arrival_time: datetime | None = None


class TransportationQuoteProvider(Protocol):
    """Search whole-party return quotes between two trip endpoints."""
    source: str

    def search(
        self,
        origin: str,
        destination: str,
        departure_date: date,
        return_date: date,
        methods: list[RecommendationTransportMode],
        travellers: int,
        currency: str,
    ) -> list[TransportationQuote]:
        """Return quotes with explicit currency, source and retrieval time."""


@dataclass(frozen=True)
class AccommodationQuote:
    """One destination listing with the provider's explicit price basis."""

    option_id: str
    name: str
    kind: AccommodationKind
    location: str | None
    price: float | None
    price_currency: str | None
    price_basis: AccommodationPriceBasis | None
    rating: float | None
    source: str
    retrieved_at: datetime
    booking_url: str | None


class AccommodationQuoteProvider(Protocol):
    """Search locally bookable stays without assigning stay dates."""
    source: str

    def search(
        self,
        destination: str,
        adults: int,
        minors: int,
        currency: str,
    ) -> list[AccommodationQuote]:
        """Return listings with price basis and source metadata where available."""
