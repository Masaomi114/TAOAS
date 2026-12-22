"""Public request/response contracts for the budget API.

These schemas are the contract with the frontend and the itinerary module.
Changing or removing a field is a breaking change and needs team approval;
adding an optional field is allowed (see AGENTS.md rule 4).
"""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, FiniteFloat
from sqlmodel import SQLModel

TransportMode = Literal["car", "bus", "train", "flight", "ferry"]

# Example objects reused in the OpenAPI documentation below.
TRANSPORT_EXAMPLE = {
    "amount": 240.0,
    "is_estimate": True,
    "source": "Example fares (stub)",
    "details": "Return bus fare: 60.00 x 2 traveller(s) x 2 ways",
}
ACCOMMODATION_EXAMPLE = {
    "amount": 720.0,
    "nights": 4,
    "is_estimate": False,
    "source": "user_input",
    "location": None,
    "location_status": "unavailable",
}


class PingResponse(SQLModel):
    """Describe the module's ping response."""

    module: Literal["budget"] = "budget"
    status: Literal["ok"] = "ok"


class EstimateRequest(BaseModel):
    """Ask for a cost estimate; any price the user enters replaces the estimate."""

    trip_id: int = Field(description="ID of the trip to estimate.", examples=[1])
    transport_mode: TransportMode | None = Field(
        default=None,
        description="How the travellers get to the destination; the service "
        "picks a default when omitted.",
        examples=["bus"],
    )
    accommodation_price_per_night: FiniteFloat | None = Field(
        default=None,
        ge=0,
        description="Price per night the user entered, in the trip currency. "
        "When set, accommodation.is_estimate is false.",
        examples=[180.0],
    )
    transport_price: FiniteFloat | None = Field(
        default=None,
        ge=0,
        description="Total transport price the user entered, in the trip "
        "currency. When set, transport.is_estimate is false.",
        examples=[240.0],
    )


class TransportCost(BaseModel):
    """Cost of getting to the destination and back."""

    amount: float = Field(
        ge=0, description="Total transport cost in the trip currency.", examples=[240.0]
    )
    is_estimate: bool = Field(
        description="False only when the user entered the price.", examples=[True]
    )
    source: str = Field(
        description='Where the amount came from; "user_input" when the user '
        "entered it.",
        examples=["user_input", "Example fares (stub)"],
    )
    details: str = Field(
        description="Short human-readable explanation of the amount.",
        examples=["Return bus fare: 60.00 x 2 traveller(s) x 2 ways"],
    )


class Location(BaseModel):
    """Map position of the accommodation."""

    name: str = Field(description="Place name.", examples=["Georgetown"])
    lat: float = Field(ge=-90, le=90, description="Latitude.", examples=[5.4141])
    lng: float = Field(ge=-180, le=180, description="Longitude.", examples=[100.3288])


class AccommodationCost(BaseModel):
    """Cost of staying at the destination."""

    amount: float = Field(
        ge=0,
        description="price per night x nights, in the trip currency.",
        examples=[720.0],
    )
    nights: int = Field(
        ge=0,
        description="end_date - start_date in days; 0 for a same-day trip.",
        examples=[4],
    )
    is_estimate: bool = Field(
        description="False only when the user entered the price.", examples=[True]
    )
    source: str = Field(
        description='Where the price came from; "user_input" when the user '
        "entered it.",
        examples=["user_input", "Example hotel prices (stub)"],
    )
    location: Location | None = Field(
        description="Where the accommodation is; null when unknown.",
        examples=[{"name": "Georgetown", "lat": 5.4141, "lng": 100.3288}, None],
    )
    location_status: Literal["available", "unavailable"] = Field(
        default="available",
        description='"unavailable" when the location is unknown; location '
        "is then null.",
        examples=["available", "unavailable"],
    )


