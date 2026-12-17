"""HTTP endpoints for the budget module."""

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from fastapi.responses import Response
from pydantic import ValidationError
from sqlmodel import Session

from app.budget import service
from app.budget.schemas import (
    BudgetEstimate, EstimateRequest, PingResponse, EstimateSnapshotRequest,
    BudgetEstimateSnapshot, BudgetEstimatePage,
    BudgetPlanInput, BudgetPlanRead, BudgetExpenseCreate, BudgetExpenseUpdate,
    BudgetExpenseRead, BudgetSummary,
    TransportationRecommendationRequest, TransportationRecommendationsRead,
    AccommodationRecommendationRequest, AccommodationRecommendationsRead,
)
from app.core.auth import get_current_user
from app.core.db import get_session
from app.core.schemas import ContractErrorResponse
from app.trips.schemas import TripRead
from app.trips.service import UnsupportedDestinationError, get_trip_for_user, get_trip_snapshot_for_user
from app.trips.schemas import TripInputSnapshot
from app.users.schemas import UserRead

router = APIRouter(prefix="/api/budget", tags=["budget"])

TRIP_NOT_FOUND = "Trip not found"


def check_expected_currency(expected: str | None, actual: str) -> None:
    """Reject stale forms when the trip currency changed before submission."""
    if expected is not None and expected != actual:
        raise HTTPException(status_code=409, detail="Trip currency changed. Reload the trip before saving.")


