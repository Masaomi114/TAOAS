"""Public request/response contracts for the trips API."""

from datetime import date, datetime
from typing import Literal, Self

from pydantic import FiniteFloat, model_validator
from sqlmodel import Field, SQLModel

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
