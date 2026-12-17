"""Business logic for the budget module.

The router looks up the trip with app.trips.service.get_trip_for_user and
passes it in. Functions also receive the database session so the real
implementation can store estimates; the stubs never use it.

Functions marked "# STUB: replace with real implementation" use example
prices. The arithmetic in build_estimate() is real and must stay correct.

Public function for other modules (documented in contracts/budget.md):
get_latest_estimate().
"""

import base64
import binascii
import json
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP, localcontext

from sqlalchemy import and_, or_
from sqlmodel import Session, select

from app.budget.schemas import (
    AccommodationCost,
    BudgetEstimate,
    EstimateRequest,
    PingResponse,
    TransportCost,
    EstimateSnapshotRequest,
    BudgetEstimateSnapshot,
    BudgetEstimatePage,
    BudgetInputSnapshot,
    BudgetTransportSnapshot,
    BudgetAccommodationSnapshot,
    BudgetCategoryInput,
    BudgetPlanInput,
    BudgetPlanRead,
    BudgetCategoryRead,
    BudgetExpenseCreate,
    ItineraryExpenseInput,
    BudgetExpenseUpdate,
    BudgetExpenseRead,
    BudgetSummary,
    BudgetRemaining,
    TransportationRecommendationRequest,
    AccommodationRecommendationRequest,
    TransportationOptionRead,
    AccommodationOptionRead,
    TransportationRecommendationsRead,
    AccommodationRecommendationsRead,
)
from app.budget.models import BudgetEstimateRecord, BudgetPlanRecord, BudgetExpenseRecord
from app.trips.schemas import TripInputSnapshot
from app.trips.schemas import TripRead
from app.trips.service import get_trip_for_user
from app.integrations.base import ExternalServiceError
from app.integrations.registry import (
    get_accommodation_quote_provider,
    get_transportation_quote_provider,
)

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


# The target snapshot API is additive while older clients still use the legacy
# BudgetEstimate contract above.
class BudgetEstimateNotFoundError(LookupError):
    """Raised when an authorized trip has no estimate with the requested ID."""


def _money(value: float | Decimal) -> float:
    """Round a finite monetary value to cents using the target contract rule."""
    with localcontext() as context:
        context.prec = 400
        rounded = Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return float(rounded)


def _snapshot_from_record(record: BudgetEstimateRecord) -> BudgetEstimateSnapshot:
    """Validate and return a stored immutable response payload."""
    return BudgetEstimateSnapshot.model_validate(record.payload)


