"""Business logic for the trips module and its public cross-module services."""

from datetime import timezone

from sqlmodel import Session, select

from app.trips.timezones import resolve_destination_timezone
from app.trips.models import Trip, utc_now
from app.trips.schemas import (
    END_BEFORE_START_MESSAGE,
    PingResponse,
    TripCreate,
    TripRead,
    TripInputSnapshot,
    TripUpdate,
)


class InvalidTripDatesError(ValueError):
    """Raised when an update would make end_date earlier than start_date."""


class UnsupportedDestinationError(ValueError):
    """Raised when a trip destination is not in the supported catalog."""


def get_ping() -> PingResponse:
    """Return this module's availability response."""
    return PingResponse()


def _get_owned_trip(session: Session, trip_id: int, user_id: int) -> Trip | None:
    """Return the trip row only if it exists and belongs to user_id."""
    trip = session.get(Trip, trip_id)
    if trip is None or trip.user_id != user_id:
        return None
    return trip


def get_trip_for_user(session: Session, trip_id: int, user_id: int) -> TripRead | None:
    """Look up one trip owned by user_id.

    Returns None when the trip does not exist or belongs to another user.
    Other modules may call this function.
    """
    trip = _get_owned_trip(session, trip_id, user_id)
    if trip is None:
        return None
    return TripRead.model_validate(trip)


def is_supported_destination(destination: str) -> bool:
    """True when TAOAS knows this Malaysian destination (and so its timezone).

    Feature modules use this to check a destination before their own analysis,
    so every module accepts the same names. Case, extra spaces and anything
    after the first comma are ignored ("Melaka, Malaysia" is supported).
    """
    return resolve_destination_timezone(destination) is not None


def get_trip_snapshot_for_user(
    session: Session, trip_id: int, user_id: int
) -> TripInputSnapshot | None:
    """Return the authorized public trip inputs with the catalog timezone.

    Returns None only when the trip is missing or belongs to another user.
    An existing trip with an unsupported destination raises
    UnsupportedDestinationError instead of being misreported as unauthorized.
    """
    trip = _get_owned_trip(session, trip_id, user_id)
    if trip is None:
        return None

    destination_timezone = resolve_destination_timezone(trip.destination)
    if destination_timezone is None:
        raise UnsupportedDestinationError(
            f"{trip.destination} is not a supported Malaysian destination"
        )

    updated_at = trip.updated_at
    if updated_at.tzinfo is None:
        updated_at = updated_at.replace(tzinfo=timezone.utc)
    else:
        updated_at = updated_at.astimezone(timezone.utc)

    return TripInputSnapshot(
        id=trip.id,
        origin=trip.origin,
        destination=trip.destination,
        start_date=trip.start_date,
        end_date=trip.end_date,
        travellers=trip.travellers,
        budget=trip.budget,
        currency=trip.currency,
        interests=trip.interests,
        request_text=trip.request_text,
        timezone=destination_timezone,
        updated_at=updated_at,
    )


def create_trip(session: Session, user_id: int, data: TripCreate) -> TripRead:
    """Save a new trip owned by user_id."""
    trip = Trip(user_id=user_id, **data.model_dump())
    session.add(trip)
    session.commit()
    session.refresh(trip)
    return TripRead.model_validate(trip)


def list_trips(session: Session, user_id: int) -> list[TripRead]:
    """Return every trip owned by user_id, oldest first."""
    statement = select(Trip).where(Trip.user_id == user_id).order_by(Trip.id)
    trips = session.exec(statement).all()
    return [TripRead.model_validate(trip) for trip in trips]


def update_trip(
    session: Session, trip_id: int, user_id: int, data: TripUpdate
) -> TripRead | None:
    """Change only the fields sent in data.

    Returns None when the trip is not found or not owned by user_id.
    Raises InvalidTripDatesError when the resulting end_date is before start_date.
    """
    trip = _get_owned_trip(session, trip_id, user_id)
    if trip is None:
        return None

    changes = data.model_dump(exclude_unset=True)
    new_start_date = changes.get("start_date", trip.start_date)
    new_end_date = changes.get("end_date", trip.end_date)
    if new_end_date < new_start_date:
        raise InvalidTripDatesError(END_BEFORE_START_MESSAGE)

    effective_changes = {
        field_name: value
        for field_name, value in changes.items()
        if getattr(trip, field_name) != value
    }
    if not effective_changes:
        return TripRead.model_validate(trip)

    for field_name, value in effective_changes.items():
        setattr(trip, field_name, value)
    trip.updated_at = utc_now()
    session.add(trip)
    session.commit()
    session.refresh(trip)
    return TripRead.model_validate(trip)


def delete_trip(session: Session, trip_id: int, user_id: int) -> bool:
    """Delete a trip owned by user_id; return False if it was not found."""
    trip = _get_owned_trip(session, trip_id, user_id)
    if trip is None:
        return False
    session.delete(trip)
    session.commit()
    return True
