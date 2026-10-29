"""HTTP endpoints for the trips module, the shared entry point for trip data."""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlmodel import Session

from app.core.auth import get_current_user
from app.core.db import get_session
from app.trips import service
from app.trips.schemas import PingResponse, TripCreate, TripRead, TripUpdate
from app.users.schemas import UserRead

router = APIRouter(prefix="/api/trips", tags=["trips"])

TRIP_NOT_FOUND = "Trip not found"


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the trips router is available."""
    return service.get_ping()


@router.post("", response_model=TripRead, status_code=status.HTTP_201_CREATED)
def create_trip(
    data: TripCreate,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> TripRead:
    """Create a trip owned by the current user."""
    return service.create_trip(session, current_user.id, data)


@router.get("", response_model=list[TripRead])
def list_trips(
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> list[TripRead]:
    """List the current user's trips."""
    return service.list_trips(session, current_user.id)


@router.get("/{trip_id}", response_model=TripRead)
def get_trip(
    trip_id: int,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> TripRead:
    """Return one trip; 404 if it does not exist or belongs to someone else."""
    trip = service.get_trip_for_user(session, trip_id, current_user.id)
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    return trip


@router.patch("/{trip_id}", response_model=TripRead)
def update_trip(
    trip_id: int,
    data: TripUpdate,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> TripRead:
    """Change some fields of the current user's trip."""
    try:
        trip = service.update_trip(session, trip_id, current_user.id, data)
    except service.InvalidTripDatesError as error:
        # Same shape as FastAPI's own 422 validation errors.
        raise HTTPException(
            status_code=422,
            detail=[
                {
                    "type": "value_error",
                    "loc": ["body", "end_date"],
                    "msg": str(error),
                }
            ],
        )
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    return trip


@router.delete("/{trip_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_trip(
    trip_id: int,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> Response:
    """Delete the current user's trip."""
    if not service.delete_trip(session, trip_id, current_user.id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