def create_estimate_snapshot(
    session: Session, trip: TripInputSnapshot, data: EstimateSnapshotRequest
) -> BudgetEstimateSnapshot:
    """Build and persist a target estimate without inventing external prices."""
    estimated_at = utc_now()
    nights = (trip.end_date - trip.start_date).days
    snapshot = BudgetInputSnapshot(
        trip=trip,
        transport_mode=data.transport_mode,
        transport_price=data.transport_price,
        accommodation_price_per_night=data.accommodation_price_per_night,
        rooms=data.rooms,
    )

    if data.transport_price is not None:
        transport = BudgetTransportSnapshot(
            amount=_money(data.transport_price), amount_status="available", is_estimate=False,
            source="user_input", retrieved_at=estimated_at,
            details="Whole-party return transportation total entered by the user.",
        )
    else:
        mode = data.transport_mode or "transportation"
        transport = BudgetTransportSnapshot(
            amount=None, amount_status="unavailable", is_estimate=True,
            source="unconfigured", retrieved_at=estimated_at,
            details=f"No {mode} fare provider is configured; no user total was supplied.",
        )

    if nights == 0:
        price = None if data.accommodation_price_per_night is None else _money(data.accommodation_price_per_night)
        accommodation = BudgetAccommodationSnapshot(
            amount=0, amount_status="available", nights=0, rooms=data.rooms,
            price_per_night=price,
            price_per_night_status="unavailable" if price is None else "available",
            is_estimate=False,
            source="trip_dates" if price is None else "user_input",
            retrieved_at=estimated_at, location=None, location_status="unavailable",
        )
    elif data.accommodation_price_per_night is not None:
        unit_price = _money(data.accommodation_price_per_night)
        amount = _money(unit_price * data.rooms * nights)
        accommodation = BudgetAccommodationSnapshot(
            amount=amount, amount_status="available", nights=nights, rooms=data.rooms,
            price_per_night=unit_price, price_per_night_status="available",
            is_estimate=False, source="user_input", retrieved_at=estimated_at,
            location=None, location_status="unavailable",
        )
    else:
        accommodation = BudgetAccommodationSnapshot(
            amount=None, amount_status="unavailable", nights=nights, rooms=data.rooms,
            price_per_night=None, price_per_night_status="unavailable",
            is_estimate=True, source="unconfigured", retrieved_at=estimated_at,
            location=None, location_status="unavailable",
        )

    complete = transport.amount is not None and accommodation.amount is not None
    total = _money(transport.amount + accommodation.amount) if complete else None
    budget = _money(trip.budget)
    response_data = {
        "estimate_id": 1,
        "trip_id": trip.id,
        "currency": trip.currency,
        "budget": budget,
        "transport": transport.model_dump(),
        "accommodation": accommodation.model_dump(),
        "total": total,
        "total_status": "available" if complete else "unavailable",
        "difference": _money(budget - total) if total is not None else None,
        "difference_status": "available" if complete else "unavailable",
        "over_budget": total > budget if total is not None else None,
        "over_budget_status": "available" if complete else "unavailable",
        "is_estimate": transport.is_estimate or accommodation.is_estimate,
        "estimated_at": estimated_at,
        "input_snapshot": snapshot.model_dump(),
        "calculation_version": "budget-v1",
    }
    record = BudgetEstimateRecord(trip_id=trip.id, estimated_at=estimated_at, payload={})
    session.add(record)
    session.flush()
    response_data["estimate_id"] = record.id
    response = BudgetEstimateSnapshot.model_validate(response_data)
    record.payload = response.model_dump(mode="json")
    session.add(record)
    session.commit()
    session.refresh(record)
    return _snapshot_from_record(record)


def get_saved_estimate(
    session: Session, trip: TripRead | TripInputSnapshot, estimate_id: int | None = None
) -> BudgetEstimateSnapshot:
    """Read a saved estimate for an already authorized trip."""
    statement = select(BudgetEstimateRecord).where(BudgetEstimateRecord.trip_id == trip.id)
    if estimate_id is not None:
        statement = statement.where(BudgetEstimateRecord.id == estimate_id)
    else:
        statement = statement.order_by(BudgetEstimateRecord.estimated_at.desc(), BudgetEstimateRecord.id.desc())
    record = session.exec(statement).first()
    if record is None:
        raise BudgetEstimateNotFoundError
    return _snapshot_from_record(record)


def _encode_cursor(data: dict[str, object]) -> str:
    """Encode pagination state as an opaque URL-safe token."""
    raw = json.dumps(data, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _decode_cursor(cursor: str, trip_id: int) -> dict[str, object]:
    """Validate cursor structure and bind it to the requested trip."""
    try:
        raw = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4))
        value = json.loads(raw)
        required = {"trip_id", "upper_at", "upper_id", "last_at", "last_id"}
        if not isinstance(value, dict) or set(value) != required or value["trip_id"] != trip_id:
            raise ValueError
        for key in ("upper_id", "last_id"):
            if not isinstance(value[key], int) or value[key] < 1:
                raise ValueError
        for key in ("upper_at", "last_at"):
            parsed = datetime.fromisoformat(str(value[key]))
            # PortableDateTime stores naive UTC in SQL; accept that internal form.
            if parsed.tzinfo is not None and parsed.utcoffset().total_seconds() != 0:
                raise ValueError
        return value
    except (ValueError, TypeError, binascii.Error, UnicodeDecodeError) as exc:
        raise ValueError("Invalid budget estimate cursor") from exc


