# Budget API contract

> Current implementation reference. In `v1.0.0`, the frontend Budget module and cross-module M3/M4 readers use the persisted `/api/budget/v1/*` endpoints documented in [Persisted snapshot & ledger API (`/api/budget/v1`)](#persisted-snapshot--ledger-api-apibudgetv1) below (`0008`–`0009` migrations) and [v1/budget.md](v1/budget.md); the unprefixed `/api/budget/*` endpoints remain stateless legacy compatibility routes.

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
- All amounts use the trip's currency. The current service uses Python `round`
  for calculated accommodation and totals; a user-entered transport amount is
  preserved as submitted. Decimal HALF_UP rules belong to the separate v1 target.

## Public functions in `app.budget.service`

- `get_latest_estimate(session: Session, trip: TripRead) -> BudgetEstimate`:
  the same data as `GET /{trip_id}`, for the itinerary module. The caller must
  look up `trip` with `get_trip_for_user()` first.
- `record_itinerary_expense(session, trip_id, user_id, data) -> BudgetExpenseRead`:
  the itinerary module can use this function to add local transport, attraction,
  or activity expenses without importing budget models. The function verifies
  trip ownership, validates user-entered description length up to 1000
  characters, and prepends `[Module 3] ` afterward so stored/returned
  descriptions may exceed 1000 characters.

## Legacy compatibility route (`/api/budget/*`) status

> Applies only to the unprefixed `/api/budget/estimate` and `GET /api/budget/{trip_id}` routes above. Persisted snapshots, category plans, and the Expense Ledger live under `/api/budget/v1/*` below.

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

## Target implementation

The earlier open questions are resolved in [v1 decisions](v1/decisions.md).
Use the [module target contract](v1/budget.md) for new implementation and
acceptance; the runtime behavior described above remains unchanged until the
coordinated endpoint transition.

## Persisted snapshot & ledger API (`/api/budget/v1`)

The additive snapshot implementation is currently available under the explicit
`/api/budget/v1` prefix so existing clients keep their original response shape:

| Endpoint | Behavior |
| --- | --- |
| `POST /api/budget/v1/estimate` | Save an immutable estimate snapshot; returns 409 when optional `expected_currency` disagrees with the current trip currency. |
| `GET /api/budget/v1/{trip_id}` | Read the latest saved snapshot; 404 before the first save. |
| `GET /api/budget/v1/{trip_id}/estimates` | Read stable cursor-paginated history. |
| `GET /api/budget/v1/{trip_id}/estimates/{estimate_id}` | Read one snapshot owned by that trip. |
| `POST /api/budget/v1/{trip_id}/plan` | Save three separate category budgets and adult/minor counts. |
| `GET /api/budget/v1/{trip_id}/plan` | Read the saved category budgets. |
| `POST /api/budget/v1/{trip_id}/expenses` | Add an income or expense row. |
| `GET /api/budget/v1/{trip_id}/expenses` | List the trip ledger. |
| `PATCH /api/budget/v1/{trip_id}/expenses/{expense_id}` | Edit a row within the trip ledger. |
| `DELETE /api/budget/v1/{trip_id}/expenses/{expense_id}` | Delete a row within the trip ledger. |
| `GET /api/budget/v1/{trip_id}/summary` | Read income, expenses, category totals, and remaining budgets. |
| `POST /api/budget/v1/recommendations/transport` | Search flight/train fares independently. |
| `POST /api/budget/v1/recommendations/accommodation` | Search hotel/homestay listings independently. |

This version has no flight, train, hotel, or homestay price provider configured.
Without a user-entered amount, it returns an unavailable value and does not use
the legacy demonstration fares. The route prefix can be removed only as part of
the coordinated transition to the target paths in `contracts/v1/budget.md`.
Category per-person values use the adult count only. Ledger records can be
associated with a traveller by name; this does not create traveller accounts
or grant separate permissions. Records include `expense_date`; creates default
to the current UTC date when omitted, and authorized users may edit it.
The two recommendation endpoints are independent. Fare quotes represent a
whole-party return trip. Stay quotes declare their price basis; without assigned
stay dates, per-night prices are not compared with the whole-trip budget.