class BudgetEstimate(BaseModel):
    """Estimated trip cost compared with the trip budget."""

    trip_id: int = Field(description="ID of the trip.", examples=[1])
    currency: str = Field(description="Currency of the trip.", examples=["MYR"])
    transport: TransportCost = Field(
        description="Transport cost.", examples=[TRANSPORT_EXAMPLE]
    )
    accommodation: AccommodationCost = Field(
        description="Accommodation cost.", examples=[ACCOMMODATION_EXAMPLE]
    )
    total: float = Field(
        description="transport.amount + accommodation.amount.", examples=[960.0]
    )
    budget: float = Field(description="Budget taken from the trip.", examples=[1500.0])
    difference: float = Field(
        description="budget - total; negative when over budget.", examples=[540.0]
    )
    over_budget: bool = Field(description="True when total > budget.", examples=[False])
    estimated_at: datetime = Field(
        description="When the estimate was made.", examples=["2026-10-29T08:00:00Z"]
    )


# v1 budget snapshot schemas.
from decimal import Decimal, ROUND_HALF_UP, localcontext
from typing import Self

from pydantic import ConfigDict, model_validator

from app.core.contract_types import (
    CurrencyCode,
    DataStatus,
    NonNegativeMoney,
    PositiveId,
    UtcDatetime,
)
from app.trips.schemas import TripInputSnapshot


def _rounded_money(value: float) -> Decimal:
    """Compare monetary values using the contract's two-decimal rounding."""
    # Finite JSON floats can contain over 300 integer digits. Do not let the
    # default 28-digit Decimal context turn valid input into an uncaught error.
    with localcontext() as context:
        context.prec = 400
        return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _check_money_precision(value: float | None, field_name: str) -> None:
    """Require response money to have already been rounded by the service."""
    if value is not None and Decimal(str(value)) != _rounded_money(value):
        raise ValueError(f"{field_name} must have at most two decimal places")


def _check_value_status(value: object | None, status: DataStatus, field_name: str) -> None:
    """Reject mismatched unavailable flags, including a false comparison result."""
    if (value is not None) != (status == "available"):
        raise ValueError(f"{field_name} must be null exactly when unavailable")


class _BudgetContractModel(BaseModel):
    """Reject misspelled fields in the independent target contract."""

    model_config = ConfigDict(extra="forbid")


class EstimateSnapshotRequest(_BudgetContractModel):
    """Request a saved round-trip, whole-party transport and per-room estimate."""

    trip_id: PositiveId
    transport_mode: TransportMode | None = None
    transport_price: NonNegativeMoney | None = Field(
        default=None, description="Whole-party return transport total in trip currency."
    )
    accommodation_price_per_night: NonNegativeMoney | None = Field(
        default=None, description="Price per room per night in trip currency."
    )
    rooms: int = Field(default=1, ge=1)
    expected_currency: CurrencyCode | None = None

    @model_validator(mode="after")
    def require_transport_choice(self) -> Self:
        """Do not silently assume bus when neither a mode nor a total is supplied."""
        if self.transport_mode is None and self.transport_price is None:
            raise ValueError("transport_mode is required unless transport_price is supplied")
        return self


class BudgetInputSnapshot(_BudgetContractModel):
    """Keep the authorized trip and user inputs used for this historical result."""

    trip: TripInputSnapshot
    transport_mode: TransportMode | None
    transport_price: NonNegativeMoney | None
    accommodation_price_per_night: NonNegativeMoney | None
    rooms: int = Field(ge=1)

    @model_validator(mode="after")
    def require_transport_choice(self) -> Self:
        """A saved request must describe either a mode or an explicit total."""
        if self.transport_mode is None and self.transport_price is None:
            raise ValueError("snapshot needs a transport mode or a user total")
        return self


class _BudgetCostSnapshot(_BudgetContractModel):
    """Cost evidence with explicit unknown values and required metadata keys."""

    amount: NonNegativeMoney | None
    amount_status: DataStatus
    is_estimate: bool
    source: str | None = Field(min_length=1)
    retrieved_at: UtcDatetime | None

    @model_validator(mode="after")
    def check_cost_evidence(self) -> Self:
        """Available costs need provenance; unknown costs must not be zero-filled."""
        _check_value_status(self.amount, self.amount_status, "amount")
        _check_money_precision(self.amount, "amount")
        if self.source is not None and not self.source.strip():
            raise ValueError("source cannot be blank")
        if (self.source is None) != (self.retrieved_at is None):
            raise ValueError("cost provenance must include both source and retrieved_at")
        if self.amount is not None and (self.source is None or self.retrieved_at is None):
            raise ValueError("available cost requires source and retrieved_at")
        if self.source == "user_input" and (self.amount is None or self.is_estimate):
            raise ValueError("user_input must be an available, non-estimated cost")
        if self.source not in ("user_input", "trip_dates") and not self.is_estimate:
            raise ValueError("provider costs and unavailable quotes must be marked estimates")
        return self


