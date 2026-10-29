"""Business logic for the budget module.

The router looks up the trip with app.trips.service.get_trip_for_user and
passes it in. Functions also receive the database session so the real
implementation can store estimates; the stubs never use it.

Functions marked "# STUB: replace with real implementation" use example
prices. The arithmetic in build_estimate() is real and must stay correct.

Public function for other modules (documented in contracts/budget.md):
get_latest_estimate().
"""

from datetime import datetime, timezone

from sqlmodel import Session

from app.budget.schemas import (
    AccommodationCost,
    BudgetEstimate,
    EstimateRequest,
    PingResponse,
    TransportCost,
)
from app.trips.schemas import TripRead

USER_INPUT_SOURCE = "user_input"
DEFAULT_TRANSPORT_MODE = "bus"

# Example prices in the trip currency (stub only).
EXAMPLE_FARE_PER_PERSON_ONE_WAY: dict[str, float] = {
    "car": 50.0,
    "bus": 60.0,
    "train": 80.0,
    "flight": 250.0,
    "ferry": 70.0,
}
EXAMPLE_PRICE_PER_NIGHT = 150.0


def utc_now() -> datetime:
    """Return the current UTC time."""
    return datetime.now(timezone.utc)


def get_ping() -> PingResponse:
    """Return this module's availability response."""
    return PingResponse()


def count_nights(trip: TripRead) -> int:
    """Return end_date - start_date in days (0 for a same-day trip)."""
    return (trip.end_date - trip.start_date).days


def _estimate_transport(trip: TripRead, transport_mode: str) -> TransportCost:
    """Estimate a return trip for every traveller.

    # STUB: replace with real implementation
    """
    fare = EXAMPLE_FARE_PER_PERSON_ONE_WAY[transport_mode]
    amount = round(fare * trip.travellers * 2, 2)
    return TransportCost(
        amount=amount,
        is_estimate=True,
        source="Example fares (stub)",
        details=f"Return {transport_mode} fare: {fare:.2f} x "
        f"{trip.travellers} traveller(s) x 2 ways",
    )


def _estimate_accommodation(trip: TripRead) -> AccommodationCost:
    """Estimate accommodation at the destination.

    # STUB: replace with real implementation
    The stub has no hotel data, so the location is unavailable.
    """
    nights = count_nights(trip)
    return AccommodationCost(
        amount=round(EXAMPLE_PRICE_PER_NIGHT * nights, 2),
        nights=nights,
        is_estimate=True,
        source="Example hotel prices (stub)",
        location=None,
        location_status="unavailable",
    )


def build_estimate(
    trip: TripRead, transport: TransportCost, accommodation: AccommodationCost
) -> BudgetEstimate:
    """Add up the costs and compare them with the trip budget."""
    total = round(transport.amount + accommodation.amount, 2)
    return BudgetEstimate(
        trip_id=trip.id,
        currency=trip.currency,
        transport=transport,
        accommodation=accommodation,
        total=total,
        budget=trip.budget,
        difference=round(trip.budget - total, 2),
        over_budget=total > trip.budget,
        estimated_at=utc_now(),
    )


def estimate(session: Session, trip: TripRead, data: EstimateRequest) -> BudgetEstimate:
    """Estimate the trip cost; prices the user entered replace estimates."""
    transport_mode = data.transport_mode or DEFAULT_TRANSPORT_MODE

    if data.transport_price is not None:
        transport = TransportCost(
            amount=data.transport_price,
            is_estimate=False,
            source=USER_INPUT_SOURCE,
            details=f"{transport_mode} price entered by the user",
        )
    else:
        transport = _estimate_transport(trip, transport_mode)

    if data.accommodation_price_per_night is not None:
        nights = count_nights(trip)
        accommodation = AccommodationCost(
            amount=round(data.accommodation_price_per_night * nights, 2),
            nights=nights,
            is_estimate=False,
            source=USER_INPUT_SOURCE,
            location=None,
            location_status="unavailable",
        )
    else:
        accommodation = _estimate_accommodation(trip)

    return build_estimate(trip, transport, accommodation)


def get_latest_estimate(session: Session, trip: TripRead) -> BudgetEstimate:
    """Return the latest estimate for a trip.

    Other modules may call this function with a trip they already looked up
    through app.trips.service.get_trip_for_user().
    # STUB: replace with real implementation
    The stub does not store estimates, so it recalculates with default prices.
    """
    return estimate(session, trip, EstimateRequest(trip_id=trip.id))
