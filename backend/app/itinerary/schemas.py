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
    "overlap",
    "insufficient_travel_time",
    "too_many_activities",
    "outside_opening_hours",
    "outside_day_window",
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
    visit_duration_min: int | None = Field(
        default=None,
        ge=15,
        le=720,
        description="Updated stay duration in minutes for this visit.",
        examples=[90],
    )
    priority: Priority | None = Field(
        default=None,
        description="Updated priority for this visit.",
        examples=["high"],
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
    lat: float | None = Field(default=None, ge=-90, le=90, description="Latitude.", examples=[5.4247])
    lng: float | None = Field(default=None, ge=-180, le=180, description="Longitude.", examples=[100.2690])
    coordinates_status: Literal["available", "unavailable"] = Field(
        default="available",
        description='"unavailable" when a custom place has no known coordinates.',
        examples=["available", "unavailable"],
    )
    is_custom: bool = Field(
        default=False,
        description="True when created by the traveller as a custom place.",
        examples=[False],
    )
    custom_place_id: int | None = Field(
        default=None,
        ge=1,
        description="Database ID of the trip custom place when is_custom is true.",
        examples=[None],
    )
    notes: str | None = Field(
        default=None,
        description="Optional traveller note for a custom place.",
        examples=[None],
    )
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


# v1 itinerary snapshot schemas.
from typing import Annotated, Self

from pydantic import ConfigDict, StringConstraints, field_validator, model_validator

from app.core.contract_types import PositiveId, UtcDatetime
from app.trips.schemas import MalaysiaTimezone, TripInputSnapshot

SnapshotText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class _SnapshotSchema(BaseModel):
    """Reject misspelled fields in the separate target contract."""

    model_config = ConfigDict(extra="forbid")


def _require_local_time(value: datetime.time) -> datetime.time:
    """Keep wall-clock times separate from UTC timestamps, using whole seconds."""
    if value.tzinfo is not None:
        raise ValueError("local time must not contain a UTC offset")
    if value.microsecond:
        raise ValueError("local time must use whole seconds")
    return value


class SnapshotAttractionChoice(_SnapshotSchema):
    """A catalog attraction selected for a target itinerary."""

    attraction_id: SnapshotText
    user_priority: int | None = Field(default=None, ge=1, le=3)


TravelMode = Literal["driving", "walking", "cycling", "transit"]
# What the generator does with chosen attractions that do not fit the days:
# "keep" places them anyway and reports conflicts (the default);
# "unschedule" leaves the lowest-priority ones out and lists them.
OverflowMode = Literal["keep", "unschedule"]
# How a version was made: by the generator, by a single-item edit, or by an
# atomic board/schedule edit (drag-and-drop reorder, batch reflow, undo/redo).
ChangeKind = Literal[
    "generated", "item_updated", "item_added", "item_removed", "schedule_updated"
]


class ItineraryGenerationInput(_SnapshotSchema):
    """Preserve original generation choices with the resulting snapshot."""

    attractions: list[SnapshotAttractionChoice]
    preserve_locked: Literal[True] = True
    day_start_time: datetime.time = Field(
        default=datetime.time(9, 0),
        description="Optional. Earliest local start time the generator plans each day.",
        examples=["09:00:00"],
    )
    day_end_time: datetime.time = Field(
        default=datetime.time(18, 0),
        description="Optional. Latest local end time the generator plans each day; "
        "it must be later than day_start_time.",
        examples=["18:00:00"],
    )
    travel_mode: TravelMode = Field(
        default="driving",
        description="Optional. How the traveller moves between attractions. A mode "
        'the route provider does not support makes travel times "unavailable".',
        examples=["driving"],
    )
    overflow: OverflowMode = Field(
        default="keep",
        description='Optional. "keep" (default) schedules every chosen attraction and '
        'reports conflicts when the days are too full. "unschedule" places as many as '
        "fit (at most 4 a day, inside the day window and known opening hours), highest "
        "priority first, and returns the chosen attractions that did not fit in "
        "ItinerarySnapshot.unscheduled. Locked activities are always kept.",
        examples=["keep"],
    )

    @field_validator("day_start_time", "day_end_time")
    @classmethod
    def check_day_window_time(cls, value: datetime.time) -> datetime.time:
        """The planning window uses the destination's local wall clock."""
        return _require_local_time(value)

    @model_validator(mode="after")
    def check_distinct_choices(self) -> Self:
        """A duplicate catalog ID is ambiguous rather than a second visit."""
        ids = [choice.attraction_id for choice in self.attractions]
        if len(ids) != len(set(ids)):
            raise ValueError("attractions must not contain duplicate IDs")
        if self.day_end_time <= self.day_start_time:
            raise ValueError("day_end_time must be later than day_start_time")
        return self


class GenerateSnapshotRequest(ItineraryGenerationInput):
    """Generate with compare-and-swap: zero expects no saved version yet."""

    trip_id: PositiveId
    expected_version: int = Field(ge=0)


class ReplanSnapshotRequest(ItineraryGenerationInput):
    """Explicitly release incompatible locked visits and plan the updated trip."""

    expected_version: int = Field(ge=1)
    expected_trip_updated_at: datetime.datetime = Field(
        description="The current trip updated_at timestamp confirmed by the user."
    )
    release_item_ids: list[PositiveId] = Field(
        min_length=1,
        description="Exact set of incompatible locked item_ids the user agreed to release.",
    )

    @model_validator(mode="after")
    def check_unique_release_ids(self) -> Self:
        """Duplicate IDs in release_item_ids are rejected as malformed requests."""
        if len(self.release_item_ids) != len(set(self.release_item_ids)):
            raise ValueError("release_item_ids must not contain duplicate IDs")
        return self


class ItemSnapshotUpdate(_SnapshotSchema):
    """Edit the current snapshot; explicit null keeps the existing field."""

    expected_version: int = Field(ge=1)
    day: datetime.date | None = None
    start_time: datetime.time | None = None
    locked: bool | None = None
    visit_duration_min: int | None = Field(
        default=None,
        ge=15,
        le=720,
        description="Optional. Adjust how many minutes this visit lasts (15..720).",
    )
    priority: Priority | None = Field(
        default=None,
        description="Optional. Update the priority of this scheduled visit.",
    )

    @field_validator("start_time")
    @classmethod
    def check_start_time(cls, value: datetime.time | None) -> datetime.time | None:
        """An edit carries local time without an offset."""
        return _require_local_time(value) if value is not None else None


class ItemSnapshotCreate(_SnapshotSchema):
    """Add one catalog or custom place to the snapshot as a locked visit.

    Without day the service picks the best free slot on any trip day; with
    day only, the best slot on that day. start_time needs a day.
    expected_version=0 bootstraps Version 1 on a trip with no itinerary yet.
    """

    expected_version: int = Field(ge=0)
    attraction_id: SnapshotText
    day: datetime.date | None = None
    start_time: datetime.time | None = None
    user_priority: int | None = Field(default=None, ge=1, le=3)
    visit_duration_min: int | None = Field(
        default=None,
        ge=15,
        le=720,
        description="Optional. Override typical stay length in minutes for this visit.",
    )

    @field_validator("start_time")
    @classmethod
    def check_start_time(cls, value: datetime.time | None) -> datetime.time | None:
        """A new visit carries local time without an offset."""
        return _require_local_time(value) if value is not None else None

    @model_validator(mode="after")
    def check_start_time_has_day(self) -> Self:
        """A start time alone does not say which day it is on."""
        if self.start_time is not None and self.day is None:
            raise ValueError("start_time needs a day")
        return self


class ScheduleItemInput(_SnapshotSchema):
    """One scheduled visit inside an atomic full-schedule save/reorder request."""

    item_id: PositiveId | None = Field(
        default=None,
        description="Existing logical item_id to keep; null allocates a new item_id.",
    )
    attraction_id: SnapshotText = Field(
        description="Catalog attraction_id or 'custom-{id}' belonging to this trip."
    )
    start_time: datetime.time | None = Field(
        default=None,
        description="Explicit local start time; may be omitted on auto_reflow_days.",
    )
    visit_duration_min: int | None = Field(
        default=None,
        ge=15,
        le=720,
        description="Optional stay duration in minutes (15..720).",
    )
    priority: Priority | None = Field(
        default=None,
        description="Visit priority; defaults from trip preferences when omitted on new items.",
    )
    locked: bool = Field(
        default=False,
        description="Whether future automatic generations keep this visit fixed.",
    )

    @field_validator("start_time")
    @classmethod
    def check_start_time(cls, value: datetime.time | None) -> datetime.time | None:
        """Scheduled visits carry local wall-clock time without UTC offsets."""
        return _require_local_time(value) if value is not None else None


class ScheduleDayInput(_SnapshotSchema):
    """Target ordered sequence of visits for one trip date."""

    date: datetime.date
    items: list[ScheduleItemInput]


class ScheduleSaveRequest(_SnapshotSchema):
    """Atomically save a reordered or batch-edited schedule as a single new version."""

    expected_version: int = Field(
        ge=0,
        description="Current saved version (or 0 to bootstrap Version 1 on an empty trip).",
    )
    days: list[ScheduleDayInput]
    auto_reflow_days: list[datetime.date] = Field(
        default_factory=list,
        description="Dates whose visits should be chronologically auto-reflowed in list order.",
    )
    moved_item_ids: list[PositiveId] = Field(
        default_factory=list,
        description="Existing item_ids actively dragged/moved by the user so locked ones move too.",
    )

    @model_validator(mode="after")
    def check_unique_item_ids_and_dates(self) -> Self:
        """An existing logical item_id can appear at most once across all days."""
        seen_dates = [day.date for day in self.days]
        if len(seen_dates) != len(set(seen_dates)):
            raise ValueError("days must not contain duplicate dates")
        existing_ids = [
            item.item_id
            for day in self.days
            for item in day.items
            if item.item_id is not None
        ]
        if len(existing_ids) != len(set(existing_ids)):
            raise ValueError("item_id values must be unique across the schedule")
        return self


class OpeningHoursSnapshot(_SnapshotSchema):
    """One supported same-day local opening window."""

    open_time: datetime.time
    close_time: datetime.time

    @field_validator("open_time", "close_time")
    @classmethod
    def check_local_time(cls, value: datetime.time) -> datetime.time:
        """Opening hours use the destination's local wall clock."""
        return _require_local_time(value)

    @model_validator(mode="after")
    def check_same_day_window(self) -> Self:
        """Do not silently reinterpret an overnight opening window."""
        if self.close_time <= self.open_time:
            raise ValueError("opening hours must end after opening on the same day")
        return self


class DurationEstimate(_SnapshotSchema):
    """An explicitly sourced travel or visit-duration estimate."""

    minutes: int = Field(ge=0)
    is_estimate: Literal[True] = True
    source: SnapshotText
    retrieved_at: UtcDatetime


class AttractionSnapshot(_SnapshotSchema):
    """Catalog or custom-place information frozen at generation, with provenance."""

    attraction_id: SnapshotText
    name: SnapshotText
    type: AttractionType
    lat: float | None = Field(default=None, ge=-90, le=90, allow_inf_nan=False)
    lng: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)
    coordinates_status: Literal["available", "unavailable"] = "available"
    is_custom: bool = False
    custom_place_id: PositiveId | None = None
    notes: str | None = None
    opening_hours: OpeningHoursSnapshot | None
    opening_hours_status: Literal["available", "unavailable"]
    visit_duration_min: int = Field(gt=0)
    source: SnapshotText
    retrieved_at: UtcDatetime
    visit_duration_estimate: DurationEstimate

    @model_validator(mode="after")
    def check_availability_and_duration(self) -> Self:
        """Missing hours/coords stay null and a duration has only one numeric value."""
        if (self.opening_hours is not None) != (
            self.opening_hours_status == "available"
        ):
            raise ValueError("opening_hours and opening_hours_status must agree")
        if self.visit_duration_estimate.minutes != self.visit_duration_min:
            raise ValueError("visit duration and its estimate must agree")
        has_both_coords = self.lat is not None and self.lng is not None
        has_no_coords = self.lat is None and self.lng is None
        if not (has_both_coords or has_no_coords):
            raise ValueError("lat and lng must both be provided or both be null")
        if has_both_coords != (self.coordinates_status == "available"):
            raise ValueError("coordinates and coordinates_status must agree")
        if not self.is_custom and self.coordinates_status != "available":
            raise ValueError("catalog attractions require available coordinates")
        return self