def list_estimate_snapshots(
    session: Session, trip: TripRead | TripInputSnapshot, limit: int, cursor: str | None
) -> BudgetEstimatePage:
    """Return stable descending history pages, frozen at the first page's upper bound."""
    if cursor is None:
        newest = session.exec(
            select(BudgetEstimateRecord)
            .where(BudgetEstimateRecord.trip_id == trip.id)
            .order_by(BudgetEstimateRecord.estimated_at.desc(), BudgetEstimateRecord.id.desc())
            .limit(1)
        ).first()
        if newest is None:
            return BudgetEstimatePage(items=[], next_cursor=None, has_more=False)
        state = {
            "trip_id": trip.id, "upper_at": newest.estimated_at.isoformat(),
            "upper_id": newest.id, "last_at": newest.estimated_at.isoformat(), "last_id": newest.id + 1,
        }
    else:
        state = _decode_cursor(cursor, trip.id)

    upper_at = datetime.fromisoformat(str(state["upper_at"])).replace(tzinfo=None)
    last_at = datetime.fromisoformat(str(state["last_at"])).replace(tzinfo=None)
    upper_id = int(state["upper_id"])
    last_id = int(state["last_id"])
    statement = select(BudgetEstimateRecord).where(
        BudgetEstimateRecord.trip_id == trip.id,
        or_(BudgetEstimateRecord.estimated_at < upper_at,
            and_(BudgetEstimateRecord.estimated_at == upper_at, BudgetEstimateRecord.id <= upper_id)),
        or_(BudgetEstimateRecord.estimated_at < last_at,
            and_(BudgetEstimateRecord.estimated_at == last_at, BudgetEstimateRecord.id < last_id)),
    ).order_by(BudgetEstimateRecord.estimated_at.desc(), BudgetEstimateRecord.id.desc()).limit(limit + 1)
    records = session.exec(statement).all()
    has_more = len(records) > limit
    records = records[:limit]
    next_cursor = None
    if has_more and records:
        last = records[-1]
        state["last_at"] = last.estimated_at.isoformat()
        state["last_id"] = last.id
        next_cursor = _encode_cursor(state)
    return BudgetEstimatePage(
        items=[_snapshot_from_record(record) for record in records],
        next_cursor=next_cursor,
        has_more=has_more,
    )


def _aware_utc(value: datetime) -> datetime:
    """Restore UTC awareness after PortableDateTime loads naive UTC from SQL."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _category_values(category: BudgetCategoryInput, adults: int) -> tuple[float, float]:
    """Calculate the category total and adult per-person amount."""
    total_input = category.total_budget
    if total_input is None:
        total = _money(Decimal(str(_money(category.per_person_budget))) * adults)
    else:
        total = _money(total_input)
    return total, _money(Decimal(str(total)) / Decimal(adults))


def _budget_plan_read(record: BudgetPlanRecord) -> BudgetPlanRead:
    """Convert the stored independent totals into the two displayed values."""
    return BudgetPlanRead(
        trip_id=record.trip_id,
        adults=record.adults,
        minors=record.minors,
        currency=record.currency,
        currency_status="available" if record.currency else "unavailable",
        travel=BudgetCategoryRead(
            total_budget=_money(record.travel_total),
            per_person_budget=_money(Decimal(str(record.travel_total)) / record.adults),
        ),
        accommodation=BudgetCategoryRead(
            total_budget=_money(record.accommodation_total),
            per_person_budget=_money(Decimal(str(record.accommodation_total)) / record.adults),
        ),
        other=BudgetCategoryRead(
            total_budget=_money(record.other_total),
            per_person_budget=_money(Decimal(str(record.other_total)) / record.adults),
        ),
        updated_at=_aware_utc(record.updated_at),
    )


def _ledger_currency(currency: str) -> str | None:
    """Store only a known three-letter currency, leaving invalid legacy values unknown."""
    return currency if len(currency) == 3 and currency.isascii() and currency.isalpha() and currency.isupper() else None


def save_budget_plan(session: Session, trip_id: int, data: BudgetPlanInput, currency: str) -> BudgetPlanRead:
    """Create or replace one trip's three independent category budgets."""
    values = {
        "adults": data.adults,
        "minors": data.minors,
        "currency": _ledger_currency(currency),
        "travel_total": _category_values(data.travel, data.adults)[0],
        "accommodation_total": _category_values(data.accommodation, data.adults)[0],
        "other_total": _category_values(data.other, data.adults)[0],
        "updated_at": utc_now(),
    }
    record = session.exec(select(BudgetPlanRecord).where(BudgetPlanRecord.trip_id == trip_id)).first()
    if record is None:
        record = BudgetPlanRecord(trip_id=trip_id, **values)
    else:
        for field_name, value in values.items():
            setattr(record, field_name, value)
    session.add(record)
    session.commit()
    session.refresh(record)
    return _budget_plan_read(record)


