"""Place attractions into days (pure logic: no database, no HTTP of its own).

The algorithm ("priority-greedy-v1"), in plain words:

1. Locked activities stay exactly where they are.
2. The other attractions are placed one by one, high priority first, so the
   most important places get the best slots. Ties keep the request order.
3. For each attraction every gap on every day is tried. A gap fits when the
   visit, plus a rough travel guess to and from its neighbours, stays inside
   the day window and the known opening hours. Unknown opening hours do not
   block a slot, but they are never treated as "open all day" either: they
   are simply not checked (and shown as unavailable).
4. Among the gaps that fit, the cheapest one wins. Cost = the extra travel the
   attraction adds + DAY_LOAD_PENALTY_MIN for every activity already on that
   day, so nearby places end up together but days stay balanced. Days that
   already have MAX_ITEMS_PER_DAY activities are only used when nothing else fits.
5. An attraction that fits nowhere is still kept (never silently dropped):
   it goes after the last activity of the least busy day, and the conflict
   check then tells the user what to fix. Only when the user asked for it
   (overflow "unschedule") is it left out instead: then no day gets more than
   MAX_ITEMS_PER_DAY activities, and because high priority is placed first,
   the attractions left out are the lowest-priority ones. The service lists
   them in the version's "unscheduled" list, so they are never lost silently.
6. Afterwards real route times are looked up for neighbouring activities and
   unlocked activities are moved later when the travel time needs it.
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date

from app.itinerary.routing import TravelEstimate, planning_minutes
from app.itinerary.schemas import AttractionSnapshot, ReminderNote

ALGORITHM_VERSION = "priority-greedy-v1"

# More activities than this on one day creates a "too_many_activities" conflict.
MAX_ITEMS_PER_DAY = 4
# How strongly the scheduler prefers less busy days (minutes per activity).
DAY_LOAD_PENALTY_MIN = 30
# The last second of a day: activities never cross midnight.
LAST_SECOND_OF_DAY = 24 * 3600 - 1
# Default gap (minutes) inserted during manual board reflow when route time is unavailable.
REFLOW_FALLBACK_GAP_MIN = 15

PRIORITY_ORDER = {"high": 0, "medium": 1, "low": 2}


@dataclass
class PlannedItem:
    """One activity while a version is being built.

    item_id is None for a new activity until the service gives it an ID.
    start is local seconds after midnight.
    """

    attraction: AttractionSnapshot
    day: date
    start: int
    priority: str
    locked: bool
    reminders: list[ReminderNote]
    item_id: int | None = None
    travel: TravelEstimate | None = field(default=None)

    @property
    def end(self) -> int:
        """End time in seconds after midnight."""
        return self.start + self.attraction.visit_duration_min * 60


@dataclass(frozen=True)
class Choice:
    """An attraction to place, with its decided priority."""

    attraction: AttractionSnapshot
    priority: str
    reminders: list[ReminderNote]
    item_id: int | None = None
    # False for attractions the service picked itself (the request named none).
    requested: bool = True


@dataclass(frozen=True)
class DayWindow:
    """The part of each day the generator may plan, in seconds after midnight."""

    start: int
    end: int


def _seconds(hours_time) -> int:
    """Seconds after midnight of a datetime.time."""
    return hours_time.hour * 3600 + hours_time.minute * 60 + hours_time.second


def _items_on(items: list[PlannedItem], day: date) -> list[PlannedItem]:
    """The activities of one day, in time order."""
    return sorted((item for item in items if item.day == day), key=lambda item: item.start)


def _best_slot(
    choice: Choice,
    dates: list[date],
    items: list[PlannedItem],
    window: DayWindow,
    mode: str,
    day_limit: int | None = None,
) -> tuple[date, int] | None:
    """Return the cheapest (day, start) that fits, or None if nothing fits.

    With day_limit, days that already have that many activities are skipped.
    """
    attraction = choice.attraction
    duration = attraction.visit_duration_min * 60
    hours = attraction.opening_hours
    best_key: tuple | None = None
    best_slot: tuple[date, int] | None = None

    for day in dates:
        day_items = _items_on(items, day)
        if day_limit is not None and len(day_items) >= day_limit:
            continue
        # Gap number i is between day_items[i - 1] and day_items[i].
        for position in range(len(day_items) + 1):
            previous = day_items[position - 1] if position > 0 else None
            following = day_items[position] if position < len(day_items) else None

            travel_in = planning_minutes(previous.attraction, attraction, mode) if previous else 0
            travel_out = planning_minutes(attraction, following.attraction, mode) if following else 0
            earliest = (previous.end if previous else window.start) + travel_in * 60
            latest_end = (following.start - travel_out * 60) if following else window.end
            latest_end = min(latest_end, window.end)
            if hours is not None:
                earliest = max(earliest, _seconds(hours.open_time))
                latest_end = min(latest_end, _seconds(hours.close_time))
            if earliest + duration > latest_end:
                continue

            # Extra travel this attraction adds compared with going straight on.
            direct = (
                planning_minutes(previous.attraction, following.attraction, mode)
                if previous and following
                else 0
            )
            added_travel = travel_in + travel_out - direct
            is_full = len(day_items) >= MAX_ITEMS_PER_DAY
            cost = added_travel + DAY_LOAD_PENALTY_MIN * len(day_items)
            key = (is_full, cost, day, earliest)
            if best_key is None or key < best_key:
                best_key = key
                best_slot = (day, earliest)
    return best_slot


def _fallback_slot(
    choice: Choice, dates: list[date], items: list[PlannedItem], window: DayWindow, mode: str
) -> tuple[date, int]:
    """Where to keep an attraction that fits nowhere: after the least busy day's last item."""
    day = min(dates, key=lambda candidate: (len(_items_on(items, candidate)), candidate))
    day_items = _items_on(items, day)
    if day_items:
        last = day_items[-1]
        start = last.end + planning_minutes(last.attraction, choice.attraction, mode) * 60
    else:
        start = window.start
    # Never cross midnight: start early enough to end the same day.
    latest_start = LAST_SECOND_OF_DAY - choice.attraction.visit_duration_min * 60
    return day, max(0, min(start, latest_start))


