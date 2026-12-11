"""Public request/response contracts for the trips API."""

from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, FiniteFloat, StringConstraints, model_validator
from sqlmodel import Field, SQLModel

from app.core.contract_types import (
    CurrencyCode,
    NonNegativeMoney,
    PositiveId,
    UtcDatetime,
)
from app.trips.destinations import resolve_destination_timezone

END_BEFORE_START_MESSAGE = "end_date must not be before start_date"


class PingResponse(SQLModel):
    """Describe the module's ping response."""

    module: Literal["trips"] = "trips"
    status: Literal["ok"] = "ok"


class TripCreate(SQLModel):
    """Fields a client sends to create a trip; the owner comes from login."""

    origin: str = Field(min_length=1)
    destination: str = Field(min_length=1)
    start_date: date
    end_date: date
    travellers: int = Field(default=1, ge=1)
    budget: FiniteFloat = Field(ge=0)
    currency: str = Field(default="MYR", min_length=1)
    interests: list[str] = Field(default_factory=list)
    request_text: str | None = None

    @model_validator(mode="after")
    def check_dates(self) -> Self:
        """Reject a trip that ends before it starts."""
        if self.end_date < self.start_date:
            raise ValueError(END_BEFORE_START_MESSAGE)
        return self


class TripUpdate(SQLModel):
    """Fields a client may change with PATCH; omitted fields stay unchanged.

    When only one date is sent, the service checks it against the stored date.
    """

    origin: str | None = Field(default=None, min_length=1)
    destination: str | None = Field(default=None, min_length=1)
    start_date: date | None = None
    end_date: date | None = None
    travellers: int | None = Field(default=None, ge=1)
    budget: FiniteFloat | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, min_length=1)
    interests: list[str] | None = None
    request_text: str | None = None

    @model_validator(mode="after")
    def check_fields(self) -> Self:
        """Reject null for required fields and an end date before the start."""
        for field_name in self.model_fields_set:
            if field_name != "request_text" and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null")
        if (
            self.start_date is not None
            and self.end_date is not None
            and self.end_date < self.start_date
        ):
            raise ValueError(END_BEFORE_START_MESSAGE)
        return self


class TripRead(SQLModel):
    """Trip details returned to API clients and other modules."""

    id: int
    user_id: int
    origin: str
    destination: str
    start_date: date
    end_date: date
    travellers: int
    budget: float
    currency: str
    interests: list[str]
    request_text: str | None
    created_at: datetime
    updated_at: datetime


# v1 trip schemas.
MalaysiaTimezone = Literal["Asia/Kuala_Lumpur", "Asia/Kuching"]
TripName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class _TripContractModel(BaseModel):
    """Reject accidental or client-supplied private fields in target schemas."""

    model_config = ConfigDict(extra="forbid")


class TripContractCreate(_TripContractModel):
    """Create an owned Malaysian trip; resolve its timezone from the catalog."""

    origin: TripName
    destination: TripName
    start_date: date
    end_date: date
    travellers: int = Field(default=1, ge=1)
    budget: NonNegativeMoney
    currency: CurrencyCode = "MYR"
    interests: list[TripName] = Field(default_factory=list)
    request_text: str | None = None
    timezone: MalaysiaTimezone | None = Field(
        default=None,
        description="Omit or send null to resolve the destination's IANA "
        "timezone from the Malaysian destination catalog. An explicit value "
        "must agree with that catalog.",
    )

    @model_validator(mode="after")
    def check_contract_dates(self) -> Self:
        """Resolve supported destination timezone and validate the date range."""
        if self.end_date < self.start_date:
            raise ValueError(END_BEFORE_START_MESSAGE)
        catalog_timezone = resolve_destination_timezone(self.destination)
        if catalog_timezone is None:
            raise ValueError("destination is not in the supported Malaysian catalog")
        if self.timezone is not None and self.timezone != catalog_timezone:
            raise ValueError("timezone must match the destination catalog")
        self.timezone = catalog_timezone
        return self


class TripContractUpdate(_TripContractModel):
    """Patch only supplied fields; null clears only request_text."""

    origin: TripName | None = None
    destination: TripName | None = None
    start_date: date | None = None
    end_date: date | None = None
    travellers: int | None = Field(default=None, ge=1)
    budget: NonNegativeMoney | None = None
    currency: CurrencyCode | None = None
    interests: list[TripName] | None = None
    request_text: str | None = None
    timezone: MalaysiaTimezone | None = None

    @model_validator(mode="after")
    def check_contract_update(self) -> Self:
        """Keep omission distinct from null and validate any supplied dates."""
        for field_name in self.model_fields_set:
            if field_name != "request_text" and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null")
        if (
            self.start_date is not None
            and self.end_date is not None
            and self.end_date < self.start_date
        ):
            raise ValueError(END_BEFORE_START_MESSAGE)
        if self.destination is not None:
            catalog_timezone = resolve_destination_timezone(self.destination)
            if catalog_timezone is None:
                raise ValueError("destination is not in the supported Malaysian catalog")
            if self.timezone is not None and self.timezone != catalog_timezone:
                raise ValueError("timezone must match the destination catalog")
            self.timezone = catalog_timezone
        return self


class TripInputSnapshot(_TripContractModel):
    """Immutable public trip inputs stored with a module's derived result.

    Ownership is checked through get_trip_for_user before creating a snapshot.
    The snapshot intentionally contains no account or private database fields.
    """

    id: PositiveId
    origin: TripName
    destination: TripName
    start_date: date
    end_date: date
    travellers: int = Field(ge=1)
    budget: NonNegativeMoney
    currency: CurrencyCode
    interests: list[TripName]
    request_text: str | None
    timezone: MalaysiaTimezone
    updated_at: UtcDatetime

    @model_validator(mode="after")
    def check_snapshot_dates(self) -> Self:
        """A saved input must describe a valid date interval."""
        if self.end_date < self.start_date:
            raise ValueError(END_BEFORE_START_MESSAGE)
        if resolve_destination_timezone(self.destination) is None:
            raise ValueError("destination is not in the supported Malaysian catalog")
        return self


class TripContractRead(TripInputSnapshot):
    """Owned trip response with the resolved timezone and UTC timestamps."""

    user_id: PositiveId
    created_at: UtcDatetime
