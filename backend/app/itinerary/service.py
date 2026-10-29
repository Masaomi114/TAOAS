"""Business logic for the itinerary module.

The router looks up the trip with app.trips.service.get_trip_for_user and
passes it in. Functions also receive the database session so the real
implementation can save itineraries; the stubs never use it.

Functions marked "# STUB: replace with real implementation" use an example
attraction list and do not save anything. The helpers that check conflicts
and travel times are real logic that the full implementation can keep.

Public function for other modules (documented in contracts/itinerary.md):
get_itinerary().
"""

import math
from datetime import date, datetime, time, timedelta, timezone

from sqlmodel import Session

from app.itinerary.schemas import (
    Attraction,
    AttractionChoice,
    Conflict,
    Itinerary,
    ItineraryDay,
    ItineraryItem,
    ItemUpdate,
    OpeningHours,
    PingResponse,
)
from app.trips.schemas import TripRead

# More items than this on one day creates a "too_many_activities" conflict.
MAX_ITEMS_PER_DAY = 4

# Responsible-travel reminders shown for sensitive kinds of places.
REMINDERS: dict[str, list[str]] = {
    "historical": [
        "Do not touch, climb on, or write on historical structures.",
        "Take your rubbish with you.",
    ],
    "protected_area": [
        "Stay on marked trails and do not pick plants.",
        "Take your rubbish with you.",
    ],
    "wildlife": [
        "Keep a safe distance from wildlife and do not feed animals.",
        "Take your rubbish with you.",
    ],
}

PRIORITY_BY_USER_CHOICE = {1: "high", 2: "medium", 3: "low"}

# ----- Example data (stub only) -----

STUB_TRAVEL_SOURCE = "Example straight-line estimate (stub)"

# Planned start times for the first, second, and third item of each day.
STUB_SLOT_TIMES = [time(9, 0), time(13, 0), time(16, 0)]

# Example attractions (stub only). "hours" is (open, close), or None when the
# opening hours are unknown.
STUB_ATTRACTIONS: dict[str, dict] = {
    "attr-old-town": {
        "name": "Old Town Heritage Walk",
        "type": "historical",
        "lat": 5.4141,
        "lng": 100.3288,
        "hours": (time(9, 0), time(18, 0)),
        "visit_duration_min": 120,
    },
    "attr-nature-park": {
        "name": "National Park Trail",
        "type": "protected_area",
        "lat": 5.4600,
        "lng": 100.2050,
        "hours": (time(7, 0), time(17, 0)),
        "visit_duration_min": 180,
    },
    "attr-museum": {
        "name": "State Museum",
        "type": "cultural",
        "lat": 5.4190,
        "lng": 100.3360,
        "hours": (time(9, 0), time(17, 0)),
        "visit_duration_min": 90,
    },
    "attr-bird-park": {
        "name": "Bird Sanctuary",
        "type": "wildlife",
        "lat": 5.3990,
        "lng": 100.3990,
        "hours": (time(9, 0), time(18, 0)),
        "visit_duration_min": 120,
    },
    "attr-night-market": {
        "name": "Night Market",
        "type": "market",
        "lat": 5.4040,
        "lng": 100.3100,
        "hours": None,
        "visit_duration_min": 90,
    },
}


def utc_now() -> datetime:
    """Return the current UTC time."""
    return datetime.now(timezone.utc)


def get_ping() -> PingResponse:
    """Return this module's availability response."""
    return PingResponse()


# ----- Small time helpers -----


def to_minutes(value: time) -> int:
    """Convert a time of day to minutes after midnight."""
    return value.hour * 60 + value.minute