class ReminderNote(_SnapshotSchema):
    """One reminder with where it comes from."""

    text: SnapshotText
    source: SnapshotText = Field(
        description="M3's own guidance for this kind of place, or the OpenStreetMap tag the fact comes from."
    )


class ItineraryItemSnapshot(_SnapshotSchema):
    """A stable logical activity in one immutable version."""

    item_id: PositiveId
    attraction: AttractionSnapshot
    start_time: datetime.time
    end_time: datetime.time
    travel_time_from_previous_min: int | None = Field(ge=0)
    travel_time_status: Literal["available", "unavailable", "not_applicable"]
    travel_time_source: SnapshotText | None
    priority: Priority
    locked: bool
    reminders: list[str]
    travel_time_estimate: DurationEstimate | None
    reminder_notes: list[ReminderNote] = Field(
        default_factory=list,
        description="Optional. The same reminders as `reminders`, in the same order, each with its source.",
    )

    @field_validator("start_time", "end_time")
    @classmethod
    def check_local_time(cls, value: datetime.time) -> datetime.time:
        """Activities carry local times, never UTC-offset-only times."""
        return _require_local_time(value)

    @model_validator(mode="after")
    def check_times_and_provenance(self) -> Self:
        """Reject midnight clipping, inconsistent routes, and lost reminders."""
        if self.end_time <= self.start_time:
            raise ValueError("activity must end after its start on the same day")
        start = datetime.datetime.combine(datetime.date.min, self.start_time)
        end = datetime.datetime.combine(datetime.date.min, self.end_time)
        expected_duration = datetime.timedelta(minutes=self.attraction.visit_duration_min)
        if end - start != expected_duration:
            raise ValueError("activity times must preserve the visit duration")
        if self.travel_time_status == "available":
            if (
                self.travel_time_from_previous_min is None
                or self.travel_time_source is None
                or self.travel_time_estimate is None
            ):
                raise ValueError("available travel requires minutes and provenance")
            if (
                self.travel_time_estimate.minutes != self.travel_time_from_previous_min
                or self.travel_time_estimate.source != self.travel_time_source
            ):
                raise ValueError("travel values and their provenance must agree")
        elif any(
            value is not None
            for value in (
                self.travel_time_from_previous_min,
                self.travel_time_source,
                self.travel_time_estimate,
            )
        ):
            raise ValueError("unavailable or inapplicable travel must have null values")
        if self.attraction.type in {"historical", "protected_area", "wildlife"}:
            if not any(reminder.strip() for reminder in self.reminders):
                raise ValueError("sensitive attractions require travel reminders")
        if self.reminder_notes and [note.text for note in self.reminder_notes] != self.reminders:
            raise ValueError("reminder_notes must repeat the reminders in the same order")
        return self


