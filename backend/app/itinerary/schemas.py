"""Public request/response contracts for the itinerary API.

These schemas are the contract with the frontend and the journal module.
Changing or removing a field is a breaking change and needs team approval;
adding an optional field is allowed (see AGENTS.md rule 4).
"""

import datetime
from typing import Literal

from pydantic import BaseModel, Field
from sqlmodel import SQLModel

AttractionType = Literal[
    "cultural", "historical", "natural", "protected_area", "wildlife", "market", "other"
]
Priority = Literal["high", "medium", "low"]
ConflictType = Literal[
    "overlap", "insufficient_travel_time", "too_many_activities", "outside_opening_hours"
]

# Example objects reused in the OpenAPI documentation below.
ATTRACTION_EXAMPLE = {
    "attraction_id": "attr-old-town",
    "name": "Penang Old Town Heritage Walk",
    "type": "historical",
    "lat": 5.4141,
    "lng": 100.3288,
    "opening_hours": {"open_time": "09:00:00", "close_time": "18:00:00"},
    "opening_hours_status": "available",
    "visit_duration_min": 120,
}
ITEM_EXAMPLE = {
    "item_id": 1,
    "attraction": ATTRACTION_EXAMPLE,
    "start_time": "09:00:00",
    "end_time": "11:00:00",
    "travel_time_from_previous_min": None,
    "travel_time_status": "not_applicable",
    "travel_time_source": None,
    "priority": "high",
    "locked": False,
    "reminders": [
        "Do not touch, climb on, or write on historical structures.",
        "Take your rubbish with you.",
    ],
}
DAY_EXAMPLE = {"date": "2026-12-01", "items": [ITEM_EXAMPLE]}
CONFLICT_EXAMPLE = {
    "type": "insufficient_travel_time",
    "item_ids": [2, 3],
    "message": "Only 0 min to travel from Penang National Park Trail to "
    "Penang State Museum; about 40 min needed.",
}


class PingResponse(SQLModel):
    """Describe the module's ping response."""

    module: Literal["itinerary"] = "itinerary"
    status: Literal["ok"] = "ok"


# ---------- Requests ----------


class AttractionChoice(BaseModel):
    """An attraction the user wants to visit."""

    attraction_id: str = Field(
        min_length=1, description="ID of the attraction.", examples=["attr-penang-hill"]
    )
    user_priority: int | None = Field(
        default=None,
        ge=1,
        le=3,
        description="1 = must see (high), 2 = medium, 3 = nice to have (low). "
        "Omit to let the service decide.",
        examples=[1],
    )


class GenerateRequest(BaseModel):
    """Create an itinerary from the chosen attractions."""

    trip_id: int = Field(description="ID of the trip.", examples=[1])
    attractions: list[AttractionChoice] = Field(
        description="Attractions to schedule; may be empty to let the "
        "service choose.",
        examples=[[{"attraction_id": "attr-penang-hill", "user_priority": 1}]],
    )


class ItemUpdate(BaseModel):
    """Changes to one itinerary item; omitted fields stay unchanged."""

    day: datetime.date | None = Field(
        default=None,
        description="Move the item to this date; must be within the trip "
        "dates, otherwise 422.",
        examples=["2026-12-02"],
    )
    start_time: datetime.time | None = Field(
        default=None,
        description="New start time; end_time moves so the visit length "
        "stays the same.",
        examples=["10:00:00"],
    )
    locked: bool | None = Field(
        default=None,
        description="True stops the generator from moving this item.",
        examples=[True],
    )


# ---------- Itinerary ----------


class OpeningHours(BaseModel):
    """Daily opening hours of an attraction."""

    open_time: datetime.time = Field(description="Opening time.", examples=["09:00:00"])
    close_time: datetime.time = Field(description="Closing time.", examples=["17:00:00"])


