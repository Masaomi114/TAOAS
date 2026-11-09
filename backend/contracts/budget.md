# Budget API contract

> Current implementation reference. The [agreed target contract](v1/budget.md) supersedes the open questions below. Target HTTP operations still require implementation where marked.

`/api/budget` estimates trip costs and compares them with the trip budget.
Every endpoint below uses `Depends(get_current_user)` from `app.core.auth` and
looks up the trip with `app.trips.service.get_trip_for_user()`. A missing trip
or another user's trip returns 404 `{"detail": "Trip not found"}`. Without
login they return 401. `GET /api/budget/ping` stays public.

| Endpoint | Request | Response |
| --- | --- | --- |
| `POST /api/budget/estimate` | `EstimateRequest` | 200, `BudgetEstimate`; 404 if trip not found; 422 for invalid input |
| `GET /api/budget/{trip_id}` | none | 200, `BudgetEstimate` (latest estimate); 404 if trip not found |

All schemas are in `app/budget/schemas.py`. Field-level descriptions and
examples are also in [openapi.json](openapi.json) and at `/docs`.

## Request fields

`EstimateRequest`:

- `trip_id` (integer).
- `transport_mode` (optional): one of `"car"`, `"bus"`, `"train"`,
  `"flight"`, `"ferry"`. When it is omitted, the service picks a default.
- `accommodation_price_per_night` (optional, number >= 0): entered by the user.
- `transport_price` (optional, number >= 0): the total transport price entered
  by the user.

## Response fields

`BudgetEstimate`:

- `trip_id`, `currency` (from the trip), `budget` (from the trip),
  `estimated_at` (ISO 8601 datetime).
- `transport`: `{amount, is_estimate, source, details}`.
- `accommodation`: `{amount, nights, is_estimate, source, location,
  location_status}`. `location` is `{name, lat, lng}` or `null`. When it is
  `null`, `location_status` is `"unavailable"`.
- `total`, `difference`, `over_budget`.

The service must always follow these rules:

- `nights` = `end_date - start_date` in days (0 for a same-day trip).
- `accommodation.amount` = price per night × `nights`.
- `total` = `transport.amount + accommodation.amount`.
- `difference` = `budget - total` (negative when over budget).
- `over_budget` = `total > budget`.
- A price entered by the user is used exactly, with `is_estimate: false` and
  `source: "user_input"`. Any other amount has `is_estimate: true` and names
  its `source` (AGENTS.md rule 6).
- All amounts use the trip's currency. Amounts are rounded to 2 decimals.

## Public functions in `app.budget.service`

- `get_latest_estimate(session: Session, trip: TripRead) -> BudgetEstimate`:
  the same data as `GET /{trip_id}`, for the itinerary module. The caller must
  look up `trip` with `get_trip_for_user()` first.

## Stub status

- **Real now:** login and trip checks (401/404), input validation (422), and
  all of the arithmetic above, including user-entered prices.
- **Still fake:** default prices. Transport is a fixed fare per person, one
  way (car 50, bus 60, train 80, flight 250, ferry 70) × travellers × 2.
  Accommodation is 150 per night. These defaults use the source
  `"Example ... (stub)"`. They ignore the currency and assume the trip's own
  currency.
- `accommodation.location` is always `null` with `location_status:
  "unavailable"`, because the stub has no hotel data.
- `GET /{trip_id}` does not return a saved estimate. It recalculates with
  default prices every time, so prices the user entered earlier are not kept.
- Nothing is stored. The stub does not create tables.

## Open questions for review

- Please confirm the status field `accommodation.location_status` (next to
  `accommodation.location`).
- Is `transport_price` the total for all travellers and both directions (the
  current assumption), or a price per person?
- Should accommodation cost depend on the number of travellers (rooms needed)?
- What should the default transport mode be when none is given?
- How should prices be converted when the price source uses a different
  currency from the trip?
- Should `GET /{trip_id}` return 404 when no estimate has been saved yet,
  instead of calculating one?
