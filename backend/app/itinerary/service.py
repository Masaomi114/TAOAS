"""Business logic for the itinerary module (Module 3).

The router checks login and trip ownership (app.trips.service.get_trip_for_user)
and then calls the functions here. Every saved itinerary version is immutable;
a new generation or an effective edit always creates the next version.

Public functions for other modules (see contracts/v1/itinerary.md):
get_itinerary(), get_itinerary_version(), resolve_item_reference() and
list_destination_attractions(), plus the older helpers find_conflicts() and
refresh_travel_times().
Everything else is used by this module's router only.
"""

import base64
import binascii
import hashlib
import json
from collections.abc import Callable
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.integrations.base import ExternalServiceError
from app.integrations.registry import get_geocoding_provider, get_route_provider
from app.itinerary import catalog
from app.itinerary.models import (
    ActivityRecord,
    CustomPlaceRecord,
    ItineraryRecord,
    VersionItemRecord,
    VersionRecord,
)
from app.itinerary.preferences import load_preference_profile, priority_for
from app.itinerary.reminders import notes_from_saved, reminders_for
from app.itinerary.routing import RouteLookup, TravelEstimate
from app.itinerary.scheduler import (
    ALGORITHM_VERSION,
    LAST_SECOND_OF_DAY,
    MAX_ITEMS_PER_DAY,
    PRIORITY_ORDER,
    Choice,
    DayWindow,
    PlannedItem,
    apply_travel_times,
    place_choices,
    reflow_day_sequence,
)
from app.itinerary.schemas import (
    AttractionPage,
    AttractionSnapshot,
    ChangeKind,
    Conflict,
    CustomPlaceCreate,
    CustomPlaceGeocodeRequest,
    CustomPlaceGeocodeResponse,
    CustomPlaceMutationResponse,
    CustomPlaceRead,
    CustomPlaceUpdate,
    DurationEstimate,
    GenerateSnapshotRequest,
    ItemReference,
    ItemSnapshotCreate,
    ItemSnapshotUpdate,
    ItineraryDaySnapshot,
    ItineraryGenerationInput,
    ItineraryItemSnapshot,
    ItinerarySnapshot,
    ItineraryVersionPage,
    ItineraryVersionSummary,
    OpeningHoursSnapshot,
    PingResponse,
    ReplanSnapshotRequest,
    ScheduleSaveRequest,
    UnscheduledAttraction,
)
from app.trips.schemas import TripInputSnapshot, TripRead

# When the request names no attractions, pick at most this many per trip day.
AUTO_PICK_PER_DAY = 3

CUSTOM_PLACE_PREFIX = "custom-"
CUSTOM_PLACE_SOURCE = "Traveller custom place"
CUSTOM_DURATION_SOURCE = "Traveller custom duration"
USER_DURATION_SOURCE = "User-adjusted visit duration"
USER_COORD_SOURCE = "User-entered coordinates"


# ---------- Errors the router turns into HTTP responses ----------


class ItineraryNotFoundError(LookupError):
    """The trip has no saved itinerary yet (HTTP 404 "Itinerary not found")."""


class ItemNotFoundError(LookupError):
    """The current version has no such item (HTTP 404 "Itinerary item not found")."""


class VersionConflictError(Exception):
    """expected_version is not the current version (HTTP 409)."""


class LockedItemsConflictError(Exception):
    """Locked items cannot all be kept in the new trip dates (HTTP 409)."""


class TripChangedError(Exception):
    """The trip changed after the current version was made (HTTP 409)."""


class UnknownAttractionError(ValueError):
    """A requested attraction is not in the destination's catalog (HTTP 422)."""

    def __init__(self, index: int, attraction_id: str) -> None:
        super().__init__(f"{attraction_id} is not in this destination's attraction catalog")
        self.index = index


class InvalidItemChangeError(ValueError):
    """A PATCH value is not allowed, e.g. a day outside the trip (HTTP 422)."""

    def __init__(self, field_name: str, message: str) -> None:
        super().__init__(message)
        self.field_name = field_name


class AttractionAlreadyPlannedError(Exception):
    """The attraction is already a visit of the current version (HTTP 409)."""


class InvalidCursorError(ValueError):
    """A pagination cursor is malformed or belongs to another query (HTTP 422)."""


class CustomPlaceNotFoundError(LookupError):
    """The trip has no custom place with this ID (HTTP 404 "Custom place not found")."""


# ---------- Small helpers ----------


def utc_now() -> datetime:
    """Return the current UTC time."""
    return datetime.now(timezone.utc)


def as_utc(value: datetime) -> datetime:
    """Database timestamps are stored as naive UTC; mark them as UTC explicitly."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def get_ping() -> PingResponse:
    """Return this module's availability response."""
    return PingResponse()


def list_destination_attractions(destination: str) -> list[AttractionSnapshot]:
    """Public: the attraction catalog M3 offers for a destination, by name.

    The same places the itinerary page lists (the hand-checked catalog plus the
    nationwide OpenStreetMap/Wikidata catalog). Each attraction carries its type,
    source and retrieved_at. Returns [] for a destination M3 does not know.
    """
    return catalog.list_attractions(destination)


def to_seconds(value: time) -> int:
    """Seconds after midnight of a local time."""
    return value.hour * 3600 + value.minute * 60 + value.second


