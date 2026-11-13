# Itinerary API contract

> Current implementation reference. The [agreed target contract](v1/itinerary.md) supersedes the open questions below. Target HTTP operations still require implementation where marked.

`/api/itinerary` builds a day-by-day plan for a trip and checks it for
conflicts. Every endpoint below uses `Depends(get_current_user)` from
`app.core.auth` and looks up the trip with
`app.trips.service.get_trip_for_user()`. A missing trip or another user's trip
returns 404 `{"detail": "Trip not found"}`. Without login they return 401.
`GET /api/itinerary/ping` stays public.

| Endpoint | Request | Response |
| --- | --- | --- |
| `POST /api/itinerary/generate` | `GenerateRequest` | 200, `Itinerary`; 404 if trip not found |
| `GET /api/itinerary/{trip_id}` | none | 200, `Itinerary` (current version); 404 if trip not found |
| `PATCH /api/itinerary/{trip_id}/items/{item_id}` | `ItemUpdate` | 200, `Itinerary` with conflicts checked again; 404 if trip or item not found (`"Itinerary item not found"`); 422 if `day` is outside the trip |

All schemas are in `app/itinerary/schemas.py`. Field-level descriptions and
examples are also in [openapi.json](openapi.json) and at `/docs`.

## Request fields

`GenerateRequest`: `trip_id` (integer) and `attractions`, a list of
`{attraction_id (string), user_priority (optional: 1, 2 or 3)}`. The list may
be empty, in which case the service chooses the attractions.
`user_priority` 1 means `"high"`, 2 means `"medium"`, 3 means `"low"`.

`ItemUpdate` (all optional; omitted fields stay unchanged):

- `day` (ISO date): moves the item to this date. It must be within the trip
  dates, otherwise the API returns 422.
- `start_time` (`HH:MM:SS`): moves the start. `end_time` moves too, so the
  visit length stays the same.
- `locked` (boolean): `true` stops the generator from moving the item.

## Response fields

`Itinerary`: `{trip_id, version, days, conflicts, generated_at}`.

- `version` starts at 1 and goes up by 1 every time the itinerary changes.
- `days` has one entry per date from `start_date` to `end_date`, in order:
  `{date, items}`. A day may have no items. Items are sorted by `start_time`.
- Each item is `{item_id, attraction, start_time, end_time,
  travel_time_from_previous_min, travel_time_status, travel_time_source,
  priority, locked, reminders}`.
  - `item_id` is unique within the itinerary. The journal module uses it as
    `itinerary_item_id`.
  - `attraction` is `{attraction_id, name, type, lat, lng, opening_hours,
    opening_hours_status, visit_duration_min}`. `type` is one of
    `"cultural"`, `"historical"`, `"natural"`, `"protected_area"`,
    `"wildlife"`, `"market"`, `"other"`. `opening_hours` is
    `{open_time, close_time}` or `null`. When it is `null`,
    `opening_hours_status` is `"unavailable"`.
  - `travel_time_from_previous_min` is an estimate in minutes or `null`.
    `travel_time_status` is `"not_applicable"` for the first item of a day,
    `"unavailable"` when no estimate could be retrieved, and `"available"`
    otherwise. Only when it is available are the minutes and
    `travel_time_source` filled in.
  - `priority` is `"high"`, `"medium"` or `"low"`.
  - `reminders` is a list of responsible-travel reminders. It is never empty
    for `historical`, `protected_area` and `wildlife` attractions.
- `conflicts` is a list of `{type, item_ids, message}`. `type` is one of:
  - `"overlap"`: an item starts before the previous one ends.
  - `"insufficient_travel_time"`: the gap is shorter than the travel time.
  - `"too_many_activities"`: more than 4 items on one day.
  - `"outside_opening_hours"`: a visit starts before opening or ends after
    closing.

  Unknown opening hours or travel times are never reported as conflicts,
  because missing data is not treated as good or bad (AGENTS.md rule 5).

## Public functions in `app.itinerary.service`

- `get_itinerary(session: Session, trip: TripRead) -> Itinerary`: the same
  data as `GET /{trip_id}`. The caller must look up `trip` with
  `get_trip_for_user()` first.
- `find_conflicts(days) -> list[Conflict]` and `refresh_travel_times(day)`: real
  helpers that the full implementation can keep.

## Stub status

- **Real now:** login and trip checks (401/404), validation (422), one day per
  trip date, priority mapping, reminders, conflict checking, and `PATCH`
  changes (time, day, lock, and the version going up).
- **Still fake:**
  - The attractions come from five built-in examples
    (`attr-old-town`, `attr-nature-park`, `attr-museum`, `attr-bird-park`,
    `attr-night-market`). Their names start with the trip destination, but
    their coordinates are always near Penang. Unknown `attraction_id`s
    become a generic `"other"` attraction with unknown opening hours.
  - The night market always has `opening_hours: null` with status
    `"unavailable"`.
  - Scheduling is three fixed slots per day (09:00, 13:00, 16:00) and fills
    days in order.
  - Travel time is a straight-line estimate at 30 km/h plus 10 minutes, with
    the source `"Example straight-line estimate (stub)"`.
- Nothing is saved. `GET` always returns the example itinerary built from all
  five example attractions (version 1). Day 1 of this example has an
  `insufficient_travel_time` and an `outside_opening_hours` conflict. `PATCH`
  edits that example and returns version 2. `POST /generate` does not change
  what `GET` returns.
- The stub does not create tables.

## Open questions for review

- Please confirm the status fields `attraction.opening_hours_status` (next to
  `opening_hours`) and `travel_time_status` (next to
  `travel_time_from_previous_min`; it may also be `"not_applicable"` for the
  first item of a day).
- Where does the attraction list come from (the destination module, an
  external places API, or a table owned by this module)? This decides the
  format of `attraction_id`.
- Should `GET /{trip_id}` return 404 before an itinerary has been generated?
- Should `/generate` keep `locked` items from the previous version in place?
- Is 4 the right limit for `too_many_activities`, and should it depend on
  visit length instead?
- Should moving an item to a day with an empty time slot also pick a new
  `start_time` automatically?