def place_choices(
    dates: list[date],
    fixed_items: list[PlannedItem],
    choices: list[Choice],
    window: DayWindow,
    mode: str,
    left_out: list[Choice] | None = None,
) -> list[PlannedItem]:
    """Return fixed_items plus the choices placed into days (steps 1-5 above).

    left_out=None keeps every choice (step 5). With a list, a choice that does
    not fit within the day window, the opening hours and MAX_ITEMS_PER_DAY is
    appended to that list instead of being placed.
    """
    items = list(fixed_items)
    if not dates:
        return items
    ordered = sorted(choices, key=lambda choice: PRIORITY_ORDER[choice.priority])
    for choice in ordered:
        if left_out is not None:
            slot = _best_slot(choice, dates, items, window, mode, day_limit=MAX_ITEMS_PER_DAY)
            if slot is None:
                left_out.append(choice)
                continue
        else:
            slot = _best_slot(choice, dates, items, window, mode)
        if slot is None:
            slot = _fallback_slot(choice, dates, items, window, mode)
        day, start = slot
        items.append(
            PlannedItem(
                attraction=choice.attraction,
                day=day,
                start=start,
                priority=choice.priority,
                locked=False,
                reminders=choice.reminders,
                item_id=choice.item_id,
            )
        )
    return items


def apply_travel_times(
    items: list[PlannedItem],
    get_travel: Callable[[AttractionSnapshot, AttractionSnapshot], TravelEstimate],
    move_unlocked: bool,
) -> None:
    """Fill in each activity's travel from the previous one (step 6 above).

    With move_unlocked=True an unlocked activity that starts too soon after
    its neighbour is moved later, as long as it still ends the same day.
    The first activity of a day gets travel None ("not applicable").
    """
    for day in sorted({item.day for item in items}):
        day_items = _items_on(items, day)
        for index, item in enumerate(day_items):
            if index == 0:
                item.travel = None
                continue
            previous = day_items[index - 1]
            item.travel = get_travel(previous.attraction, item.attraction)
            if not move_unlocked or item.locked or item.travel.minutes is None:
                continue
            needed_start = previous.end + item.travel.minutes * 60
            latest_start = LAST_SECOND_OF_DAY - item.attraction.visit_duration_min * 60
            if item.start < needed_start <= latest_start:
                item.start = needed_start

    if move_unlocked:
        # Moving items may change who follows whom; refresh once more without moving.
        apply_travel_times(items, get_travel, move_unlocked=False)


def _gap_seconds_between(
    previous: PlannedItem,
    current: PlannedItem,
    get_travel: Callable[[AttractionSnapshot, AttractionSnapshot], TravelEstimate],
) -> int:
    """Gap in seconds used by board Smart Auto-Reflow between two adjacent stops."""
    estimate = get_travel(previous.attraction, current.attraction)
    if estimate.status == "available" and estimate.minutes is not None:
        return estimate.minutes * 60
    return REFLOW_FALLBACK_GAP_MIN * 60


def reflow_day_sequence(
    ordered_items: list[PlannedItem],
    day_start_seconds: int,
    get_travel: Callable[[AttractionSnapshot, AttractionSnapshot], TravelEstimate],
    pinned_item_ids: set[int] | None = None,
) -> None:
    """Smart Auto-Reflow: assign chronological start times in the user's dragged order.

    - Items whose item_id is in pinned_item_ids (unmoved locked visits) keep their
      existing start time.
    - If unpinned items are placed before the first pinned visit and would overrun
      it starting from day_start_seconds, the leading block shifts earlier (down to
      00:00) so dragging a stop above a morning lock actually places it earlier.
    - Every unpinned visit starts after the preceding visit plus travel (or a 15-min
      buffer when route time is unavailable), clamped so it finishes before midnight.
    """
    if not ordered_items:
        return
    pinned = pinned_item_ids or set()

    def is_pinned(item: PlannedItem) -> bool:
        return item.item_id is not None and item.item_id in pinned

    # Check whether a leading unpinned prefix sits before the first pinned anchor.
    first_pinned_idx = next(
        (idx for idx, item in enumerate(ordered_items) if is_pinned(item)),
        None,
    )
    cursor = day_start_seconds
    if first_pinned_idx is not None and first_pinned_idx > 0:
        anchor = ordered_items[first_pinned_idx]
        prefix = ordered_items[:first_pinned_idx]
        span = sum(item.attraction.visit_duration_min * 60 for item in prefix)
        for prev_item, next_item in zip(prefix, prefix[1:] + [anchor]):
            span += _gap_seconds_between(prev_item, next_item, get_travel)
        if cursor + span > anchor.start:
            cursor = max(0, anchor.start - span)

    previous: PlannedItem | None = None
    for item in ordered_items:
        duration = item.attraction.visit_duration_min * 60
        latest_start = max(0, LAST_SECOND_OF_DAY - duration)
        if is_pinned(item):
            item.start = max(0, min(item.start, latest_start))
            cursor = max(cursor, item.end)
            previous = item
            continue

        if previous is not None:
            needed = previous.end + _gap_seconds_between(previous, item, get_travel)
            start = max(cursor, needed)
        else:
            start = cursor
        item.start = max(0, min(start, latest_start))
        cursor = item.end
        previous = item