def get_budget_plan(session: Session, trip_id: int) -> BudgetPlanRead | None:
    """Read a saved category budget configuration, if one exists."""
    record = session.exec(select(BudgetPlanRecord).where(BudgetPlanRecord.trip_id == trip_id)).first()
    return None if record is None else _budget_plan_read(record)


def _expense_read(record: BudgetExpenseRecord) -> BudgetExpenseRead:
    """Convert one database row to its public ledger response."""
    return BudgetExpenseRead(
        expense_id=record.id,
        trip_id=record.trip_id,
        kind=record.kind,
        category=record.category,
        amount=_money(record.amount),
        currency=record.currency,
        currency_status="available" if record.currency else "unavailable",
        expense_date=record.expense_date,
        description=record.description,
        traveller_name=record.traveller_name,
        created_at=_aware_utc(record.created_at),
        updated_at=_aware_utc(record.updated_at),
    )


ITINERARY_EXPENSE_PREFIX = "[Module 3] "


def _persist_expense(
    session: Session,
    trip_id: int,
    data: BudgetExpenseCreate,
    currency: str,
    *,
    from_itinerary: bool = False,
) -> BudgetExpenseRead:
    """Persist one validated ledger row, adding the Module 3 prefix only after validation."""
    now = utc_now()
    cleaned_description = data.description.strip()
    description = (
        f"{ITINERARY_EXPENSE_PREFIX}{cleaned_description}"
        if from_itinerary
        else cleaned_description
    )
    record = BudgetExpenseRecord(
        trip_id=trip_id,
        kind=data.kind,
        category=data.category,
        amount=_money(data.amount),
        currency=_ledger_currency(currency),
        expense_date=data.expense_date or now.date(),
        description=description,
        traveller_name=data.traveller_name.strip() if data.traveller_name else None,
        created_at=now,
        updated_at=now,
    )
    session.add(record)
    session.commit()
    session.refresh(record)
    return _expense_read(record)


def add_expense(session: Session, trip_id: int, data: BudgetExpenseCreate, currency: str) -> BudgetExpenseRead:
    """Add a manual income or expense row to the trip ledger."""
    return _persist_expense(session, trip_id, data, currency)


class BudgetTripNotFoundError(LookupError):
    """Raised when a linked expense targets a missing or unowned trip."""


def record_itinerary_expense(
    session: Session,
    trip_id: int,
    user_id: int,
    data: ItineraryExpenseInput,
) -> BudgetExpenseRead:
    """Record a Module 3 expense after verifying that the caller owns the trip.

    Module 3 calls this public function instead of importing budget models.
    The prefix keeps the source visible in the shared ledger.
    """
    trip = get_trip_for_user(session, trip_id, user_id)
    if trip is None:
        raise BudgetTripNotFoundError("Trip not found")
    expense = BudgetExpenseCreate(
        kind="expense",
        category=data.category,
        amount=data.amount,
        expense_date=data.expense_date,
        description=data.description,
        traveller_name=data.traveller_name,
    )
    return _persist_expense(session, trip.id, expense, trip.currency, from_itinerary=True)