def from_seconds(seconds: int) -> time:
    """The local time that is this many seconds after midnight."""
    return time(seconds // 3600, (seconds % 3600) // 60, seconds % 60)


def trip_dates(start: date, end: date) -> list[date]:
    """Every date from start to end, inclusive."""
    return [start + timedelta(days=offset) for offset in range((end - start).days + 1)]


def _to_input_snapshot(trip: TripInputSnapshot | TripRead) -> TripInputSnapshot:
    """Ensure a TripInputSnapshot with resolved Malaysia timezone."""
    if isinstance(trip, TripInputSnapshot):
        return trip
    tz = catalog.resolve_timezone(trip.destination)
    if tz is None:
        raise InvalidItemChangeError("destination", f"Unsupported destination: {trip.destination}")
    return TripInputSnapshot(
        id=trip.id,
        origin=trip.origin,
        destination=trip.destination,
        start_date=trip.start_date,
        end_date=trip.end_date,
        travellers=trip.travellers,
        budget=trip.budget,
        currency=trip.currency,
        interests=list(trip.interests),
        request_text=trip.request_text,
        timezone=tz,
        updated_at=as_utc(trip.updated_at),
    )


# ---------- Custom places (trip-scoped traveller places) ----------


def _parse_custom_place_id(attraction_id: str) -> int | None:
    """Extract the database ID from 'custom-{id}', or return None."""
    if not attraction_id.startswith(CUSTOM_PLACE_PREFIX):
        return None
    suffix = attraction_id.removeprefix(CUSTOM_PLACE_PREFIX)
    if not suffix.isdigit():
        return None
    parsed = int(suffix)
    return parsed if parsed >= 1 else None


def _custom_place_snapshot(row: CustomPlaceRecord) -> AttractionSnapshot:
    """Turn a CustomPlaceRecord into a contract-compliant AttractionSnapshot."""
    opening_hours = None
    if row.open_seconds is not None and row.close_seconds is not None:
        opening_hours = OpeningHoursSnapshot(
            open_time=from_seconds(row.open_seconds),
            close_time=from_seconds(row.close_seconds),
        )
    has_coords = row.lat is not None and row.lng is not None
    updated = as_utc(row.updated_at)
    retrieved = as_utc(row.coord_retrieved_at) if (has_coords and row.coord_retrieved_at) else updated
    source = CUSTOM_PLACE_SOURCE
    if has_coords and row.coord_source and row.coord_source != USER_COORD_SOURCE:
        source = f"{CUSTOM_PLACE_SOURCE} (coordinates: {row.coord_source})"
    return AttractionSnapshot(
        attraction_id=f"{CUSTOM_PLACE_PREFIX}{row.id}",
        name=row.name,
        type=row.place_type,
        lat=row.lat if has_coords else None,
        lng=row.lng if has_coords else None,
        coordinates_status="available" if has_coords else "unavailable",
        is_custom=True,
        custom_place_id=row.id,
        notes=row.notes,
        opening_hours=opening_hours,
        opening_hours_status="available" if opening_hours is not None else "unavailable",
        visit_duration_min=row.visit_duration_min,
        source=source,
        retrieved_at=retrieved,
        visit_duration_estimate=DurationEstimate(
            minutes=row.visit_duration_min,
            source=CUSTOM_DURATION_SOURCE,
            retrieved_at=updated,
        ),
    )


def _custom_place_read(row: CustomPlaceRecord) -> CustomPlaceRead:
    """Build the public response object for one CustomPlaceRecord."""
    return CustomPlaceRead(
        id=row.id,
        trip_id=row.trip_id,
        attraction=_custom_place_snapshot(row),
        created_at=as_utc(row.created_at),
        updated_at=as_utc(row.updated_at),
    )


def _find_custom_place(
    session: Session, trip_id: int, place_id: int
) -> CustomPlaceRecord | None:
    """Find a custom place owned by this trip."""
    return session.exec(
        select(CustomPlaceRecord).where(
            CustomPlaceRecord.id == place_id,
            CustomPlaceRecord.trip_id == trip_id,
        )
    ).first()


def _resolve_place_for_trip(
    session: Session, trip_id: int, destination: str, attraction_id: str
) -> tuple[AttractionSnapshot, dict[str, str]] | None:
    """Look up either a custom place of this trip or a catalog attraction of its destination."""
    custom_id = _parse_custom_place_id(attraction_id)
    if custom_id is not None:
        row = _find_custom_place(session, trip_id, custom_id)
        if row is None:
            return None
        if not catalog.same_destination(row.destination, destination):
            return None
        return _custom_place_snapshot(row), {}
    attraction = catalog.find_attraction(destination, attraction_id)
    if attraction is None:
        return None
    return attraction, catalog.osm_tags(destination, attraction_id)


def _with_duration_override(
    attraction: AttractionSnapshot, duration_min: int | None, now: datetime
) -> AttractionSnapshot:
    """Return a copy of attraction with a per-visit user duration override when supplied."""
    if duration_min is None or duration_min == attraction.visit_duration_min:
        return attraction
    return attraction.model_copy(
        update={
            "visit_duration_min": duration_min,
            "visit_duration_estimate": DurationEstimate(
                minutes=duration_min,
                source=USER_DURATION_SOURCE,
                retrieved_at=as_utc(now),
            ),
        }
    )


def list_custom_places(
    session: Session, trip: TripInputSnapshot | TripRead
) -> list[CustomPlaceRead]:
    """List custom places created for this trip (matching its current destination first, then others)."""
    rows = session.exec(
        select(CustomPlaceRecord)
        .where(CustomPlaceRecord.trip_id == trip.id)
        .order_by(CustomPlaceRecord.id.asc())
    ).all()
    return [
        _custom_place_read(row)
        for row in rows
        if catalog.same_destination(row.destination, trip.destination)
    ]


def create_custom_place(
    session: Session, trip: TripInputSnapshot | TripRead, data: CustomPlaceCreate
) -> CustomPlaceRead:
    """Save a new custom place scoped to this trip."""
    now = utc_now()
    open_sec = to_seconds(data.opening_hours.open_time) if data.opening_hours else None
    close_sec = to_seconds(data.opening_hours.close_time) if data.opening_hours else None
    has_coords = data.lat is not None and data.lng is not None
    row = CustomPlaceRecord(
        trip_id=trip.id,
        destination=trip.destination,
        name=data.name,
        place_type=data.type,
        visit_duration_min=data.visit_duration_min,
        open_seconds=open_sec,
        close_seconds=close_sec,
        lat=data.lat if has_coords else None,
        lng=data.lng if has_coords else None,
        coord_source=(data.coord_source or USER_COORD_SOURCE) if has_coords else None,
        coord_retrieved_at=now if has_coords else None,
        notes=data.notes or None,
        created_at=now,
        updated_at=now,
    )
    session.add(row)
    session.commit()
    session.refresh(row)
    return _custom_place_read(row)


def geocode_custom_place(
    session: Session, trip: TripInputSnapshot | TripRead, data: CustomPlaceGeocodeRequest
) -> CustomPlaceGeocodeResponse:
    """Attempt to match Malaysia coordinates for a custom place via app.integrations."""
    provider = get_geocoding_provider(session)
    queries = [
        f"{data.query}, {trip.destination}, Malaysia",
        f"{data.query}, Malaysia",
        data.query,
    ]
    seen: set[str] = set()
    for candidate in queries:
        normalized = candidate.strip().lower()
        if not normalized or normalized in seen:
            continue
        seen.add(normalized)
        try:
            result = provider.geocode(candidate)
        except ExternalServiceError:
            return CustomPlaceGeocodeResponse(coordinates_status="unavailable")
        if result is None:
            continue
        if not result.country or "malaysia" not in result.country.lower():
            continue
        if not (0.8 <= result.lat <= 7.6 and 99.5 <= result.lng <= 119.5):
            continue
        return CustomPlaceGeocodeResponse(
            coordinates_status="available",
            matched_name=result.name,
            lat=result.lat,
            lng=result.lng,
            source=result.source,
            retrieved_at=as_utc(result.retrieved_at),
        )
    return CustomPlaceGeocodeResponse(coordinates_status="unavailable")


def update_custom_place(
    session: Session,
    trip: TripInputSnapshot | TripRead,
    place_id: int,
    data: CustomPlaceUpdate,
) -> CustomPlaceMutationResponse:
    """Update a custom place definition and sync active occurrences when present."""
    row = _find_custom_place(session, trip.id, place_id)
    if row is None:
        raise CustomPlaceNotFoundError("Custom place not found")

    now = utc_now()
    old_default_duration = row.visit_duration_min
    old_coords = (row.lat, row.lng)

    if data.name is not None:
        row.name = data.name
    if data.type is not None:
        row.place_type = data.type
    if data.visit_duration_min is not None:
        row.visit_duration_min = data.visit_duration_min
    if data.clear_opening_hours:
        row.open_seconds = None
        row.close_seconds = None
    elif data.opening_hours is not None:
        row.open_seconds = to_seconds(data.opening_hours.open_time)
        row.close_seconds = to_seconds(data.opening_hours.close_time)
    if data.clear_coordinates:
        row.lat = None
        row.lng = None
        row.coord_source = None
        row.coord_retrieved_at = None
    elif data.lat is not None and data.lng is not None:
        row.lat = data.lat
        row.lng = data.lng
        row.coord_source = data.coord_source or USER_COORD_SOURCE
        row.coord_retrieved_at = now
    if data.clear_notes:
        row.notes = None
    elif data.notes is not None:
        row.notes = data.notes or None
    row.updated_at = now
    session.add(row)
    session.flush()

    updated_read = _custom_place_read(row)
    target_attr_id = f"{CUSTOM_PLACE_PREFIX}{place_id}"
    coords_changed = (row.lat, row.lng) != old_coords

    record = _find_record(session, trip.id, lock=True)
    if record is not None:
        if data.expected_version is not None and record.current_version != data.expected_version:
            session.rollback()
            raise VersionConflictError("Itinerary version conflict")
        saved = _load_version(session, record, record.current_version)
        if saved is not None:
            edit = _Edit(record, saved[0], saved[1])
            is_fresh = as_utc(trip.updated_at) == edit.input_snapshot.updated_at
            matching = [
                item for item in edit.items if item.attraction.attraction_id == target_attr_id
            ]
            if is_fresh and matching:
                fresh_snapshot = _custom_place_snapshot(row)
                fresh_reminders = reminders_for(fresh_snapshot.type)
                force_refresh_objs: set[int] = set()
                for item in matching:
                    had_custom_override = (
                        item.attraction.visit_duration_min != old_default_duration
                        and item.attraction.visit_duration_estimate.source == USER_DURATION_SOURCE
                    )
                    if had_custom_override:
                        item.attraction = _with_duration_override(
                            fresh_snapshot, item.attraction.visit_duration_min, now
                        )
                    else:
                        item.attraction = fresh_snapshot
                        latest_start = max(
                            0, LAST_SECOND_OF_DAY - fresh_snapshot.visit_duration_min * 60
                        )
                        if item.start > latest_start:
                            item.start = latest_start
                    item.reminders = fresh_reminders
                    if coords_changed:
                        force_refresh_objs.add(id(item))
                if coords_changed:
                    # Also refresh any item immediately following an updated custom stop.
                    for day_date in {item.day for item in matching}:
                        day_sorted = sorted(
                            (it for it in edit.items if it.day == day_date),
                            key=lambda it: (it.start, it.item_id or 0),
                        )
                        for prev_it, curr_it in zip(day_sorted, day_sorted[1:]):
                            if prev_it.attraction.attraction_id == target_attr_id:
                                force_refresh_objs.add(id(curr_it))
                synced_itinerary = _finish_edit(
                    session,
                    trip,
                    edit,
                    "item_updated",
                    _unscheduled_from_row(edit.version_row),
                    force_refresh_objs=force_refresh_objs,
                )
                return CustomPlaceMutationResponse(
                    custom_place=updated_read, itinerary=synced_itinerary
                )

    session.commit()
    return CustomPlaceMutationResponse(custom_place=updated_read, itinerary=None)


def delete_custom_place(
    session: Session, trip: TripInputSnapshot | TripRead, place_id: int
) -> None:
    """Delete a custom place from the trip's reusable custom place list."""
    row = _find_custom_place(session, trip.id, place_id)
    if row is None:
        raise CustomPlaceNotFoundError("Custom place not found")
    session.delete(row)
    session.commit()


# ---------- Attraction catalog (GET /attractions) ----------


def _cursor_checksum(values: dict) -> str:
    """A short checksum so a changed or mistyped cursor is detected.

    It is not a secret: a cursor only says where a page starts, and every
    page checks trip ownership again.
    """
    text = json.dumps(values, sort_keys=True)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def _make_cursor(kind: str, trip_id: int, **position: Any) -> str:
    """Encode where the next page of one list ("attractions" or "versions") starts."""
    values = {"kind": kind, "trip": trip_id, **position}
    payload = {**values, "check": _cursor_checksum(values)}
    return base64.urlsafe_b64encode(json.dumps(payload).encode("utf-8")).decode("ascii")


def _read_cursor(cursor: str, kind: str, trip_id: int) -> dict:
    """Return the position stored in a cursor, or raise InvalidCursorError.

    The cursor must belong to the same list and the same trip.
    """
    try:
        payload = json.loads(base64.urlsafe_b64decode(cursor.encode("ascii")))
        check = payload.pop("check")
        valid = (
            payload.get("kind") == kind
            and payload.get("trip") == trip_id
            and check == _cursor_checksum(payload)
        )
    except (binascii.Error, UnicodeError, ValueError, KeyError, TypeError, AttributeError):
        valid = False
    if not valid:
        raise InvalidCursorError("cursor is invalid or belongs to another query")
    return payload


def _whole_number(value: Any, minimum: int) -> int:
    """Return value if it is an int >= minimum, otherwise reject the cursor."""
    if not isinstance(value, int) or isinstance(value, bool) or value < minimum:
        raise InvalidCursorError("cursor is invalid or belongs to another query")
    return value


def list_attraction_page(trip: TripRead, limit: int, cursor: str | None) -> AttractionPage:
    """One page of the catalog for the trip's destination, ordered by (name, id).

    The catalog revision is stored in the cursor, so a catalog update between
    two pages makes the old cursor invalid instead of skipping or repeating items.
    """
    revision = catalog.catalog_revision()
    offset = 0
    if cursor is not None:
        position = _read_cursor(cursor, "attractions", trip.id)
        if position.get("revision") != revision:
            raise InvalidCursorError("cursor is invalid or belongs to another query")
        offset = _whole_number(position.get("offset"), minimum=1)
    attractions = catalog.list_attractions(trip.destination)
    page = attractions[offset : offset + limit]
    next_offset = offset + len(page)
    has_more = next_offset < len(attractions)
    next_cursor = None
    if has_more:
        next_cursor = _make_cursor("attractions", trip.id, offset=next_offset, revision=revision)
    return AttractionPage(items=page, next_cursor=next_cursor, has_more=has_more)


# ---------- Conflicts and travel times (public helpers) ----------


WEEKDAY_NAMES = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
MONTH_NAMES = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def readable_date(day: date) -> str:
    """Write a date the way the itinerary page shows it, e.g. "Mon 1 Feb".

    Written out by hand so the result does not depend on the server's locale.
    """
    return f"{WEEKDAY_NAMES[day.weekday()]} {day.day} {MONTH_NAMES[day.month - 1]}"


def find_conflicts(
    days: list[ItineraryDaySnapshot],
    day_start: time | None = None,
    day_end: time | None = None,
) -> list[Conflict]:
    """Check every day for too many items, overlaps, tight travel and closed places.

    When day_start and day_end are given (the planned hours of each day, from
    the version's generation input), a visit that starts before day_start or
    ends after day_end is reported as "outside_day_window" too.

    Only the given days are used (no database, no other module, no outside
    service). Unknown opening hours or travel times are never reported as
    conflicts, because missing data is not treated as good or bad.
    """
    conflicts: list[Conflict] = []
    for day in days:
        items = sorted(day.items, key=lambda item: (item.start_time, item.item_id))

        if len(items) > MAX_ITEMS_PER_DAY:
            conflicts.append(
                Conflict(
                    type="too_many_activities",
                    item_ids=[item.item_id for item in items],
                    message=f"{len(items)} activities on {readable_date(day.date)}; "
                    f"more than {MAX_ITEMS_PER_DAY} makes the day very full.",
                )
            )

        # Every overlapping pair, so a long visit that covers several short
        # ones is reported against each of them.
        for index, first in enumerate(items):
            for second in items[index + 1 :]:
                if second.start_time >= first.end_time:
                    continue
                conflicts.append(
                    Conflict(
                        type="overlap",
                        item_ids=[first.item_id, second.item_id],
                        message=f"{first.attraction.name} and {second.attraction.name} "
                        f"overlap on {readable_date(day.date)}.",
                    )
                )

        for previous, current in zip(items, items[1:]):
            gap_min = (to_seconds(current.start_time) - to_seconds(previous.end_time)) // 60
            if gap_min < 0 or current.travel_time_from_previous_min is None:
                continue
            if gap_min < current.travel_time_from_previous_min:
                conflicts.append(
                    Conflict(
                        type="insufficient_travel_time",
                        item_ids=[previous.item_id, current.item_id],
                        message=f"Only {gap_min} min to travel from "
                        f"{previous.attraction.name} to {current.attraction.name}; "
                        f"about {current.travel_time_from_previous_min} min needed.",
                    )
                )

        for item in items:
            hours = item.attraction.opening_hours
            if hours is None:
                continue
            if item.start_time < hours.open_time or item.end_time > hours.close_time:
                conflicts.append(
                    Conflict(
                        type="outside_opening_hours",
                        item_ids=[item.item_id],
                        message=f"{item.attraction.name} is open "
                        f"{hours.open_time:%H:%M}-{hours.close_time:%H:%M}, but the "
                        f"visit is {item.start_time:%H:%M}-{item.end_time:%H:%M}.",
                    )
                )

        if day_start is None or day_end is None:
            continue
        for item in items:
            if item.start_time >= day_start and item.end_time <= day_end:
                continue
            conflicts.append(
                Conflict(
                    type="outside_day_window",
                    item_ids=[item.item_id],
                    message=f"{item.attraction.name} is planned "
                    f"{item.start_time:%H:%M}-{item.end_time:%H:%M} on "
                    f"{readable_date(day.date)}, outside the planned day "
                    f"{day_start:%H:%M}-{day_end:%H:%M}.",
                )
            )
    return conflicts


def refresh_travel_times(
    day: ItineraryDaySnapshot,
    get_travel: Callable[[AttractionSnapshot, AttractionSnapshot], TravelEstimate] | None = None,
) -> None:
    """Sort a day's items by time and set each item's travel from the previous one.

    With get_travel every item after the first gets a fresh estimate. Without
    it only the order and the first item's "not_applicable" travel are fixed;
    other items keep their values.
    """
    day.items.sort(key=lambda item: (item.start_time, item.item_id))
    for index, item in enumerate(day.items):
        if index == 0:
            _set_travel(item, None)
        elif get_travel is not None:
            _set_travel(item, get_travel(day.items[index - 1].attraction, item.attraction))


def _set_travel(item: ItineraryItemSnapshot, estimate: TravelEstimate | None) -> None:
    """Write one travel estimate into an item (None means "first of the day")."""
    if estimate is None:
        item.travel_time_status = "not_applicable"
        item.travel_time_from_previous_min = None
        item.travel_time_source = None
        item.travel_time_estimate = None
    elif estimate.status == "available":
        item.travel_time_status = "available"
        item.travel_time_from_previous_min = estimate.minutes
        item.travel_time_source = estimate.source
        item.travel_time_estimate = DurationEstimate(
            minutes=estimate.minutes, source=estimate.source, retrieved_at=estimate.retrieved_at
        )
    else:
        item.travel_time_status = "unavailable"
        item.travel_time_from_previous_min = None
        item.travel_time_source = None
        item.travel_time_estimate = None


# ---------- Reading saved versions ----------


def _find_record(session: Session, trip_id: int, lock: bool = False) -> ItineraryRecord | None:
    """The trip's current-version pointer; lock=True keeps other writers waiting."""
    statement = select(ItineraryRecord).where(ItineraryRecord.trip_id == trip_id)
    if lock:
        statement = statement.with_for_update()
    return session.exec(statement).first()


def _load_version(
    session: Session, record: ItineraryRecord, version: int
) -> tuple[VersionRecord, list[VersionItemRecord]] | None:
    """One saved version and its items, or None if it does not exist."""
    version_row = session.exec(
        select(VersionRecord).where(
            VersionRecord.itinerary_id == record.id, VersionRecord.version == version
        )
    ).first()
    if version_row is None:
        return None
    item_rows = session.exec(
        select(VersionItemRecord).where(VersionItemRecord.version_id == version_row.id)
    ).all()
    return version_row, list(item_rows)


def _travel_from_row(row: VersionItemRecord) -> TravelEstimate | None:
    """The saved travel evidence of one item (None = first of the day)."""
    if row.travel_time_status == "not_applicable":
        return None
    if row.travel_time_status == "available":
        return TravelEstimate(
            status="available",
            minutes=row.travel_time_min,
            source=row.travel_time_source,
            retrieved_at=as_utc(row.travel_time_retrieved_at),
        )
    return TravelEstimate(status="unavailable", minutes=None, source=None, retrieved_at=None)


def _planned_from_rows(rows: list[VersionItemRecord]) -> list[PlannedItem]:
    """Turn saved rows back into PlannedItems (keeping their travel evidence)."""
    return [
        PlannedItem(
            attraction=AttractionSnapshot.model_validate(row.attraction),
            day=row.day,
            start=row.start_seconds,
            priority=row.priority,
            locked=row.locked,
            reminders=notes_from_saved(row.reminders),
            item_id=row.activity_id,
            travel=_travel_from_row(row),
        )
        for row in rows
    ]


def _build_snapshot(
    trip_id: int,
    version: int,
    generated_at: datetime,
    input_snapshot: TripInputSnapshot,
    generation_input: ItineraryGenerationInput,
    items: list[PlannedItem],
    current_trip_updated_at: datetime,
    unscheduled: list[UnscheduledAttraction],
    change_kind: ChangeKind,
) -> ItinerarySnapshot:
    """Assemble the public snapshot; conflicts are calculated from the saved items."""
    days: list[ItineraryDaySnapshot] = []
    for day in trip_dates(input_snapshot.start_date, input_snapshot.end_date):
        day_items = sorted(
            (item for item in items if item.day == day), key=lambda item: (item.start, item.item_id)
        )
        snapshot_items = []
        for index, item in enumerate(day_items):
            snapshot_item = ItineraryItemSnapshot.model_construct(
                item_id=item.item_id,
                attraction=item.attraction,
                start_time=from_seconds(item.start),
                end_time=from_seconds(item.end),
                priority=item.priority,
                locked=item.locked,
                reminders=[note.text for note in item.reminders],
                reminder_notes=list(item.reminders),
            )
            _set_travel(snapshot_item, None if index == 0 else item.travel)
            snapshot_items.append(snapshot_item)
        days.append(ItineraryDaySnapshot.model_construct(date=day, items=snapshot_items))

    # Validate the whole result once, with every contract rule.
    return ItinerarySnapshot.model_validate(
        {
            "trip_id": trip_id,
            "version": version,
            "days": [day.model_dump() for day in days],
            "conflicts": [
                conflict.model_dump()
                for conflict in find_conflicts(
                    days, generation_input.day_start_time, generation_input.day_end_time
                )
            ],
            "generated_at": as_utc(generated_at),
            "timezone": input_snapshot.timezone,
            "input_snapshot": input_snapshot.model_dump(),
            "generation_input": generation_input.model_dump(),
            "is_stale": as_utc(current_trip_updated_at) != input_snapshot.updated_at,
            "unscheduled": [entry.model_dump() for entry in unscheduled],
            "change_kind": change_kind,
        }
    )


def _snapshot_from_saved(
    trip_id: int,
    version_row: VersionRecord,
    item_rows: list[VersionItemRecord],
    current_trip_updated_at: datetime,
) -> ItinerarySnapshot:
    """Rebuild the public snapshot of one saved version."""
    return _build_snapshot(
        trip_id=trip_id,
        version=version_row.version,
        generated_at=version_row.generated_at,
        input_snapshot=TripInputSnapshot.model_validate(version_row.input_snapshot),
        generation_input=ItineraryGenerationInput.model_validate(version_row.generation_input),
        items=_planned_from_rows(item_rows),
        current_trip_updated_at=current_trip_updated_at,
        unscheduled=_unscheduled_from_row(version_row),
        change_kind=version_row.change_kind,
    )


def _unscheduled_from_row(version_row: VersionRecord) -> list[UnscheduledAttraction]:
    """The saved unscheduled list of a version (empty for most versions)."""
    return [UnscheduledAttraction.model_validate(entry) for entry in version_row.unscheduled or []]


def get_itinerary(session: Session, trip: TripInputSnapshot | TripRead) -> ItinerarySnapshot:
    """Return the trip's current saved itinerary.

    Other modules call this with a trip they already authorized through the
    trips module. Raises ItineraryNotFoundError when nothing was generated yet.
    Reading never creates a version and never calls an outside service.
    """
    record = _find_record(session, trip.id)
    saved = _load_version(session, record, record.current_version) if record else None
    if saved is None:
        raise ItineraryNotFoundError("Itinerary not found")
    version_row, item_rows = saved
    return _snapshot_from_saved(trip.id, version_row, item_rows, trip.updated_at)


def get_itinerary_version(
    session: Session, trip: TripInputSnapshot | TripRead, version: int
) -> ItinerarySnapshot | None:
    """Return one saved version of an authorized trip, or None if it does not exist.

    History is returned exactly as it was saved: today's catalog, routes or
    trip dates never change it. Only is_stale is worked out at reading time.
    """
    record = _find_record(session, trip.id)
    saved = _load_version(session, record, version) if record else None
    if saved is None:
        return None
    version_row, item_rows = saved
    return _snapshot_from_saved(trip.id, version_row, item_rows, trip.updated_at)


def list_version_page(
    session: Session, trip: TripInputSnapshot | TripRead, limit: int, cursor: str | None
) -> ItineraryVersionPage:
    """One page of saved versions, newest first.

    The first page remembers the newest version at that moment ("upper"), and
    the cursor carries it, so versions saved while the user is paging do not
    push older ones onto the next page twice. A trip without an itinerary has
    an empty page.
    """
    record = _find_record(session, trip.id)
    if cursor is None:
        upper = record.current_version if record else 0
        before = upper + 1
    else:
        position = _read_cursor(cursor, "versions", trip.id)
        upper = _whole_number(position.get("upper"), minimum=1)
        before = _whole_number(position.get("before"), minimum=2)
    if record is None:
        return ItineraryVersionPage(items=[], next_cursor=None, has_more=False)

    rows = session.exec(
        select(VersionRecord)
        .where(
            VersionRecord.itinerary_id == record.id,
            VersionRecord.version <= upper,
            VersionRecord.version < before,
        )
        .order_by(VersionRecord.version.desc())
        .limit(limit + 1)
    ).all()
    has_more = len(rows) > limit
    rows = rows[:limit]
    items = [
        ItineraryVersionSummary(
            trip_id=trip.id,
            version=row.version,
            generated_at=as_utc(row.generated_at),
            is_current=row.version == record.current_version,
            change_kind=row.change_kind,
        )
        for row in rows
    ]
    next_cursor = None
    if has_more:
        next_cursor = _make_cursor("versions", trip.id, upper=upper, before=rows[-1].version)
    return ItineraryVersionPage(items=items, next_cursor=next_cursor, has_more=has_more)


def resolve_item_reference(
    session: Session, trip: TripInputSnapshot | TripRead, item_id: int | None
) -> ItemReference:
    """Tell the journal what a saved itinerary_item_id points to now.

    - None -> "unlinked".
    - The item is in the current version -> "current" with that version and day.
    - Otherwise the newest older version that had it -> "historical".
    - Not found in this trip (including IDs of other trips) -> "missing".
    Only this trip's rows are searched, so another trip's data never leaks.
    """
    if item_id is None:
        return ItemReference(item_id=None, version=None, day=None, status="unlinked")
    record = _find_record(session, trip.id)
    if record is None:
        return ItemReference(item_id=item_id, version=None, day=None, status="missing")
    found = session.exec(
        select(VersionRecord.version, VersionItemRecord.day)
        .where(
            VersionItemRecord.version_id == VersionRecord.id,
            VersionRecord.itinerary_id == record.id,
            VersionItemRecord.activity_id == item_id,
        )
        .order_by(VersionRecord.version.desc())
    ).first()
    if found is None:
        return ItemReference(item_id=item_id, version=None, day=None, status="missing")
    version, day = found
    status = "current" if version == record.current_version else "historical"
    return ItemReference(item_id=item_id, version=version, day=day, status=status)


# ---------- Saving a new version ----------


def _save_version(
    session: Session,
    trip_id: int,
    record: ItineraryRecord | None,
    new_version: int,
    generated_at: datetime,
    input_snapshot: TripInputSnapshot,
    generation_input: ItineraryGenerationInput,
    items: list[PlannedItem],
    unscheduled: list[UnscheduledAttraction],
    change_kind: ChangeKind,
) -> None:
    """Store the version and move the current pointer, all in one transaction.

    New activities get their logical item_id here. Raises VersionConflictError
    when another request saved a version first; nothing is committed then.
    """
    try:
        if record is None:
            record = ItineraryRecord(trip_id=trip_id, current_version=new_version)
            session.add(record)
            try:
                session.flush()
            except IntegrityError:
                # Another request created the first version at the same moment.
                raise VersionConflictError("Itinerary version conflict")
        else:
            # Compare-and-swap: only move the pointer if nobody else did.
            result = session.execute(
                update(ItineraryRecord)
                .where(
                    ItineraryRecord.id == record.id,
                    ItineraryRecord.current_version == new_version - 1,
                )
                .values(current_version=new_version, updated_at=generated_at)
            )
            if result.rowcount != 1:
                raise VersionConflictError("Itinerary version conflict")

        version_row = VersionRecord(
            itinerary_id=record.id,
            version=new_version,
            generated_at=generated_at,
            timezone=input_snapshot.timezone,
            algorithm_version=ALGORITHM_VERSION,
            input_snapshot=input_snapshot.model_dump(mode="json"),
            generation_input=generation_input.model_dump(mode="json"),
            unscheduled=[entry.model_dump(mode="json") for entry in unscheduled],
            change_kind=change_kind,
        )
        session.add(version_row)
        session.flush()

        for item in items:
            if item.item_id is None:
                activity = ActivityRecord(
                    trip_id=trip_id, attraction_id=item.attraction.attraction_id
                )
                session.add(activity)
                session.flush()
                item.item_id = activity.id
            travel = item.travel
            session.add(
                VersionItemRecord(
                    version_id=version_row.id,
                    activity_id=item.item_id,
                    day=item.day,
                    start_seconds=item.start,
                    end_seconds=item.end,
                    priority=item.priority,
                    locked=item.locked,
                    travel_time_min=travel.minutes if travel else None,
                    travel_time_status=travel.status if travel else "not_applicable",
                    travel_time_source=travel.source if travel else None,
                    travel_time_retrieved_at=travel.retrieved_at if travel else None,
                    attraction=item.attraction.model_dump(mode="json"),
                    reminders=[note.model_dump(mode="json") for note in item.reminders],
                )
            )
        session.commit()
    except Exception:
        # Nothing of the new version is kept; the old current version stays readable.
        session.rollback()
        raise


# ---------- POST /generate ----------


def _is_locked_item_in_destination(
    session: Session,
    trip_id: int,
    item: PlannedItem,
    destination: str,
    previous_destination: str | None = None,
) -> bool:
    """True when a locked item belongs to destination's catalog or custom places."""
    if item.attraction.is_custom or _parse_custom_place_id(item.attraction.attraction_id) is not None:
        custom_id = _parse_custom_place_id(item.attraction.attraction_id)
        if custom_id is not None:
            row = _find_custom_place(session, trip_id, custom_id)
            if row is not None:
                return catalog.same_destination(row.destination, destination)
        if previous_destination is not None:
            return catalog.same_destination(previous_destination, destination)
        return False
    return catalog.find_attraction(destination, item.attraction.attraction_id) is not None


def _incompatible_locked_item_ids(
    session: Session,
    trip_id: int,
    locked: list[PlannedItem],
    destination: str,
    dates: list[date],
    previous_destination: str | None = None,
) -> set[int]:
    """Return logical item_ids of locked visits that cannot remain in this destination/date range."""
    incompatible: set[int] = set()
    valid_locked: list[PlannedItem] = []
    for item in locked:
        in_catalog = _is_locked_item_in_destination(
            session, trip_id, item, destination, previous_destination
        )
        in_dates = item.day in dates
        if not in_catalog or not in_dates:
            if item.item_id is not None:
                incompatible.add(item.item_id)
        else:
            valid_locked.append(item)

    for index, first in enumerate(valid_locked):
        for second in valid_locked[index + 1 :]:
            same_day = first.day == second.day
            if same_day and first.start < second.end and second.start < first.end:
                if first.item_id is not None:
                    incompatible.add(first.item_id)
                if second.item_id is not None:
                    incompatible.add(second.item_id)
    return incompatible


def _check_locked_items_fit(
    session: Session,
    trip_id: int,
    locked: list[PlannedItem],
    destination: str,
    dates: list[date],
    previous_destination: str | None = None,
) -> None:
    """Locked items must belong to the current destination, fit trip dates, and not overlap."""
    if _incompatible_locked_item_ids(
        session, trip_id, locked, destination, dates, previous_destination
    ):
        raise LockedItemsConflictError("Locked itinerary items cannot fit the trip")


def _choices_from_request(
    session: Session,
    request: ItineraryGenerationInput,
    trip: TripInputSnapshot,
    locked: list[PlannedItem],
    reusable_ids: dict[str, int],
) -> list[Choice]:
    """Turn the requested attractions (or an automatic pick) into Choices.

    An attraction that is already locked is kept as that locked activity, not
    added a second time. An unlocked attraction from the current version keeps
    its logical item_id.
    """
    profile = load_preference_profile(trip)
    locked_ids = {item.attraction.attraction_id for item in locked}

    if request.attractions:
        selected: list[tuple[AttractionSnapshot, dict[str, str], int | None]] = []
        for index, choice in enumerate(request.attractions):
            resolved = _resolve_place_for_trip(
                session, trip.id, trip.destination, choice.attraction_id
            )
            if resolved is None:
                raise UnknownAttractionError(index, choice.attraction_id)
            selected.append((resolved[0], resolved[1], choice.user_priority))
    else:
        # Automatic pick: the most suitable catalog attractions first.
        candidates = [
            (attraction, catalog.osm_tags(trip.destination, attraction.attraction_id), None)
            for attraction in catalog.list_attractions(trip.destination)
            if attraction.attraction_id not in locked_ids
        ]
        candidates.sort(
            key=lambda triple: PRIORITY_ORDER[priority_for(triple[0].type, profile, None)]
        )
        day_count = (trip.end_date - trip.start_date).days + 1
        selected = candidates[: AUTO_PICK_PER_DAY * day_count]

    return [
        Choice(
            attraction=attraction,
            priority=priority_for(attraction.type, profile, user_priority),
            reminders=reminders_for(attraction.type, tags),
            item_id=reusable_ids.get(attraction.attraction_id),
            requested=bool(request.attractions),
        )
        for attraction, tags, user_priority in selected
        if attraction.attraction_id not in locked_ids
    ]


def _unscheduled_entries(
    left_out: list[Choice], generation_input: ItineraryGenerationInput
) -> list[UnscheduledAttraction]:
    """Explain each chosen attraction the generator left out.

    Attractions the service picked itself (the request named none) are not
    listed: the traveller never chose them.
    """
    window = (
        f"{generation_input.day_start_time:%H:%M}-{generation_input.day_end_time:%H:%M}"
    )
    return [
        UnscheduledAttraction(
            attraction=choice.attraction,
            priority=choice.priority,
            reason="no_room",
            message=f"{choice.attraction.name} did not fit: no day had a free slot between "
            f"{window} within its known opening hours and the limit of "
            f"{MAX_ITEMS_PER_DAY} visits a day. Raise its priority, widen the day, or "
            "remove other visits, then plan again.",
        )
        for choice in left_out
        if choice.requested
    ]


def generate_itinerary(
    session: Session, trip_snapshot: TripInputSnapshot, request: GenerateSnapshotRequest
) -> ItinerarySnapshot:
    """Plan the trip and save the result as the next version.

    trip_snapshot comes from app.trips.service.get_trip_snapshot_for_user(),
    which already checked ownership and resolved the destination's timezone.
    Locked items of the current version are kept exactly. Raises
    VersionConflictError, LockedItemsConflictError or UnknownAttractionError;
    nothing is saved then.
    """
    trip = trip_snapshot
    generation_input = ItineraryGenerationInput.model_validate(
        request.model_dump(include=set(ItineraryGenerationInput.model_fields))
    )
    dates = trip_dates(trip_snapshot.start_date, trip_snapshot.end_date)

    # Lock the trip's pointer row, then compare versions inside the transaction.
    record = _find_record(session, trip.id, lock=True)
    current_version = record.current_version if record is not None else 0
    if current_version != request.expected_version:
        raise VersionConflictError("Itinerary version conflict")
    saved = _load_version(session, record, current_version) if record is not None else None
    current_items = _planned_from_rows(saved[1]) if saved is not None else []
    previous_destination = (
        TripInputSnapshot.model_validate(saved[0].input_snapshot).destination
        if saved is not None
        else None
    )

    locked = [item for item in current_items if item.locked]
    _check_locked_items_fit(
        session, trip.id, locked, trip.destination, dates, previous_destination
    )
    reusable_ids = {
        item.attraction.attraction_id: item.item_id
        for item in current_items
        if not item.locked
        and item.item_id is not None
        and _resolve_place_for_trip(
            session, trip.id, trip.destination, item.attraction.attraction_id
        )
        is not None
    }
    choices = _choices_from_request(session, generation_input, trip_snapshot, locked, reusable_ids)

    window = DayWindow(
        start=to_seconds(generation_input.day_start_time),
        end=to_seconds(generation_input.day_end_time),
    )
    left_out: list[Choice] | None = [] if generation_input.overflow == "unschedule" else None
    items = place_choices(
        dates, locked, choices, window, generation_input.travel_mode, left_out=left_out
    )
    lookup = RouteLookup(get_route_provider(session), generation_input.travel_mode)
    apply_travel_times(items, lookup.travel, move_unlocked=True)
    unscheduled = _unscheduled_entries(left_out or [], generation_input)

    generated_at = utc_now()
    new_version = current_version + 1
    _save_version(
        session, trip.id, record, new_version, generated_at, trip_snapshot, generation_input,
        items, unscheduled, "generated",
    )
    return _build_snapshot(
        trip.id, new_version, generated_at, trip_snapshot, generation_input, items,
        trip.updated_at, unscheduled, "generated",
    )


def replan_itinerary(
    session: Session, trip_snapshot: TripInputSnapshot, request: ReplanSnapshotRequest
) -> ItinerarySnapshot:
    """Release user-confirmed incompatible locks and save a new itinerary version.

    Only succeeds when expected_version matches current_version,
    expected_trip_updated_at matches the authorized trip's updated_at, and
    release_item_ids equals the exact non-empty set of incompatible locked items.
    Compatible locked items remain locked. Same-destination released attractions
    that are re-selected keep their logical item_id.
    """
    trip = trip_snapshot
    generation_input = ItineraryGenerationInput.model_validate(
        request.model_dump(include=set(ItineraryGenerationInput.model_fields))
    )
    dates = trip_dates(trip_snapshot.start_date, trip_snapshot.end_date)

    record = _find_record(session, trip.id, lock=True)
    if record is None:
        raise ItineraryNotFoundError("Itinerary not found")
    current_version = record.current_version
    if current_version != request.expected_version:
        raise VersionConflictError("Itinerary version conflict")
    if as_utc(trip.updated_at) != as_utc(request.expected_trip_updated_at):
        raise TripChangedError("Trip changed; reload the latest trip details before replanning")

    saved = _load_version(session, record, current_version)
    if saved is None:
        raise ItineraryNotFoundError("Itinerary not found")
    current_items = _planned_from_rows(saved[1])
    previous_destination = TripInputSnapshot.model_validate(saved[0].input_snapshot).destination
    locked = [item for item in current_items if item.locked]
    incompatible_ids = _incompatible_locked_item_ids(
        session, trip.id, locked, trip.destination, dates, previous_destination
    )
    submitted_ids = set(request.release_item_ids)
    if not incompatible_ids or submitted_ids != incompatible_ids:
        raise LockedItemsConflictError(
            "Submitted release_item_ids do not match the current incompatible locked items"
        )

    kept_locked = [item for item in locked if item.item_id not in submitted_ids]
    _check_locked_items_fit(
        session, trip.id, kept_locked, trip.destination, dates, previous_destination
    )
    kept_locked_ids = {item.item_id for item in kept_locked}
    reusable_ids = {
        item.attraction.attraction_id: item.item_id
        for item in current_items
        if item.item_id not in kept_locked_ids
        and item.item_id is not None
        and _resolve_place_for_trip(
            session, trip.id, trip.destination, item.attraction.attraction_id
        )
        is not None
    }
    choices = _choices_from_request(
        session, generation_input, trip_snapshot, kept_locked, reusable_ids
    )

    window = DayWindow(
        start=to_seconds(generation_input.day_start_time),
        end=to_seconds(generation_input.day_end_time),
    )
    left_out: list[Choice] | None = [] if generation_input.overflow == "unschedule" else None
    items = place_choices(
        dates, kept_locked, choices, window, generation_input.travel_mode, left_out=left_out
    )
    lookup = RouteLookup(get_route_provider(session), generation_input.travel_mode)
    apply_travel_times(items, lookup.travel, move_unlocked=True)
    unscheduled = _unscheduled_entries(left_out or [], generation_input)

    generated_at = utc_now()
    new_version = current_version + 1
    _save_version(
        session, trip.id, record, new_version, generated_at, trip_snapshot, generation_input,
        items, unscheduled, "generated",
    )
    return _build_snapshot(
        trip.id, new_version, generated_at, trip_snapshot, generation_input, items,
        trip.updated_at, unscheduled, "generated",
    )


# ---------- Manual edits: PATCH, POST and DELETE /{trip_id}/items ----------


def _previous_neighbours_by_obj(items: list[PlannedItem]) -> dict[int, PlannedItem]:
    """id(item) -> the item just before it on the same day (first items are left out)."""
    neighbours: dict[int, PlannedItem] = {}
    for day in {item.day for item in items}:
        day_items = sorted(
            (item for item in items if item.day == day),
            key=lambda item: (item.start, item.item_id or 0),
        )
        for previous, current in zip(day_items, day_items[1:]):
            neighbours[id(current)] = previous
    return neighbours


def _neighbour_ids(items: list[PlannedItem]) -> dict[int, int | None]:
    """item_id -> item_id of the item just before it on the same day (for existing items)."""
    by_obj = _previous_neighbours_by_obj(items)
    return {
        item.item_id: by_obj[id(item)].item_id
        for item in items
        if item.item_id is not None and id(item) in by_obj
    }


class _Edit:
    """The current version an edit starts from (loaded and locked)."""

    def __init__(
        self,
        record: ItineraryRecord,
        version_row: VersionRecord,
        item_rows: list[VersionItemRecord],
    ) -> None:
        self.record = record
        self.version_row = version_row
        self.item_rows = item_rows
        self.input_snapshot = TripInputSnapshot.model_validate(version_row.input_snapshot)
        self.generation_input = ItineraryGenerationInput.model_validate(
            version_row.generation_input
        )
        self.items = _planned_from_rows(item_rows)
        # Who came before each item before the edit (to reuse travel evidence).
        self.neighbours_before = _neighbour_ids(self.items)

    @property
    def dates(self) -> list[date]:
        """Every date of the trip as it was when this version was made."""
        return trip_dates(self.input_snapshot.start_date, self.input_snapshot.end_date)


def _start_edit(session: Session, trip: TripRead, expected_version: int) -> _Edit:
    """Lock and load the current version for a manual edit.

    Raises ItineraryNotFoundError, VersionConflictError, or TripChangedError
    when the trip changed after the version was made (regenerate first).
    """
    record = _find_record(session, trip.id, lock=True)
    saved = _load_version(session, record, record.current_version) if record else None
    if record is None or saved is None:
        raise ItineraryNotFoundError("Itinerary not found")
    if expected_version != record.current_version:
        raise VersionConflictError("Itinerary version conflict")
    edit = _Edit(record, saved[0], saved[1])
    if as_utc(trip.updated_at) != edit.input_snapshot.updated_at:
        raise TripChangedError("Trip changed; regenerate the itinerary before editing")
    return edit


def _finish_edit(
    session: Session,
    trip: TripInputSnapshot | TripRead,
    edit: _Edit,
    change_kind: ChangeKind,
    unscheduled: list[UnscheduledAttraction],
    force_refresh_objs: set[int] | None = None,
) -> ItinerarySnapshot:
    """Refresh changed travel times, save the next version and return it.

    An item whose previous neighbour did not change keeps its saved travel
    evidence; only changed pairs are looked up again. Edits never move other
    visits: a clash is shown as a conflict instead.
    """
    forced = force_refresh_objs or set()
    after = _previous_neighbours_by_obj(edit.items)
    lookup = RouteLookup(get_route_provider(session), edit.generation_input.travel_mode)
    for item in edit.items:
        previous = after.get(id(item))
        if previous is None:
            item.travel = None
        elif (
            item.item_id is None
            or id(item) in forced
            or edit.neighbours_before.get(item.item_id) != previous.item_id
            or item.travel is None
        ):
            item.travel = lookup.travel(previous.attraction, item.attraction)

    new_version = edit.record.current_version + 1
    generated_at = utc_now()
    _save_version(
        session, trip.id, edit.record, new_version, generated_at, edit.input_snapshot,
        edit.generation_input, edit.items, unscheduled, change_kind,
    )
    return _build_snapshot(
        trip.id, new_version, generated_at, edit.input_snapshot, edit.generation_input,
        edit.items, trip.updated_at, unscheduled, change_kind,
    )


def _check_visit_time(edit_dates: list[date], attraction: AttractionSnapshot, day: date, start: int) -> None:
    """A visit must be on a trip day and must end before midnight."""
    if day not in edit_dates:
        raise InvalidItemChangeError("day", "day must be within the trip dates")
    if start + attraction.visit_duration_min * 60 > LAST_SECOND_OF_DAY:
        raise InvalidItemChangeError(
            "start_time", "the visit would end after midnight; choose an earlier start_time"
        )


def update_item(
    session: Session, trip: TripRead, item_id: int, changes: ItemSnapshotUpdate
) -> ItinerarySnapshot:
    """Move, re-time, resize duration, reprioritize or (un)lock one item as the next version.

    Omitted or null fields stay unchanged. A change that changes nothing
    returns the current version without creating a new one. Manual edits may
    create overlaps: they are returned as conflicts, not refused.
    """
    edit = _start_edit(session, trip, changes.expected_version)
    target = next((item for item in edit.items if item.item_id == item_id), None)
    if target is None:
        raise ItemNotFoundError("Itinerary item not found")

    now = utc_now()
    new_day = changes.day if changes.day is not None else target.day
    new_start = to_seconds(changes.start_time) if changes.start_time is not None else target.start
    new_locked = changes.locked if changes.locked is not None else target.locked
    new_priority = changes.priority if changes.priority is not None else target.priority
    new_attraction = _with_duration_override(
        target.attraction, changes.visit_duration_min, now
    )
    _check_visit_time(edit.dates, new_attraction, new_day, new_start)
    if (
        new_day,
        new_start,
        new_locked,
        new_priority,
        new_attraction.visit_duration_min,
    ) == (
        target.day,
        target.start,
        target.locked,
        target.priority,
        target.attraction.visit_duration_min,
    ):
        return _snapshot_from_saved(trip.id, edit.version_row, edit.item_rows, trip.updated_at)

    target.day = new_day
    target.start = new_start
    target.locked = new_locked
    target.priority = new_priority
    target.attraction = new_attraction
    # An edit does not re-plan, so the left-out list of the version it starts from stays.
    return _finish_edit(
        session, trip, edit, "item_updated", _unscheduled_from_row(edit.version_row)
    )


def add_item(
    session: Session, trip: TripInputSnapshot | TripRead, request: ItemSnapshotCreate
) -> ItinerarySnapshot:
    """Add one catalog or custom place as a locked visit and save the next version.

    expected_version=0 bootstraps Version 1 when no itinerary exists yet.
    Custom places may be scheduled multiple times; catalog attractions keep their
    single-visit rule.
    """
    now = utc_now()
    if request.expected_version == 0:
        record = _find_record(session, trip.id, lock=True)
        if record is not None:
            raise VersionConflictError("Itinerary version conflict")
        input_snapshot = _to_input_snapshot(trip)
        generation_input = ItineraryGenerationInput(attractions=[])
        edit_dates = trip_dates(input_snapshot.start_date, input_snapshot.end_date)
        resolved = _resolve_place_for_trip(
            session, trip.id, input_snapshot.destination, request.attraction_id
        )
        if resolved is None:
            raise InvalidItemChangeError(
                "attraction_id",
                f"{request.attraction_id} is not in this destination's attraction catalog",
            )
        attraction = _with_duration_override(resolved[0], request.visit_duration_min, now)
        profile = load_preference_profile(input_snapshot)
        priority = priority_for(attraction.type, profile, request.user_priority)
        reminders = reminders_for(attraction.type, resolved[1])
        if request.start_time is not None:
            start = to_seconds(request.start_time)
            _check_visit_time(edit_dates, attraction, request.day, start)
            items = [
                PlannedItem(
                    attraction=attraction,
                    day=request.day,
                    start=start,
                    priority=priority,
                    locked=True,
                    reminders=reminders,
                )
            ]
        else:
            if request.day is not None and request.day not in edit_dates:
                raise InvalidItemChangeError("day", "day must be within the trip dates")
            window = DayWindow(
                start=to_seconds(generation_input.day_start_time),
                end=to_seconds(generation_input.day_end_time),
            )
            target_dates = [request.day] if request.day is not None else edit_dates
            choice = Choice(attraction=attraction, priority=priority, reminders=reminders)
            items = place_choices(
                target_dates, [], [choice], window, generation_input.travel_mode
            )
            items[-1].locked = True
        _save_version(
            session,
            trip.id,
            None,
            1,
            now,
            input_snapshot,
            generation_input,
            items,
            [],
            "item_added",
        )
        return _build_snapshot(
            trip.id,
            1,
            now,
            input_snapshot,
            generation_input,
            items,
            trip.updated_at,
            [],
            "item_added",
        )

    edit = _start_edit(session, trip, request.expected_version)
    resolved = _resolve_place_for_trip(
        session, trip.id, edit.input_snapshot.destination, request.attraction_id
    )
    if resolved is None:
        raise InvalidItemChangeError(
            "attraction_id",
            f"{request.attraction_id} is not in this destination's attraction catalog",
        )
    attraction = _with_duration_override(resolved[0], request.visit_duration_min, now)
    if not attraction.is_custom and any(
        item.attraction.attraction_id == attraction.attraction_id for item in edit.items
    ):
        raise AttractionAlreadyPlannedError("Attraction is already in the itinerary")

    profile = load_preference_profile(edit.input_snapshot)
    priority = priority_for(attraction.type, profile, request.user_priority)
    reminders = reminders_for(attraction.type, resolved[1])

    if request.start_time is not None:
        start = to_seconds(request.start_time)
        _check_visit_time(edit.dates, attraction, request.day, start)
        new_item = PlannedItem(
            attraction=attraction,
            day=request.day,
            start=start,
            priority=priority,
            locked=True,
            reminders=reminders,
        )
        edit.items.append(new_item)
    else:
        if request.day is not None and request.day not in edit.dates:
            raise InvalidItemChangeError("day", "day must be within the trip dates")
        window = DayWindow(
            start=to_seconds(edit.generation_input.day_start_time),
            end=to_seconds(edit.generation_input.day_end_time),
        )
        dates = [request.day] if request.day is not None else edit.dates
        choice = Choice(attraction=attraction, priority=priority, reminders=reminders)
        edit.items = place_choices(
            dates, edit.items, [choice], window, edit.generation_input.travel_mode
        )
        edit.items[-1].locked = True

    unscheduled = [
        entry
        for entry in _unscheduled_from_row(edit.version_row)
        if entry.attraction.attraction_id != attraction.attraction_id
    ]
    return _finish_edit(session, trip, edit, "item_added", unscheduled)


def save_schedule(
    session: Session, trip: TripInputSnapshot | TripRead, request: ScheduleSaveRequest
) -> ItinerarySnapshot:
    """Atomically save a reordered or batch-adjusted schedule as a single version.

    Supports expected_version=0 (empty-trip bootstrap) and expected_version>=1
    (compare-and-swap), preserving existing logical item_ids for journal links,
    auto-reflowing touched days in dragged order, and allowing custom places to
    appear multiple times.
    """
    now = utc_now()
    record: ItineraryRecord | None
    edit: _Edit | None = None
    if request.expected_version == 0:
        record = _find_record(session, trip.id, lock=True)
        if record is not None:
            raise VersionConflictError("Itinerary version conflict")
        input_snapshot = _to_input_snapshot(trip)
        generation_input = ItineraryGenerationInput(attractions=[])
        current_items_by_id: dict[int, PlannedItem] = {}
        neighbours_before: dict[int, int | None] = {}
        base_unscheduled: list[UnscheduledAttraction] = []
    else:
        edit = _start_edit(session, trip, request.expected_version)
        record = edit.record
        input_snapshot = edit.input_snapshot
        generation_input = edit.generation_input
        current_items_by_id = {
            item.item_id: item for item in edit.items if item.item_id is not None
        }
        neighbours_before = edit.neighbours_before
        base_unscheduled = _unscheduled_from_row(edit.version_row)

    expected_dates = trip_dates(input_snapshot.start_date, input_snapshot.end_date)
    expected_date_set = set(expected_dates)
    submitted_dates = {day_in.date for day_in in request.days}
    if submitted_dates != expected_date_set:
        raise InvalidItemChangeError("days", "days must cover every date of the trip")
    if len(request.days) != len(expected_date_set):
        raise InvalidItemChangeError("days", "days must contain each trip date only once")
    for reflow_day in request.auto_reflow_days:
        if reflow_day not in expected_date_set:
            raise InvalidItemChangeError("auto_reflow_days", "auto_reflow_days must be within trip dates")

    profile = load_preference_profile(input_snapshot)
    reflow_set = set(request.auto_reflow_days)
    moved_set = set(request.moved_item_ids)
    day_map = {day_in.date: day_in.items for day_in in request.days}

    seen_catalog_ids: set[str] = set()
    seen_item_ids: set[int] = set()
    items_by_day: dict[date, list[PlannedItem]] = {}

    for day_date in expected_dates:
        built_day: list[PlannedItem] = []
        for item_in in day_map[day_date]:
            if item_in.item_id is not None:
                if item_in.item_id in seen_item_ids:
                    raise InvalidItemChangeError(
                        "days", f"Duplicate item_id {item_in.item_id} in schedule"
                    )
                seen_item_ids.add(item_in.item_id)
                existing = current_items_by_id.get(item_in.item_id)
                if existing is None:
                    raise InvalidItemChangeError(
                        "days", f"Unknown item_id {item_in.item_id} for this itinerary"
                    )
                if existing.attraction.attraction_id != item_in.attraction_id:
                    raise InvalidItemChangeError(
                        "days", "attraction_id cannot be changed on an existing item_id"
                    )
                attraction = _with_duration_override(
                    existing.attraction, item_in.visit_duration_min, now
                )
                start_sec = (
                    to_seconds(item_in.start_time)
                    if item_in.start_time is not None
                    else existing.start
                )
                priority = item_in.priority if item_in.priority is not None else existing.priority
                planned = PlannedItem(
                    attraction=attraction,
                    day=day_date,
                    start=start_sec,
                    priority=priority,
                    locked=item_in.locked,
                    reminders=list(existing.reminders),
                    item_id=existing.item_id,
                    travel=existing.travel,
                )
            else:
                resolved = _resolve_place_for_trip(
                    session, trip.id, input_snapshot.destination, item_in.attraction_id
                )
                if resolved is None:
                    raise InvalidItemChangeError(
                        "days",
                        f"{item_in.attraction_id} is not in this destination's attraction catalog",
                    )
                attraction = _with_duration_override(
                    resolved[0], item_in.visit_duration_min, now
                )
                if day_date not in reflow_set and item_in.start_time is None:
                    raise InvalidItemChangeError(
                        "start_time", "start_time is required when day is not in auto_reflow_days"
                    )
                start_sec = (
                    to_seconds(item_in.start_time)
                    if item_in.start_time is not None
                    else to_seconds(generation_input.day_start_time)
                )
                priority = (
                    item_in.priority
                    if item_in.priority is not None
                    else priority_for(attraction.type, profile, None)
                )
                planned = PlannedItem(
                    attraction=attraction,
                    day=day_date,
                    start=start_sec,
                    priority=priority,
                    locked=item_in.locked,
                    reminders=reminders_for(attraction.type, resolved[1]),
                    item_id=None,
                )

            if not planned.attraction.is_custom:
                if planned.attraction.attraction_id in seen_catalog_ids:
                    raise AttractionAlreadyPlannedError("Attraction is already in the itinerary")
                seen_catalog_ids.add(planned.attraction.attraction_id)
            built_day.append(planned)
        items_by_day[day_date] = built_day

    lookup = RouteLookup(get_route_provider(session), generation_input.travel_mode)
    day_start_sec = to_seconds(generation_input.day_start_time)
    all_items: list[PlannedItem] = []

    for day_date in expected_dates:
        day_items = items_by_day[day_date]
        if day_date in reflow_set:
            pinned_ids = {
                item.item_id
                for item in day_items
                if item.locked
                and item.item_id is not None
                and item.item_id not in moved_set
                and current_items_by_id[item.item_id].day == day_date
            }
            reflow_day_sequence(day_items, day_start_sec, lookup.travel, pinned_ids)
        else:
            for item in day_items:
                _check_visit_time(expected_dates, item.attraction, day_date, item.start)
        all_items.extend(day_items)

    if edit is not None and all(item.item_id is not None for item in all_items):
        before_sig = sorted(
            (
                it.item_id,
                it.day,
                it.start,
                it.attraction.visit_duration_min,
                it.priority,
                it.locked,
            )
            for it in edit.items
        )
        after_sig = sorted(
            (
                it.item_id,
                it.day,
                it.start,
                it.attraction.visit_duration_min,
                it.priority,
                it.locked,
            )
            for it in all_items
        )
        if before_sig == after_sig:
            return _snapshot_from_saved(trip.id, edit.version_row, edit.item_rows, trip.updated_at)

    after_neighbours = _previous_neighbours_by_obj(all_items)
    for item in all_items:
        previous = after_neighbours.get(id(item))
        if previous is None:
            item.travel = None
        elif (
            item.item_id is None
            or previous.item_id is None
            or neighbours_before.get(item.item_id) != previous.item_id
            or item.travel is None
        ):
            item.travel = lookup.travel(previous.attraction, item.attraction)

    scheduled_ids = {item.attraction.attraction_id for item in all_items}
    unscheduled = [
        entry
        for entry in base_unscheduled
        if entry.attraction.attraction_id not in scheduled_ids
    ]

    new_version = 1 if record is None else record.current_version + 1
    _save_version(
        session,
        trip.id,
        record,
        new_version,
        now,
        input_snapshot,
        generation_input,
        all_items,
        unscheduled,
        "schedule_updated",
    )
    return _build_snapshot(
        trip.id,
        new_version,
        now,
        input_snapshot,
        generation_input,
        all_items,
        trip.updated_at,
        unscheduled,
        "schedule_updated",
    )


def remove_item(
    session: Session, trip: TripRead, item_id: int, expected_version: int
) -> ItinerarySnapshot:
    """Remove one visit (locked ones too) and save the next version.

    The logical item_id is never reused, so journal entries that pointed to
    it now resolve as "historical". The removed attraction is not put on the
    unscheduled list: the traveller removed it on purpose.
    """
    edit = _start_edit(session, trip, expected_version)
    if not any(item.item_id == item_id for item in edit.items):
        raise ItemNotFoundError("Itinerary item not found")
    edit.items = [item for item in edit.items if item.item_id != item_id]
    return _finish_edit(
        session, trip, edit, "item_removed", _unscheduled_from_row(edit.version_row)
    )