class ItineraryDaySnapshot(_SnapshotSchema):
    """A local date with chronologically ordered activities."""

    date: datetime.date
    items: list[ItineraryItemSnapshot]

    @model_validator(mode="after")
    def check_order_and_first_route(self) -> Self:
        """The first activity has no preceding route; later ones do."""
        ordering = [(item.start_time, item.item_id) for item in self.items]
        if ordering != sorted(ordering):
            raise ValueError("items must be sorted by start_time and item_id")
        for index, item in enumerate(self.items):
            if (item.travel_time_status == "not_applicable") != (index == 0):
                raise ValueError("only the first item has inapplicable travel time")
        return self


class UnscheduledAttraction(_SnapshotSchema):
    """A chosen attraction that the generator left out (overflow "unschedule")."""

    attraction: AttractionSnapshot
    priority: Priority
    reason: Literal["no_room"] = Field(
        description="Why it was left out. no_room: no day had a free slot inside the "
        "day window, the known opening hours and the 4-activities-a-day limit."
    )
    message: SnapshotText = Field(description="A sentence for the traveller.")


class ItinerarySnapshot(_SnapshotSchema):
    """Versioned itinerary with local times and an input snapshot."""

    trip_id: PositiveId
    version: int = Field(ge=1)
    days: list[ItineraryDaySnapshot]
    conflicts: list[Conflict]
    generated_at: UtcDatetime
    timezone: MalaysiaTimezone
    input_snapshot: TripInputSnapshot
    generation_input: ItineraryGenerationInput
    is_stale: bool
    unscheduled: list[UnscheduledAttraction] = Field(
        default_factory=list,
        description="Optional. Chosen attractions left out of this version because they "
        'did not fit (only with overflow "unschedule"); empty otherwise. Edits keep '
        "the list of the version they start from.",
    )
    change_kind: ChangeKind = Field(
        default="generated",
        description='Optional. How this version was made: "generated" by POST /generate, '
        'or one manual edit: "item_updated" (PATCH), "item_added" (POST items) or '
        '"item_removed" (DELETE items).',
    )

    @model_validator(mode="after")
    def check_snapshot_identity_and_dates(self) -> Self:
        """Verify trip identity, local date coverage, and stable-ID uniqueness."""
        if self.trip_id != self.input_snapshot.id:
            raise ValueError("trip_id must match the input snapshot")
        if self.timezone != self.input_snapshot.timezone:
            raise ValueError("timezone must match the input snapshot")
        day_count = (
            self.input_snapshot.end_date - self.input_snapshot.start_date
        ).days + 1
        expected_dates = [
            self.input_snapshot.start_date + datetime.timedelta(days=offset)
            for offset in range(day_count)
        ]
        if [day.date for day in self.days] != expected_dates:
            raise ValueError("days must cover the input dates exactly and in order")
        ids = [item.item_id for day in self.days for item in day.items]
        if len(ids) != len(set(ids)):
            raise ValueError("logical item IDs must be unique within a version")
        known_ids = set(ids)
        for conflict in self.conflicts:
            if not conflict.item_ids or not set(conflict.item_ids).issubset(known_ids):
                raise ValueError("conflicts must reference items in this version")
        left_out = [entry.attraction.attraction_id for entry in self.unscheduled]
        if len(left_out) != len(set(left_out)):
            raise ValueError("unscheduled attractions must be unique")
        scheduled = {item.attraction.attraction_id for day in self.days for item in day.items}
        if scheduled & set(left_out):
            raise ValueError("an unscheduled attraction must not also be scheduled")
        return self


