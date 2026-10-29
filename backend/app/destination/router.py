"""HTTP endpoints for the destination module."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session

from app.core.auth import get_current_user
from app.core.db import get_session
from app.destination import service
from app.destination.schemas import (
    AlternativesRequest,
    AlternativesResponse,
    AnalyzeRequest,
    AnalyzeResponse,
    DestinationSummary,
    PingResponse,
    SuggestWeightsRequest,
    SuggestWeightsResponse,
)
from app.trips.schemas import TripRead
from app.trips.service import get_trip_for_user
from app.users.schemas import UserRead

router = APIRouter(prefix="/api/destination", tags=["destination"])

TRIP_NOT_FOUND = "Trip not found"


def get_trip_or_404(session: Session, trip_id: int, user: UserRead) -> TripRead:
    """Return the user's trip, or stop the request with 404."""
    trip = get_trip_for_user(session, trip_id, user.id)
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    return trip


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the destination router is available."""
    return service.get_ping()


@router.post("/suggest-weights", response_model=SuggestWeightsResponse)
def suggest_weights(
    data: SuggestWeightsRequest,
    current_user: UserRead = Depends(get_current_user),
) -> SuggestWeightsResponse:
    """Suggest scoring factors and weights from the user's request text."""
    return service.suggest_weights(data.request_text)


@router.post("/analyze", response_model=AnalyzeResponse)
def analyze(
    data: AnalyzeRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> AnalyzeResponse:
    """Score the trip's destination using the chosen factor weights."""
    trip = get_trip_or_404(session, data.trip_id, current_user)
    return service.analyze(session, trip, data)


@router.post("/alternatives", response_model=AlternativesResponse)
def alternatives(
    data: AlternativesRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> AlternativesResponse:
    """List destinations that score higher than the trip's destination."""
    trip = get_trip_or_404(session, data.trip_id, current_user)
    return service.find_alternatives(session, trip)


@router.get("/{trip_id}/summary", response_model=DestinationSummary)
def summary(
    trip_id: int,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> DestinationSummary:
    """Return destination, interests, and weather for the itinerary module."""
    trip = get_trip_or_404(session, trip_id, current_user)
    return service.get_destination_summary(session, trip)