def list_expenses(session: Session, trip_id: int) -> list[BudgetExpenseRead]:
    """List ledger rows newest first for one authorized trip."""
    records = session.exec(
        select(BudgetExpenseRecord)
        .where(BudgetExpenseRecord.trip_id == trip_id)
        .order_by(
            BudgetExpenseRecord.expense_date.desc(),
            BudgetExpenseRecord.created_at.desc(),
            BudgetExpenseRecord.id.desc(),
        )
    ).all()
    return [_expense_read(record) for record in records]


def update_expense(
    session: Session, trip_id: int, expense_id: int, data: BudgetExpenseUpdate
) -> BudgetExpenseRead | None:
    """Update one ledger row only when it belongs to the requested trip."""
    record = session.exec(
        select(BudgetExpenseRecord).where(
            BudgetExpenseRecord.id == expense_id, BudgetExpenseRecord.trip_id == trip_id
        )
    ).first()
    if record is None:
        return None
    for field_name, value in data.model_dump(exclude_unset=True).items():
        if field_name == "amount" and value is not None:
            value = _money(value)
        if field_name == "description" and value is not None:
            value = value.strip()
        if field_name == "traveller_name" and value is not None:
            value = value.strip() or None
        setattr(record, field_name, value)
    record.updated_at = utc_now()
    session.add(record)
    session.commit()
    session.refresh(record)
    return _expense_read(record)


def delete_expense(session: Session, trip_id: int, expense_id: int) -> bool:
    """Delete one ledger row only when it belongs to the requested trip."""
    record = session.exec(
        select(BudgetExpenseRecord).where(
            BudgetExpenseRecord.id == expense_id, BudgetExpenseRecord.trip_id == trip_id
        )
    ).first()
    if record is None:
        return False
    session.delete(record)
    session.commit()
    return True


def get_budget_summary(session: Session, trip: TripRead) -> BudgetSummary:
    """Summarize income, expenses, category totals, and configured remaining budgets."""
    records = session.exec(
        select(BudgetExpenseRecord).where(BudgetExpenseRecord.trip_id == trip.id)
    ).all()
    included = [row for row in records if row.currency is not None and row.currency == trip.currency]
    income = sum((Decimal(str(row.amount)) for row in included if row.kind == "income"), Decimal(0))
    expenses = [row for row in included if row.kind == "expense"]
    travel = sum((Decimal(str(row.amount)) for row in expenses if row.category == "travel"), Decimal(0))
    accommodation = sum((Decimal(str(row.amount)) for row in expenses if row.category == "accommodation"), Decimal(0))
    other = sum((Decimal(str(row.amount)) for row in expenses if row.category == "other"), Decimal(0))
    plan = session.exec(select(BudgetPlanRecord).where(BudgetPlanRecord.trip_id == trip.id)).first()
    if plan is not None and (plan.currency is None or plan.currency != trip.currency):
        plan = None

    def remaining(category_budget: float | None, amount_spent: Decimal) -> BudgetRemaining:
        if category_budget is None:
            return BudgetRemaining(amount=None, amount_status="unavailable")
        return BudgetRemaining(amount=_money(Decimal(str(category_budget)) - amount_spent), amount_status="available")

    return BudgetSummary(
        trip_id=trip.id,
        currency=trip.currency,
        total_income=_money(income),
        total_expenses=_money(sum((Decimal(str(row.amount)) for row in expenses), Decimal(0))),
        travel_expenses=_money(travel),
        accommodation_expenses=_money(accommodation),
        other_expenses=_money(other),
        travel_remaining=remaining(None if plan is None else plan.travel_total, travel),
        accommodation_remaining=remaining(None if plan is None else plan.accommodation_total, accommodation),
        other_remaining=remaining(None if plan is None else plan.other_total, other),
        excluded_entry_count=len(records) - len(included),
    )