class BudgetTransportSnapshot(_BudgetCostSnapshot):
    """Whole-party round-trip amount, never multiplied again by travellers."""

    details: str = Field(min_length=1)

    @model_validator(mode="after")
    def reject_accommodation_source(self) -> Self:
        """Trip dates alone cannot establish a transport price."""
        if self.source == "trip_dates":
            raise ValueError("trip_dates cannot determine transport cost")
        return self


class BudgetAccommodationSnapshot(_BudgetCostSnapshot):
    """Per-room accommodation cost; a same-day trip needs no accommodation."""

    nights: int = Field(ge=0)
    rooms: int = Field(ge=1)
    price_per_night: NonNegativeMoney | None
    price_per_night_status: DataStatus
    location: Location | None
    location_status: DataStatus

    @model_validator(mode="after")
    def check_accommodation(self) -> Self:
        """Check unit-price arithmetic and the deterministic same-day exception."""
        _check_value_status(self.price_per_night, self.price_per_night_status, "price_per_night")
        _check_value_status(self.location, self.location_status, "location")
        _check_money_precision(self.price_per_night, "price_per_night")
        if self.nights == 0:
            if self.amount != 0 or self.is_estimate:
                raise ValueError("same-day accommodation must be available zero, not an estimate")
            if self.source not in ("trip_dates", "user_input"):
                raise ValueError("same-day accommodation source must explain the zero cost")
        elif self.price_per_night is None:
            if self.amount is not None:
                raise ValueError("accommodation total needs a known per-room nightly price")
        else:
            expected = _rounded_money(self.price_per_night) * self.rooms * self.nights
            if self.amount is None or Decimal(str(self.amount)) != expected:
                raise ValueError("accommodation amount must equal price x rooms x nights")
        if self.source == "trip_dates":
            if self.nights != 0:
                raise ValueError("trip_dates is only a price source for a same-day zero cost")
            if self.price_per_night is not None:
                raise ValueError("trip dates establish zero nights, not a nightly room price")
        return self


class BudgetEstimateSnapshot(_BudgetContractModel):
    """Target saved estimate with immutable inputs and complete availability flags."""

    estimate_id: PositiveId
    trip_id: PositiveId
    currency: CurrencyCode
    budget: NonNegativeMoney
    transport: BudgetTransportSnapshot
    accommodation: BudgetAccommodationSnapshot
    total: NonNegativeMoney | None
    total_status: DataStatus
    difference: FiniteFloat | None
    difference_status: DataStatus
    over_budget: bool | None
    over_budget_status: DataStatus
    is_estimate: bool
    estimated_at: UtcDatetime
    input_snapshot: BudgetInputSnapshot
    calculation_version: str = Field(min_length=1)

    @model_validator(mode="after")
    def check_snapshot_and_totals(self) -> Self:
        """Reject stale-input arithmetic, invented totals, and doubled user fares."""
        snapshot = self.input_snapshot
        trip = snapshot.trip
        if self.trip_id != trip.id or self.currency != trip.currency:
            raise ValueError("estimate must use the snapshotted trip and currency")
        if Decimal(str(self.budget)) != _rounded_money(trip.budget):
            raise ValueError("budget must equal the rounded budget in the input snapshot")
        if self.accommodation.nights != (trip.end_date - trip.start_date).days:
            raise ValueError("nights must match the snapshotted trip dates")
        if self.accommodation.rooms != snapshot.rooms:
            raise ValueError("rooms must match the input snapshot")
        if snapshot.transport_price is not None:
            if (
                self.transport.amount is None
                or Decimal(str(self.transport.amount)) != _rounded_money(snapshot.transport_price)
                or self.transport.source != "user_input"
                or self.transport.is_estimate
            ):
                raise ValueError("use the user transport total once, without multiplying travellers")
        elif self.transport.source == "user_input":
            raise ValueError("user_input transport source requires an input price")
        if snapshot.accommodation_price_per_night is not None:
            if (
                self.accommodation.price_per_night is None
                or Decimal(str(self.accommodation.price_per_night))
                != _rounded_money(snapshot.accommodation_price_per_night)
                or self.accommodation.source != "user_input"
                or self.accommodation.is_estimate
            ):
                raise ValueError("accommodation must use the user's per-room nightly price")
        elif self.accommodation.source == "user_input":
            raise ValueError("user_input accommodation source requires an input price")
        if self.is_estimate != (self.transport.is_estimate or self.accommodation.is_estimate):
            raise ValueError("is_estimate must describe the component costs")
        for field_name in ("total", "difference", "over_budget"):
            _check_value_status(getattr(self, field_name), getattr(self, f"{field_name}_status"), field_name)
        _check_money_precision(self.budget, "budget")
        _check_money_precision(self.total, "total")
        _check_money_precision(self.difference, "difference")
        if self.transport.amount is None or self.accommodation.amount is None:
            if self.total is not None or self.difference is not None or self.over_budget is not None:
                raise ValueError("missing a required cost makes all budget comparisons unavailable")
        else:
            expected_total = _rounded_money(self.transport.amount) + _rounded_money(self.accommodation.amount)
            expected_difference = _rounded_money(self.budget) - expected_total
            if self.total is None or Decimal(str(self.total)) != expected_total:
                raise ValueError("total must equal transport plus accommodation")
            if self.difference is None or Decimal(str(self.difference)) != expected_difference:
                raise ValueError("difference must equal the snapshotted budget minus total")
            if self.over_budget != (expected_total > _rounded_money(self.budget)):
                raise ValueError("over_budget must compare the complete total with the budget")
        return self