@router.post("/v1/recommendations/transport", response_model=TransportationRecommendationsRead)
def transportation_recommendations(
    data: TransportationRecommendationRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> TransportationRecommendationsRead:
    """Return independent flight/train fare recommendations."""
    trip = get_trip_snapshot_or_404(session, data.trip_id, current_user)
    return service.get_transportation_recommendations(session, trip, data)


@router.post("/v1/recommendations/accommodation", response_model=AccommodationRecommendationsRead)
def accommodation_recommendations(
    data: AccommodationRecommendationRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> AccommodationRecommendationsRead:
    """Return independent hotel/homestay recommendations."""
    trip = get_trip_snapshot_or_404(session, data.trip_id, current_user)
    return service.get_accommodation_recommendations(session, trip, data)


def get_trip_or_404(session: Session, trip_id: int, user: UserRead) -> TripRead:
    """Return the user's trip, or stop the request with 404."""
    trip = get_trip_for_user(session, trip_id, user.id)
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    return trip


def get_trip_snapshot_or_404(session: Session, trip_id: int, user: UserRead) -> TripInputSnapshot:
    """Return the public, timezone-resolved trip snapshot for budget v1."""
    try:
        trip = get_trip_snapshot_for_user(session, trip_id, user.id)
    except UnsupportedDestinationError as exc:
        raise HTTPException(status_code=422, detail="Destination is not supported") from exc
    except ValidationError as exc:
        errors = [{"loc": ["body", "trip", *error["loc"]], "msg": error["msg"], "type": error["type"]}
                  for error in exc.errors(include_input=False, include_context=False)]
        raise HTTPException(status_code=422, detail=errors) from exc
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


# Snapshot API kept under an explicit versioned prefix while the original
# BudgetEstimate response remains available to existing clients.
@router.post(
    "/v1/estimate",
    response_model=BudgetEstimateSnapshot,
    responses={409: {"model": ContractErrorResponse, "description": "Trip currency changed before saving"}},
)
def create_snapshot_estimate(
    data: EstimateSnapshotRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> BudgetEstimateSnapshot:
    """Save an immutable estimate snapshot for an owned trip."""
    trip = get_trip_snapshot_or_404(session, data.trip_id, current_user)
    check_expected_currency(data.expected_currency, trip.currency)
    return service.create_estimate_snapshot(session, trip, data)


@router.get("/v1/{trip_id}/estimates", response_model=BudgetEstimatePage)
def estimate_history(
    trip_id: int = Path(gt=0),
    limit: int = Query(default=20, ge=1, le=100),
    cursor: str | None = Query(default=None, min_length=1),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> BudgetEstimatePage:
    """List immutable estimate snapshots for an owned trip."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        return service.list_estimate_snapshots(session, trip, limit, cursor)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/v1/{trip_id}/estimates/{estimate_id}", response_model=BudgetEstimateSnapshot)
def estimate_detail(
    trip_id: int = Path(gt=0),
    estimate_id: int = Path(gt=0),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> BudgetEstimateSnapshot:
    """Read one immutable snapshot belonging to the authorized trip."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        return service.get_saved_estimate(session, trip, estimate_id)
    except service.BudgetEstimateNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Budget estimate not found") from exc


@router.get("/v1/{trip_id}", response_model=BudgetEstimateSnapshot)
def latest_snapshot_estimate(
    trip_id: int = Path(gt=0),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> BudgetEstimateSnapshot:
    """Read the latest saved snapshot without recalculating it."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        return service.get_saved_estimate(session, trip)
    except service.BudgetEstimateNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Budget estimate not found") from exc


@router.post("/v1/{trip_id}/plan", response_model=BudgetPlanRead)
def save_budget_plan(
    data: BudgetPlanInput,
    trip_id: int = Path(gt=0),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> BudgetPlanRead:
    """Save travel, accommodation, and other budgets independently."""
    trip = get_trip_or_404(session, trip_id, current_user)
    check_expected_currency(data.expected_currency, trip.currency)
    return service.save_budget_plan(session, trip_id, data, trip.currency)


@router.get("/v1/{trip_id}/plan", response_model=BudgetPlanRead)
def read_budget_plan(
    trip_id: int = Path(gt=0),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> BudgetPlanRead:
    """Read saved independent category budgets."""
    get_trip_or_404(session, trip_id, current_user)
    plan = service.get_budget_plan(session, trip_id)
    if plan is None:
        raise HTTPException(status_code=404, detail="Budget plan not found")
    return plan


@router.post("/v1/{trip_id}/expenses", response_model=BudgetExpenseRead, status_code=201)
def create_expense(
    data: BudgetExpenseCreate,
    trip_id: int = Path(gt=0),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> BudgetExpenseRead:
    """Add an income or expense to the trip ledger."""
    trip = get_trip_or_404(session, trip_id, current_user)
    check_expected_currency(data.expected_currency, trip.currency)
    return service.add_expense(session, trip_id, data, trip.currency)


@router.get("/v1/{trip_id}/expenses", response_model=list[BudgetExpenseRead])
def read_expenses(
    trip_id: int = Path(gt=0),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> list[BudgetExpenseRead]:
    """List income and expenses recorded for the trip."""
    get_trip_or_404(session, trip_id, current_user)
    return service.list_expenses(session, trip_id)


@router.patch("/v1/{trip_id}/expenses/{expense_id}", response_model=BudgetExpenseRead)
def change_expense(
    data: BudgetExpenseUpdate,
    trip_id: int = Path(gt=0),
    expense_id: int = Path(gt=0),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> BudgetExpenseRead:
    """Edit a ledger row that belongs to the authorized trip."""
    get_trip_or_404(session, trip_id, current_user)
    row = service.update_expense(session, trip_id, expense_id, data)
    if row is None:
        raise HTTPException(status_code=404, detail="Expense not found")
    return row


@router.delete("/v1/{trip_id}/expenses/{expense_id}", status_code=204)
def remove_expense(
    trip_id: int = Path(gt=0),
    expense_id: int = Path(gt=0),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> Response:
    """Delete a ledger row that belongs to the authorized trip."""
    get_trip_or_404(session, trip_id, current_user)
    if not service.delete_expense(session, trip_id, expense_id):
        raise HTTPException(status_code=404, detail="Expense not found")
    return Response(status_code=204)


@router.get("/v1/{trip_id}/summary", response_model=BudgetSummary)
def budget_summary(
    trip_id: int = Path(gt=0),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> BudgetSummary:
    """Summarize ledger totals and remaining category budgets."""
    trip = get_trip_or_404(session, trip_id, current_user)
    return service.get_budget_summary(session, trip)