def get_transportation_recommendations(
    session: Session,
    trip: TripInputSnapshot,
    request: TransportationRecommendationRequest,
) -> TransportationRecommendationsRead:
    """Search configured flight/train providers and compare sourced quotes."""
    now = utc_now()
    plan = get_budget_plan(session, trip.id)
    budget = None if plan is None or plan.currency != trip.currency else plan.travel.total_budget
    budget_status = "unavailable" if budget is None else "available"
    provider = get_transportation_quote_provider(session)
    if provider is None:
        return TransportationRecommendationsRead(
            trip_id=trip.id,
            methods=request.methods,
            status="unavailable",
            items=[],
            source="unconfigured",
            retrieved_at=now,
            reason="No flight or train fare provider is configured.",
            budget=budget,
            budget_status=budget_status,
            currency=trip.currency,
        )

    try:
        quotes = provider.search(
            origin=trip.origin,
            destination=trip.destination,
            departure_date=trip.start_date,
            return_date=trip.end_date,
            methods=request.methods,
            travellers=trip.travellers,
            currency=trip.currency,
        )
    except ExternalServiceError as error:
        return TransportationRecommendationsRead(
            trip_id=trip.id,
            methods=request.methods,
            status="unavailable",
            items=[],
            source=error.service,
            retrieved_at=now,
            reason="The transportation provider could not return options.",
            budget=budget,
            budget_status=budget_status,
            currency=trip.currency,
        )

    options: list[TransportationOptionRead] = []
    for quote in quotes:
        price_available = (
            quote.total_price is not None and quote.currency == trip.currency
        )
        price = _money(quote.total_price) if price_available else None
        comparison_available = price is not None and budget is not None
        options.append(
            TransportationOptionRead(
                option_id=quote.option_id,
                method=quote.method,
                departure_date=quote.departure_date,
                return_date=quote.return_date,
                departure_location=quote.departure_location,
                arrival_location=quote.arrival_location,
                departure_time=quote.departure_time,
                departure_time_status="unavailable" if quote.departure_time is None else "available",
                arrival_time=quote.arrival_time,
                arrival_time_status="unavailable" if quote.arrival_time is None else "available",
                return_departure_time=quote.return_departure_time,
                return_departure_time_status=(
                    "unavailable" if quote.return_departure_time is None else "available"
                ),
                return_arrival_time=quote.return_arrival_time,
                return_arrival_time_status=(
                    "unavailable" if quote.return_arrival_time is None else "available"
                ),
                service_number=quote.service_number,
                service_number_status="unavailable" if quote.service_number is None else "available",
                estimated_price=price,
                estimated_price_status="available" if price is not None else "unavailable",
                currency=trip.currency,
                is_estimate=True,
                source=quote.source,
                retrieved_at=_aware_utc(quote.retrieved_at),
                booking_url=quote.booking_url,
                booking_url_status="unavailable" if quote.booking_url is None else "available",
                within_budget=(price <= budget) if comparison_available else None,
                within_budget_status="available" if comparison_available else "unavailable",
            )
        )

    if request.sort_by in {"price", "price_asc"}:
        options.sort(key=lambda option: (option.estimated_price is None, option.estimated_price or 0))
    elif request.sort_by == "price_desc":
        options.sort(
            key=lambda option: (option.estimated_price is None, -(option.estimated_price or 0))
        )
    elif request.sort_by in {"departure", "departure_earliest"}:
        options.sort(
            key=lambda option: (
                option.departure_time is None,
                _aware_utc(option.departure_time)
                if option.departure_time is not None
                else datetime.max.replace(tzinfo=timezone.utc),
            )
        )
    elif request.sort_by == "departure_latest":
        options.sort(
            key=lambda option: (
                option.departure_time is None,
                -_aware_utc(option.departure_time).timestamp()
                if option.departure_time is not None
                else 0,
            )
        )
    elif request.sort_by == "return_earliest":
        options.sort(
            key=lambda option: (
                option.return_departure_time is None,
                _aware_utc(option.return_departure_time)
                if option.return_departure_time is not None
                else datetime.max.replace(tzinfo=timezone.utc),
            )
        )
    else:
        options.sort(
            key=lambda option: (
                option.return_departure_time is None,
                -_aware_utc(option.return_departure_time).timestamp()
                if option.return_departure_time is not None
                else 0,
            )
        )
    return TransportationRecommendationsRead(
        trip_id=trip.id,
        methods=request.methods,
        status="available",
        items=options,
        source=options[0].source if options else provider.source,
        retrieved_at=now,
        reason=None if options else "No transportation options matched this trip.",
        budget=budget,
        budget_status=budget_status,
        currency=trip.currency,
    )


