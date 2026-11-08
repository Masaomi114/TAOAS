"""HTTP endpoints for the budget module."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session

from app.budget import service
from app.budget.schemas import BudgetEstimate, EstimateRequest, PingResponse
from app.core.auth import get_current_user
from app.core.db import get_session
from app.trips.schemas import TripRead
from app.trips.service import get_trip_for_user
from app.users.schemas import UserRead

router = APIRouter(prefix="/api/budget", tags=["budget"])

TRIP_NOT_FOUND = "Trip not found"


def get_trip_or_404(session: Session, trip_id: int, user: UserRead) -> TripRead:
    """Return the user's trip, or stop the request with 404."""
    trip = get_trip_for_user(session, trip_id, user.id)
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    return trip


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the budget router is available."""
    return service.get_ping()


@router.post("/estimate", response_model=BudgetEstimate)
def estimate(
    data: EstimateRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> BudgetEstimate:
    """Estimate transport and accommodation costs for a trip."""
    trip = get_trip_or_404(session, data.trip_id, current_user)
    return service.estimate(session, trip, data)


@router.get("/{trip_id}", response_model=BudgetEstimate)
def latest_estimate(
    trip_id: int,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> BudgetEstimate:
    """Return the latest estimate for a trip, for the itinerary module."""
    trip = get_trip_or_404(session, trip_id, current_user)
    return service.get_latest_estimate(session, trip)
