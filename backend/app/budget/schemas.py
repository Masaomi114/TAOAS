"""Public request/response contracts for the budget API.

These schemas are the contract with the frontend and the itinerary module.
Changing or removing a field is a breaking change and needs team approval;
adding an optional field is allowed (see AGENTS.md rule 4).
"""

from datetime import datetime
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
