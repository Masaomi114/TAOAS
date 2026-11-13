# Trips API contract

> Current implementation reference. The [agreed target contract](v1/shared.md) defines the implementation target alongside this runtime reference. Target HTTP operations still require implementation where marked.

`/api/trips` is the only shared entry point for trip data. Every endpoint below
uses `Depends(get_current_user)` from `app.core.auth`; users can only see and
change their own trips. Another user's trip returns 404, the same as a missing one.

| Endpoint | Request | Response |
| --- | --- | --- |
| `POST /api/trips` | `TripCreate` | 201, `TripRead` |
| `GET /api/trips` | none | 200, list of `TripRead` (oldest first) |
| `GET /api/trips/{trip_id}` | none | 200, `TripRead`; 404 if not found or not owned |
| `PATCH /api/trips/{trip_id}` | `TripUpdate` | 200, `TripRead`; 404 if not found or not owned |
| `DELETE /api/trips/{trip_id}` | none | 204, no body; 404 if not found or not owned |

`TripRead` fields: `id` (integer), `user_id` (integer, the owner), `origin`
(string), `destination` (string), `start_date` and `end_date` (ISO dates),
`travellers` (integer >= 1), `budget` (number >= 0), `currency` (string,
default `"MYR"`), `interests` (list of strings, e.g. `["nature", "local markets"]`),
`request_text` (the user's original free-text request, string or `null`),
`created_at` and `updated_at` (ISO 8601 datetimes).

`TripCreate` requires `origin`, `destination`, `start_date`, `end_date`, and
`budget`. `travellers` defaults to 1, `currency` to `"MYR"`, `interests` to `[]`,
and `request_text` to `null`. The owner always comes from the login, never from
the request body.

`TripUpdate` accepts any subset of the `TripCreate` fields; omitted fields stay
unchanged. Only `request_text` may be set to `null`.

Validation errors return 422. `end_date` must not be before `start_date`; a
PATCH that sends only one date is checked against the trip's stored other date.

Public functions in `app.trips.service`:

- `get_trip_for_user(session: Session, trip_id: int, user_id: int) -> TripRead | None`:
  return the trip if it exists and belongs to `user_id`, otherwise `None`.

Integration-lead scripts in `backend/scripts/` (currently `seed_demo.py`) are
infrastructure, not feature modules: they may also use this module's other
service functions (`create_trip`, `list_trips`, `update_trip`, `delete_trip`).
Feature modules use only the public function above.

The trips module owns the `trip_plan` table. Other modules use this contract;
they must not import `trips.models` or query its table directly.