def from_minutes(minutes: int) -> time:
    """Convert minutes after midnight to a time, capped at 23:59."""
    minutes = max(0, min(minutes, 23 * 60 + 59))
    return time(minutes // 60, minutes % 60)


def trip_dates(trip: TripRead) -> list[date]:
    """Return every date from start_date to end_date, inclusive."""
    day_count = (trip.end_date - trip.start_date).days + 1
    return [trip.start_date + timedelta(days=offset) for offset in range(day_count)]


# ----- Real logic: travel times and conflicts -----


def _estimate_travel_minutes(start: Attraction, end: Attraction) -> int:
    """Estimate travel time from straight-line distance at 30 km/h, plus 10 min.

    # STUB: replace with real implementation (a routes API)
    """
    # Haversine formula: distance between two points on Earth in km.
    lat1, lat2 = math.radians(start.lat), math.radians(end.lat)
    d_lat = lat2 - lat1
    d_lng = math.radians(end.lng - start.lng)
    a = math.sin(d_lat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(d_lng / 2) ** 2
    distance_km = 6371 * 2 * math.asin(math.sqrt(a))
    return round(distance_km / 30 * 60) + 10


def refresh_travel_times(day: ItineraryDay) -> None:
    """Sort a day's items by start time and recalculate travel times."""
    day.items.sort(key=lambda item: item.start_time)
    for index, item in enumerate(day.items):
        if index == 0:
            item.travel_time_from_previous_min = None
            item.travel_time_status = "not_applicable"
            item.travel_time_source = None
        else:
            previous = day.items[index - 1]
            item.travel_time_from_previous_min = _estimate_travel_minutes(
                previous.attraction, item.attraction
            )
            item.travel_time_status = "available"
            item.travel_time_source = STUB_TRAVEL_SOURCE


def find_conflicts(days: list[ItineraryDay]) -> list[Conflict]:
    """Check every day for overlaps, tight travel, too many items, and closed places.

    Items whose opening hours or travel time are unknown are not checked for
    that rule, because missing data is never treated as good or bad.
    """
    conflicts: list[Conflict] = []
    for day in days:
        items = sorted(day.items, key=lambda item: item.start_time)

        if len(items) > MAX_ITEMS_PER_DAY:
            conflicts.append(
                Conflict(
                    type="too_many_activities",
                    item_ids=[item.item_id for item in items],
                    message=f"{len(items)} activities on {day.date}; "
                    f"the limit is {MAX_ITEMS_PER_DAY}.",
                )
            )

        for previous, current in zip(items, items[1:]):
            gap = to_minutes(current.start_time) - to_minutes(previous.end_time)
            if gap < 0:
                conflicts.append(
                    Conflict(
                        type="overlap",
                        item_ids=[previous.item_id, current.item_id],
                        message=f"{previous.attraction.name} and "
                        f"{current.attraction.name} overlap on {day.date}.",
                    )
                )
            elif (
                current.travel_time_from_previous_min is not None
                and gap < current.travel_time_from_previous_min
            ):
                conflicts.append(
                    Conflict(
                        type="insufficient_travel_time",
                        item_ids=[previous.item_id, current.item_id],
                        message=f"Only {gap} min to travel from "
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
    return conflicts


# ----- Stub itinerary building -----


def _get_attraction(attraction_id: str, destination: str) -> Attraction:
    """Look up an attraction in the example list.

    # STUB: replace with real implementation
    Unknown IDs become a generic attraction with unknown opening hours.
    """
    if attraction_id not in STUB_ATTRACTIONS:
        return Attraction(
            attraction_id=attraction_id,
            name=f"{destination} attraction {attraction_id}",
            type="other",
            lat=5.4141,
            lng=100.3288,
            opening_hours=None,
            opening_hours_status="unavailable",
            visit_duration_min=60,
        )

    example = STUB_ATTRACTIONS[attraction_id]
    opening_hours = None
    if example["hours"] is not None:
        open_time, close_time = example["hours"]
        opening_hours = OpeningHours(open_time=open_time, close_time=close_time)
    return Attraction(
        attraction_id=attraction_id,
        name=f"{destination} {example['name']}",
        type=example["type"],
        lat=example["lat"],
        lng=example["lng"],
        opening_hours=opening_hours,
        opening_hours_status="available" if opening_hours else "unavailable",
        visit_duration_min=example["visit_duration_min"],
    )


def _build_itinerary(
    trip: TripRead, choices: list[AttractionChoice], version: int
) -> Itinerary:
    """Spread the chosen attractions over the trip days, three per day.

    # STUB: replace with real implementation
    Extra attractions are added to the last day.
    """
    days = [ItineraryDay(date=day, items=[]) for day in trip_dates(trip)]
    for index, choice in enumerate(choices):
        attraction = _get_attraction(choice.attraction_id, trip.destination)
        day = days[min(index // len(STUB_SLOT_TIMES), len(days) - 1)]
        position = len(day.items)
        if position < len(STUB_SLOT_TIMES):
            start = to_minutes(STUB_SLOT_TIMES[position])
        else:
            start = to_minutes(day.items[-1].end_time) + 30
        day.items.append(
            ItineraryItem(
                item_id=index + 1,
                attraction=attraction,
                start_time=from_minutes(start),
                end_time=from_minutes(start + attraction.visit_duration_min),
                travel_time_from_previous_min=None,
                priority=PRIORITY_BY_USER_CHOICE.get(choice.user_priority, "medium"),
                locked=False,
                reminders=REMINDERS.get(attraction.type, []),
            )
        )

    for day in days:
        refresh_travel_times(day)
    return Itinerary(
        trip_id=trip.id,
        version=version,
        days=days,
        conflicts=find_conflicts(days),
        generated_at=utc_now(),
    )


def generate_itinerary(
    session: Session, trip: TripRead, attractions: list[AttractionChoice]
) -> Itinerary:
    """Create an itinerary from the chosen attractions.

    # STUB: replace with real implementation
    When no attractions are chosen the stub uses its example list.
    The stub does not save the result.
    """
    if not attractions:
        attractions = [AttractionChoice(attraction_id=key) for key in STUB_ATTRACTIONS]
    return _build_itinerary(trip, attractions, version=1)


def get_itinerary(session: Session, trip: TripRead) -> Itinerary:
    """Return the trip's current itinerary.

    Other modules may call this function with a trip they already looked up
    through app.trips.service.get_trip_for_user().
    # STUB: replace with real implementation
    The stub has nothing saved, so it returns the example itinerary. With the
    example data, day 1 has an insufficient_travel_time conflict.
    """
    choices = [AttractionChoice(attraction_id=key) for key in STUB_ATTRACTIONS]
    choices[0].user_priority = 1
    return _build_itinerary(trip, choices, version=1)


class DayOutsideTripError(ValueError):
    """Raised when an item is moved to a date outside the trip."""


def update_item(
    session: Session, trip: TripRead, item_id: int, changes: ItemUpdate
) -> Itinerary | None:
    """Move, re-time, or lock one item and re-check conflicts.

    Returns None when item_id is not in the itinerary.
    Raises DayOutsideTripError when changes.day is outside the trip dates.
    # STUB: replace with real implementation
    The stub edits the example itinerary and does not save the result.
    """
    itinerary = get_itinerary(session, trip)

    found_day: ItineraryDay | None = None
    found_item: ItineraryItem | None = None
    for day in itinerary.days:
        for item in day.items:
            if item.item_id == item_id:
                found_day, found_item = day, item
    if found_day is None or found_item is None:
        return None

    if changes.start_time is not None:
        start = to_minutes(changes.start_time)
        found_item.start_time = from_minutes(start)
        found_item.end_time = from_minutes(start + found_item.attraction.visit_duration_min)
    if changes.locked is not None:
        found_item.locked = changes.locked
    if changes.day is not None and changes.day != found_day.date:
        target = next((d for d in itinerary.days if d.date == changes.day), None)
        if target is None:
            raise DayOutsideTripError("day must be within the trip dates")
        found_day.items.remove(found_item)
        target.items.append(found_item)

    for day in itinerary.days:
        refresh_travel_times(day)
    itinerary.conflicts = find_conflicts(itinerary.days)
    itinerary.version += 1
    itinerary.generated_at = utc_now()
    return itinerary