class BudgetEstimatePage(_BudgetContractModel):
    """Cursor page of saved estimates, with the cursor bound to a frozen upper bound."""

    items: list[BudgetEstimateSnapshot] = Field(max_length=100)
    next_cursor: str | None = Field(min_length=1)
    has_more: bool

    @model_validator(mode="after")
    def check_cursor(self) -> Self:
        """A continuation cursor is present exactly when more items exist."""
        if self.has_more != (self.next_cursor is not None):
            raise ValueError("has_more must agree with next_cursor")
        return self


class BudgetCategoryInput(_BudgetContractModel):
    """Accept either the total or adult per-person value for one category."""

    total_budget: FiniteFloat | None = Field(default=None, ge=0)
    per_person_budget: FiniteFloat | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def require_one_value(self) -> Self:
        """Require a value to calculate both category budget displays."""
        if self.total_budget is None and self.per_person_budget is None:
            raise ValueError("enter a total or per-person budget")
        if self.total_budget is not None and self.per_person_budget is not None:
            raise ValueError("enter either a total or per-person budget, not both")
        return self


class BudgetPlanInput(_BudgetContractModel):
    """Configure category budgets and the adult/minor traveller counts."""

    adults: int = Field(ge=1)
    minors: int = Field(default=0, ge=0)
    travel: BudgetCategoryInput
    accommodation: BudgetCategoryInput
    other: BudgetCategoryInput
    expected_currency: CurrencyCode | None = None


class BudgetCategoryRead(_BudgetContractModel):
    """Show both budget entry values for one category."""

    total_budget: NonNegativeMoney
    per_person_budget: NonNegativeMoney


class BudgetPlanRead(_BudgetContractModel):
    """Return the saved category budgets for a trip."""

    trip_id: PositiveId
    adults: int = Field(ge=1)
    minors: int = Field(ge=0)
    travel: BudgetCategoryRead
    accommodation: BudgetCategoryRead
    other: BudgetCategoryRead
    updated_at: UtcDatetime
    currency: str | None = None
    currency_status: DataStatus = "unavailable"


ExpenseKind = Literal["income", "expense"]
ExpenseCategory = Literal["travel", "accommodation", "other"]