class Attraction(BaseModel):
    """A place to visit."""

    attraction_id: str = Field(
        description="ID of the attraction.", examples=["attr-penang-hill"]
    )
    name: str = Field(description="Attraction name.", examples=["Penang Hill"])
    type: AttractionType = Field(description="Kind of attraction.", examples=["natural"])
    lat: float = Field(ge=-90, le=90, description="Latitude.", examples=[5.4247])
    lng: float = Field(ge=-180, le=180, description="Longitude.", examples=[100.2690])
    opening_hours: OpeningHours | None = Field(
        description="Opening hours; null when unknown (see opening_hours_status).",
        examples=[{"open_time": "09:00:00", "close_time": "17:00:00"}, None],
    )
    opening_hours_status: Literal["available", "unavailable"] = Field(
        default="available",
        description='"unavailable" when the opening hours could not be '
        "retrieved; opening_hours is then null.",
        examples=["available", "unavailable"],
    )
    visit_duration_min: int = Field(
        gt=0, description="Typical visit length in minutes.", examples=[120]
    )


class ItineraryItem(BaseModel):
    """One scheduled visit."""

    item_id: int = Field(description="ID of this item in the itinerary.", examples=[1])
    attraction: Attraction = Field(
        description="The place being visited.", examples=[ATTRACTION_EXAMPLE]
    )
    start_time: datetime.time = Field(description="Visit start time.", examples=["09:00:00"])
    end_time: datetime.time = Field(description="Visit end time.", examples=["11:00:00"])
    travel_time_from_previous_min: int | None = Field(
        ge=0,
        description="Estimated minutes of travel from the previous item; null "
        "for the first item of a day or when the estimate is unavailable.",
        examples=[25, None],
    )
    travel_time_status: Literal["available", "unavailable", "not_applicable"] = Field(
        default="available",
        description='"not_applicable" for the first item of a day; '
        '"unavailable" when no route estimate could be retrieved.',
        examples=["available", "unavailable", "not_applicable"],
    )
    travel_time_source: str | None = Field(
        default=None,
        description="Where the travel-time estimate came from (travel times "
        "are always estimates); null when there is no estimate.",
        examples=["OpenRouteService", None],
    )
    priority: Priority = Field(description="How important the visit is.", examples=["high"])
    locked: bool = Field(
        description="True when the user fixed this item in place.", examples=[False]
    )
    reminders: list[str] = Field(
        description="Responsible-travel reminders for this place; may be empty.",
        examples=[["Keep a safe distance from wildlife and do not feed animals."]],
    )


class ItineraryDay(BaseModel):
    """All items planned for one date."""

    # datetime.date is written in full because this field is named "date".
    date: datetime.date = Field(description="The date of this day.", examples=["2026-12-01"])
    items: list[ItineraryItem] = Field(
        description="Items sorted by start_time; may be empty.",
        examples=[[ITEM_EXAMPLE]],
    )


class Conflict(BaseModel):
    """A problem in the schedule that the user should fix."""

    type: ConflictType = Field(description="Kind of problem.", examples=["overlap"])
    item_ids: list[int] = Field(
        description="IDs of the items involved.", examples=[[1, 2]]
    )
    message: str = Field(
        description="Human-readable explanation.",
        examples=["Not enough time to travel from Penang Hill to Kek Lok Si Temple."],
    )


class Itinerary(BaseModel):
    """A day-by-day plan for a trip."""

    trip_id: int = Field(description="ID of the trip.", examples=[1])
    version: int = Field(
        ge=1, description="Increases by 1 every time the itinerary changes.", examples=[1]
    )
    days: list[ItineraryDay] = Field(
        description="One entry per date from start_date to end_date, in order.",
        examples=[[DAY_EXAMPLE]],
    )
    conflicts: list[Conflict] = Field(
        description="Problems found in the schedule; empty when there are none.",
        examples=[[CONFLICT_EXAMPLE]],
    )
    generated_at: datetime.datetime = Field(
        description="When this version was created.", examples=["2026-10-29T08:00:00Z"]
    )
