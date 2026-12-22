"""HTTP endpoints for the destination module."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session

from app.core.auth import get_current_user
from app.core.db import get_session
from app.destination import service
from app.destination.comparison import compare_destinations
from app.destination.schemas import (
    AlternativesRequest,
    AlternativesResponse,
    AnalyzeRequest,
    AnalyzeResponse,
    DestinationConsultRequest,
    DestinationComparison,
    DestinationConsultResponse,
    DestinationTranslationRequest,
    DestinationTranslationResponse,
    DestinationAlternativePlanRequest,
    DestinationAlternativePlanResponse,
    DestinationScoreRecalculationRequest,
    DestinationScoreRecalculationResponse,
    DestinationSummary,
    FactorCatalog,
    PingResponse,
    SuggestWeightsRequest,
    SuggestWeightsResponse,
)
from app.destination.destinations import UnsupportedDestinationError, validate_destination
from app.integrations.base import ExternalServiceError
from app.trips.schemas import TripRead
from app.trips.service import get_trip_for_user
from app.users.schemas import UserRead

router = APIRouter(prefix="/api/destination", tags=["destination"])

TRIP_NOT_FOUND = "Trip not found"


@router.post("/translate", response_model=DestinationTranslationResponse)
def translate_display(
    data: DestinationTranslationRequest,
    current_user: UserRead = Depends(get_current_user),
) -> DestinationTranslationResponse:
    """Translate displayed user-authored text without changing analysis input."""
    try:
        return service.translate_destination_display(data)
    except ExternalServiceError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=error.message,
        )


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


@router.get("/factors", response_model=FactorCatalog)
def get_factors(
    current_user: UserRead = Depends(get_current_user),
) -> FactorCatalog:
    """Return the destination scoring factor catalog."""
    return service.get_factor_catalog()


@router.post("/suggest-weights", response_model=SuggestWeightsResponse)
def suggest_weights(
    data: SuggestWeightsRequest,
    current_user: UserRead = Depends(get_current_user),
) -> SuggestWeightsResponse:
    """Suggest scoring factors and weights from the user's request text."""
    try:
        return service.suggest_weights(data.request_text)
    except ExternalServiceError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=error.message,
        )


@router.post("/consult", response_model=DestinationConsultResponse)
def consult(
    data: DestinationConsultRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> DestinationConsultResponse:
    """Answer an independent consultation without creating or saving a trip."""
    try:
        return service.consult_destination(session, data)
    except UnsupportedDestinationError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(error),
        )
    except ExternalServiceError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=error.message,
        )


@router.post("/consult/recalculate", response_model=DestinationScoreRecalculationResponse)
def recalculate_consultation(
    data: DestinationScoreRecalculationRequest,
    current_user: UserRead = Depends(get_current_user),
) -> DestinationScoreRecalculationResponse:
    """Recalculate a consultation after the user removes low-scoring goals."""
    try:
        return service.recalculate_consultation_score(data)
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(error),
        )


@router.post("/consult/compare", response_model=DestinationComparison)
def compare(
    data: DestinationAlternativePlanRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> DestinationComparison:
    """Compare destinations only when requested, without writing to the trip."""
    try:
        return compare_destinations(session, data)
    except ExternalServiceError as error:
        raise HTTPException(status_code=503, detail=error.message)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))


@router.post("/consult/alternatives", response_model=DestinationAlternativePlanResponse)
def consult_alternatives(
    data: DestinationAlternativePlanRequest,
    current_user: UserRead = Depends(get_current_user),
) -> DestinationAlternativePlanResponse:
    """Suggest stateless, score-improving trip changes without editing goals."""
    try:
        return service.suggest_consultation_alternatives(data)
    except ExternalServiceError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=error.message,
        )
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(error),
        )


@router.post("/analyze", response_model=AnalyzeResponse)
def analyze(
    data: AnalyzeRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> AnalyzeResponse:
    """Score the trip's destination using the chosen factor weights."""
    trip = get_trip_or_404(session, data.trip_id, current_user)
    try:
        validate_destination(trip.destination)
    except UnsupportedDestinationError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(error),
        )
    return service.analyze(session, trip, data)


@router.post("/alternatives", response_model=AlternativesResponse)
def alternatives(
    data: AlternativesRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> AlternativesResponse:
    """List destinations that score higher than the trip's destination."""
    trip = get_trip_or_404(session, data.trip_id, current_user)
    try:
        validate_destination(trip.destination)
    except UnsupportedDestinationError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(error),
        )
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