class BudgetExpenseCreate(_BudgetContractModel):
    """Create an income or expense and optionally assign it to a traveller."""

    kind: ExpenseKind
    category: ExpenseCategory
    amount: NonNegativeMoney
    expense_date: date | None = None
    description: str = Field(min_length=1, max_length=1000)
    traveller_name: str | None = Field(default=None, max_length=200)
    expected_currency: CurrencyCode | None = None

    @model_validator(mode="after")
    def reject_blank_description(self) -> Self:
        """Require a useful ledger label after whitespace is trimmed."""
        if not self.description.strip():
            raise ValueError("description cannot be blank")
        return self


class ItineraryExpenseInput(_BudgetContractModel):
    """Expense data Module 3 can submit through the budget public service."""

    category: ExpenseCategory
    amount: NonNegativeMoney
    expense_date: date | None = None
    description: str = Field(min_length=1, max_length=1000)
    traveller_name: str | None = Field(default=None, max_length=200)

    @model_validator(mode="after")
    def reject_blank_description(self) -> Self:
        """Reject blank labels before creating a linked ledger entry."""
        if not self.description.strip():
            raise ValueError("description cannot be blank")
        return self


class BudgetExpenseUpdate(_BudgetContractModel):
    """Change supplied fields on an existing ledger row."""

    kind: ExpenseKind | None = None
    category: ExpenseCategory | None = None
    amount: NonNegativeMoney | None = None
    expense_date: date | None = None
    description: str | None = Field(default=None, min_length=1, max_length=1000)
    traveller_name: str | None = Field(default=None, max_length=200)

    @model_validator(mode="after")
    def reject_empty_patch(self) -> Self:
        """Require at least one supplied field and disallow null for required values."""
        if not self.model_fields_set:
            raise ValueError("at least one field is required")
        for field_name in self.model_fields_set:
            if field_name != "traveller_name" and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null")
        if self.description is not None and not self.description.strip():
            raise ValueError("description cannot be blank")
        return self


class BudgetExpenseRead(_BudgetContractModel):
    """A complete income or expense row."""

    expense_id: PositiveId
    trip_id: PositiveId
    kind: ExpenseKind
    category: ExpenseCategory
    amount: NonNegativeMoney
    expense_date: date | None = None
    description: str
    traveller_name: str | None
    created_at: UtcDatetime
    updated_at: UtcDatetime
    currency: str | None = None
    currency_status: DataStatus = "unavailable"


class BudgetRemaining(_BudgetContractModel):
    """Remaining category budget with an explicit unavailable state."""

    amount: FiniteFloat | None
    amount_status: DataStatus

    @model_validator(mode="after")
    def check_status(self) -> Self:
        """Keep the value and its status consistent."""
        _check_value_status(self.amount, self.amount_status, "amount")
        return self


class BudgetSummary(_BudgetContractModel):
    """Basic ledger totals with remaining amounts for each configured category."""

    trip_id: PositiveId
    currency: str
    total_income: NonNegativeMoney
    total_expenses: NonNegativeMoney
    travel_expenses: NonNegativeMoney
    accommodation_expenses: NonNegativeMoney
    other_expenses: NonNegativeMoney
    travel_remaining: BudgetRemaining
    accommodation_remaining: BudgetRemaining
    other_remaining: BudgetRemaining
    excluded_entry_count: int = 0


RecommendationTransportMode = Literal["flight", "train"]
AccommodationKind = Literal["hotel", "homestay"]
RecommendationSort = Literal[
    "price", "price_asc", "price_desc", "rating", "rating_highest", "rating_lowest"
]
TransportationSort = Literal[
    "price",
    "price_asc",
    "price_desc",
    "departure",
    "departure_earliest",
    "departure_latest",
    "return_earliest",
    "return_latest",
]


class TransportationRecommendationRequest(_BudgetContractModel):
    """Select which supported methods to search between trip endpoints."""

    trip_id: PositiveId
    methods: list[RecommendationTransportMode] = Field(min_length=1)
    sort_by: TransportationSort = "price_asc"


class AccommodationRecommendationRequest(_BudgetContractModel):
    """Request locally bookable accommodation without choosing stay dates."""

    trip_id: PositiveId
    sort_by: RecommendationSort = "price_asc"