class ItineraryVersionSummary(_SnapshotSchema):
    """List a saved version without returning every activity."""

    trip_id: PositiveId
    version: int = Field(ge=1)
    generated_at: UtcDatetime
    is_current: bool
    change_kind: ChangeKind = Field(
        default="generated", description="Optional. How this version was made."
    )


class _SnapshotPage(_SnapshotSchema):
    """Enforce cursor consistency for target cursor pages."""

    next_cursor: SnapshotText | None
    has_more: bool

    @model_validator(mode="after")
    def check_cursor(self) -> Self:
        """A next-page cursor is present exactly when another page exists."""
        if self.has_more != (self.next_cursor is not None):
            raise ValueError("next_cursor and has_more must agree")
        return self


class ItineraryVersionPage(_SnapshotPage):
    """A bounded descending list of immutable versions."""

    items: list[ItineraryVersionSummary] = Field(max_length=100)

    @model_validator(mode="after")
    def check_versions(self) -> Self:
        """Keep one trip, unique descending versions, and one current flag."""
        versions = [item.version for item in self.items]
        if versions != sorted(set(versions), reverse=True):
            raise ValueError("versions must be unique and descending")
        if len({item.trip_id for item in self.items}) > 1:
            raise ValueError("version page must belong to one trip")
        if sum(item.is_current for item in self.items) > 1:
            raise ValueError("only one version can be current")
        return self


