"""HTTP endpoints for the itinerary module."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session

from app.core.auth import get_current_user
from app.core.db import get_session
from app.itinerary import service
from app.itinerary.schemas import GenerateRequest, Itinerary, ItemUpdate, PingResponse
from app.trips.schemas import TripRead
from app.trips.service import get_trip_for_user
from app.users.schemas import UserRead

router = APIRouter(prefix="/api/itinerary", tags=["itinerary"])

TRIP_NOT_FOUND = "Trip not found"
ITEM_NOT_FOUND = "Itinerary item not found"


def get_trip_or_404(session: Session, trip_id: int, user: UserRead) -> TripRead:
    """Return the user's trip, or stop the request with 404."""
    trip = get_trip_for_user(session, trip_id, user.id)
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    return trip


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the itinerary router is available."""
    return service.get_ping()


@router.post("/generate", response_model=Itinerary)
def generate(
    data: GenerateRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> Itinerary:
    """Create a day-by-day itinerary from the chosen attractions."""
    trip = get_trip_or_404(session, data.trip_id, current_user)
    return service.generate_itinerary(session, trip, data.attractions)


@router.get("/{trip_id}", response_model=Itinerary)
def get_itinerary(
    trip_id: int,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> Itinerary:
    """Return the trip's current itinerary."""
    trip = get_trip_or_404(session, trip_id, current_user)
    return service.get_itinerary(session, trip)


@router.patch("/{trip_id}/items/{item_id}", response_model=Itinerary)
def update_item(
    trip_id: int,
    item_id: int,
    data: ItemUpdate,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> Itinerary:
    """Move, re-time, or lock one item; conflicts are checked again."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        itinerary = service.update_item(session, trip, item_id, data)
    except service.DayOutsideTripError as error:
        # Same shape as FastAPI's own 422 validation errors.
        raise HTTPException(
            status_code=422,
            detail=[{"type": "value_error", "loc": ["body", "day"], "msg": str(error)}],
        )
    if itinerary is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=ITEM_NOT_FOUND)
    return itinerary