class TransportationOptionRead(_BudgetContractModel):
    """A sourced flight or train quote and its explicit optional values."""

    option_id: str = Field(min_length=1)
    method: RecommendationTransportMode
    departure_date: date
    return_date: date
    departure_location: str = Field(min_length=1)
    arrival_location: str = Field(min_length=1)
    departure_time: datetime | None
    departure_time_status: DataStatus
    arrival_time: datetime | None
    arrival_time_status: DataStatus
    return_departure_time: UtcDatetime | None = None
    return_departure_time_status: DataStatus = "unavailable"
    return_arrival_time: UtcDatetime | None = None
    return_arrival_time_status: DataStatus = "unavailable"
    service_number: str | None
    service_number_status: DataStatus
    estimated_price: NonNegativeMoney | None
    estimated_price_status: DataStatus
    currency: CurrencyCode
    is_estimate: Literal[True]
    source: str = Field(min_length=1)
    retrieved_at: UtcDatetime
    booking_url: str | None
    booking_url_status: DataStatus
    within_budget: bool | None
    within_budget_status: DataStatus

    @model_validator(mode="after")
    def check_optional_values(self) -> Self:
        """Keep missing schedule, fare and comparison values explicit."""
        for field_name in (
            "departure_time", "arrival_time", "return_departure_time", "return_arrival_time",
            "service_number", "estimated_price",
            "booking_url", "within_budget",
        ):
            _check_value_status(
                getattr(self, field_name), getattr(self, f"{field_name}_status"), field_name
            )
        _check_money_precision(self.estimated_price, "estimated_price")
        return self


class AccommodationOptionRead(_BudgetContractModel):
    """A sourced hotel or homestay listing, without an assigned stay duration."""

    option_id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    kind: AccommodationKind
    location: str | None
    location_status: DataStatus
    estimated_price: NonNegativeMoney | None
    estimated_price_status: DataStatus
    price_basis: Literal["per_night", "per_room_night", "per_stay"] | None
    price_basis_status: DataStatus
    currency: CurrencyCode
    rating: FiniteFloat | None
    rating_status: DataStatus
    is_estimate: Literal[True]
    source: str = Field(min_length=1)
    retrieved_at: UtcDatetime
    booking_url: str | None
    booking_url_status: DataStatus
    within_budget: bool | None
    within_budget_status: DataStatus

    @model_validator(mode="after")
    def check_optional_values(self) -> Self:
        """Keep location, price, rating and budget comparison availability explicit."""
        for field_name in (
            "location", "estimated_price", "price_basis", "rating", "booking_url", "within_budget"
        ):
            _check_value_status(
                getattr(self, field_name), getattr(self, f"{field_name}_status"), field_name
            )
        _check_money_precision(self.estimated_price, "estimated_price")
        return self


class TransportationRecommendationsRead(_BudgetContractModel):
    """Independent flight/train results, provenance and travel-budget comparison."""

    trip_id: PositiveId
    methods: list[RecommendationTransportMode]
    status: DataStatus
    items: list[TransportationOptionRead]
    source: str = Field(min_length=1)
    retrieved_at: UtcDatetime
    reason: str | None
    budget: NonNegativeMoney | None
    budget_status: DataStatus
    currency: CurrencyCode

    @model_validator(mode="after")
    def check_budget_status(self) -> Self:
        """Report a missing travel budget as unavailable."""
        _check_value_status(self.budget, self.budget_status, "budget")
        if self.status == "available" and not self.items and self.reason is None:
            raise ValueError("empty available results need an explanation")
        if self.status == "unavailable" and self.items:
            raise ValueError("unavailable transportation data cannot contain options")
        return self


class AccommodationRecommendationsRead(_BudgetContractModel):
    """Independent hotel/homestay results and their accommodation-budget comparison."""

    trip_id: PositiveId
    status: DataStatus
    items: list[AccommodationOptionRead]
    source: str = Field(min_length=1)
    retrieved_at: UtcDatetime
    reason: str | None
    budget: NonNegativeMoney | None
    budget_status: DataStatus
    currency: CurrencyCode

    @model_validator(mode="after")
    def check_budget_status(self) -> Self:
        """Report a missing accommodation budget as unavailable."""
        _check_value_status(self.budget, self.budget_status, "budget")
        if self.status == "available" and not self.items and self.reason is None:
            raise ValueError("empty available results need an explanation")
        if self.status == "unavailable" and self.items:
            raise ValueError("unavailable accommodation data cannot contain options")
        return self