class AttractionPage(_SnapshotPage):
    """A bounded page of catalog attractions for an authorized trip."""

    items: list[AttractionSnapshot] = Field(max_length=100)

    @model_validator(mode="after")
    def check_attraction_ids(self) -> Self:
        """A page cannot repeat a catalog attraction."""
        ids = [item.attraction_id for item in self.items]
        if len(ids) != len(set(ids)):
            raise ValueError("attraction IDs must be unique in a page")
        return self


class ItemReference(_SnapshotSchema):
    """Resolve a journal's optional activity ID within its authorized trip."""

    item_id: PositiveId | None
    version: int | None = Field(ge=1)
    day: datetime.date | None
    status: Literal["current", "historical", "missing", "unlinked"]

    @model_validator(mode="after")
    def check_reference_state(self) -> Self:
        """Missing links keep the ID; unlinked entries have no ID at all."""
        if self.status == "unlinked":
            if any(value is not None for value in (self.item_id, self.version, self.day)):
                raise ValueError("unlinked reference must have all-null fields")
        elif self.status == "missing":
            if self.item_id is None or self.version is not None or self.day is not None:
                raise ValueError("missing reference keeps only the item ID")
        elif any(value is None for value in (self.item_id, self.version, self.day)):
            raise ValueError("resolved reference requires item ID, version, and day")
        return self