def get_accommodation_recommendations(
    session: Session,
    trip: TripInputSnapshot,
    request: AccommodationRecommendationRequest,
) -> AccommodationRecommendationsRead:
    """Search configured hotel/homestay providers without assigning stay dates."""
    now = utc_now()
    plan = get_budget_plan(session, trip.id)
    budget = None if plan is None or plan.currency != trip.currency else plan.accommodation.total_budget
    budget_status = "unavailable" if budget is None else "available"
    provider = get_accommodation_quote_provider(session)
    if provider is None:
        return AccommodationRecommendationsRead(
            trip_id=trip.id,
            status="unavailable",
            items=[],
            source="unconfigured",
            retrieved_at=now,
            reason="No hotel or homestay recommendation provider is configured.",
            budget=budget,
            budget_status=budget_status,
            currency=trip.currency,
        )

    try:
        quotes = provider.search(
            destination=trip.destination,
            adults=trip.travellers if plan is None else plan.adults,
            minors=0 if plan is None else plan.minors,
            currency=trip.currency,
        )
    except ExternalServiceError as error:
        return AccommodationRecommendationsRead(
            trip_id=trip.id,
            status="unavailable",
            items=[],
            source=error.service,
            retrieved_at=now,
            reason="The accommodation provider could not return options.",
            budget=budget,
            budget_status=budget_status,
            currency=trip.currency,
        )

    options: list[AccommodationOptionRead] = []
    for quote in quotes:
        price_available = quote.price is not None and quote.price_currency == trip.currency
        price = _money(quote.price) if price_available else None
        price_basis_available = quote.price_basis is not None
        # Without chosen accommodation dates, a per-night price cannot be
        # compared fairly with the whole-trip accommodation budget.
        comparison_available = (
            price is not None and budget is not None and quote.price_basis == "per_stay"
        )
        options.append(
            AccommodationOptionRead(
                option_id=quote.option_id,
                name=quote.name,
                kind=quote.kind,
                location=quote.location,
                location_status="unavailable" if quote.location is None else "available",
                estimated_price=price,
                estimated_price_status="available" if price is not None else "unavailable",
                price_basis=quote.price_basis,
                price_basis_status="available" if price_basis_available else "unavailable",
                currency=trip.currency,
                rating=quote.rating,
                rating_status="unavailable" if quote.rating is None else "available",
                is_estimate=True,
                source=quote.source,
                retrieved_at=_aware_utc(quote.retrieved_at),
                booking_url=quote.booking_url,
                booking_url_status="unavailable" if quote.booking_url is None else "available",
                within_budget=(price <= budget) if comparison_available else None,
                within_budget_status="available" if comparison_available else "unavailable",
            )
        )

    if request.sort_by in {"price", "price_asc"}:
        options.sort(key=lambda option: (option.estimated_price is None, option.estimated_price or 0))
    elif request.sort_by == "price_desc":
        options.sort(
            key=lambda option: (option.estimated_price is None, -(option.estimated_price or 0))
        )
    elif request.sort_by in {"rating", "rating_highest"}:
        options.sort(key=lambda option: (option.rating is None, -(option.rating or 0)))
    else:
        options.sort(key=lambda option: (option.rating is None, option.rating or 0))
    return AccommodationRecommendationsRead(
        trip_id=trip.id,
        status="available",
        items=options,
        source=options[0].source if options else provider.source,
        retrieved_at=now,
        reason=None if options else "No accommodation options matched this destination.",
        budget=budget,
        budget_status=budget_status,
        currency=trip.currency,
    )