# ---------- Custom places (trip-scoped traveller places) ----------


class CustomPlaceCreate(_SnapshotSchema):
    """Create a reusable custom place for one trip; only name is required."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    type: AttractionType = "other"
    visit_duration_min: int = Field(default=60, ge=15, le=720)
    opening_hours: OpeningHoursSnapshot | None = None
    lat: float | None = Field(default=None, ge=-90, le=90, allow_inf_nan=False)
    lng: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)
    coord_source: SnapshotText | None = None
    notes: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None

    @model_validator(mode="after")
    def check_coordinate_pair(self) -> Self:
        """Coordinates must be a complete (lat, lng) pair or completely omitted."""
        if (self.lat is None) != (self.lng is None):
            raise ValueError("lat and lng must both be provided or both be null")
        return self


class CustomPlaceUpdate(_SnapshotSchema):
    """Partial update to a trip's custom place; syncs active occurrences when present."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] | None = None
    type: AttractionType | None = None
    visit_duration_min: int | None = Field(default=None, ge=15, le=720)
    opening_hours: OpeningHoursSnapshot | None = None
    clear_opening_hours: bool = False
    lat: float | None = Field(default=None, ge=-90, le=90, allow_inf_nan=False)
    lng: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)
    clear_coordinates: bool = False
    coord_source: SnapshotText | None = None
    notes: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    clear_notes: bool = False
    expected_version: int | None = Field(
        default=None,
        ge=1,
        description="Optional current itinerary version when syncing scheduled occurrences.",
    )

    @model_validator(mode="after")
    def check_coordinate_pair(self) -> Self:
        """Coordinates must be updated as a pair."""
        if (self.lat is None) != (self.lng is None):
            raise ValueError("lat and lng must both be provided or both be null")
        if self.clear_coordinates and self.lat is not None:
            raise ValueError("cannot set coordinates and clear_coordinates together")
        if self.clear_opening_hours and self.opening_hours is not None:
            raise ValueError("cannot set opening_hours and clear_opening_hours together")
        return self


class CustomPlaceRead(_SnapshotSchema):
    """A saved custom place belonging to one trip."""

    id: PositiveId
    trip_id: PositiveId
    attraction: AttractionSnapshot
    created_at: UtcDatetime
    updated_at: UtcDatetime


class CustomPlaceMutationResponse(_SnapshotSchema):
    """Updated custom place plus the refreshed itinerary when active stops were synced."""

    custom_place: CustomPlaceRead
    itinerary: ItinerarySnapshot | None = None


class CustomPlaceGeocodeRequest(_SnapshotSchema):
    """Look up coordinates for a custom place name within the trip's destination."""

    query: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class CustomPlaceGeocodeResponse(_SnapshotSchema):
    """Honest geocoding lookup result; unavailable when no match or provider fails."""

    coordinates_status: Literal["available", "unavailable"]
    matched_name: str | None = None
    lat: float | None = Field(default=None, ge=-90, le=90, allow_inf_nan=False)
    lng: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)
    source: str | None = None
    retrieved_at: UtcDatetime | None = None

    @model_validator(mode="after")
    def check_geocode_consistency(self) -> Self:
        """Available results carry coordinates and provenance; unavailable carries nulls."""
        if self.coordinates_status == "available":
            if any(
                value is None
                for value in (self.lat, self.lng, self.source, self.retrieved_at)
            ):
                raise ValueError("available geocode result requires lat, lng, source, retrieved_at")
        elif any(
            value is not None
            for value in (self.lat, self.lng, self.source, self.retrieved_at)
        ):
            raise ValueError("unavailable geocode result must keep coordinates and provenance null")
        return self
