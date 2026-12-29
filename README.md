# TAOAS — Travel All-in-One Assistant System

The full team's [target API contract v1](backend/contracts/v1/README.md) includes
the agreed business rules, module schemas, OpenAPI design and contract tests.

TAOAS helps you plan a trip in one place: choose and score a destination,
estimate the budget, build a day-by-day itinerary and keep a travel journal.
It is a university group project (CAT304W Group 3) with a FastAPI backend and
a React + TypeScript frontend.

**Current release: TAOAS v1.1.0 (`1.1.0`)**; **latest published GitHub Release
zip: `TAOAS-v1.1.0-windows-x64.zip`**. All four travel modules (M1 Destination,
M2 Budget, M3 Itinerary, M4 Journal & Travel Moments) are integrated end-to-end
around a single `tripId` on the unified Material Design 3 desktop interface
(full PR-by-PR version history from `0.0.1-ea` through `1.1.0` is tracked in
[Versions.md](Versions.md)):

- **Destination (M1)** is complete: AI travel consultant (DeepSeek) with shared
  trip draft (`manual edits win`), searchable 16-state/territory Malaysian
  destination catalog (67 standard names + 28 aliases), live Open-Meteo weather
  or climate normals, GDELT / U.S. State Department advisories (skipping undated
  records), saved-trip direct goal checks, fixed-date multi-destination
  comparisons, and confirmed destination switching.
- **Budget (M2)** is complete: immutable persisted transport + accommodation
  cost snapshots (`POST /api/budget/v1/estimate`), category budget allocation,
  independent **Expense Ledger** (`POST /api/budget/v1/{trip_id}/expenses`),
  currency-change `409` concurrency guard, and read-only cross-module summary
  cards in M3 and M4 separating Trip Limit, Estimate, and Recorded Expenses.
- **Itinerary (M3)** is complete: 3-day parallel Kanban board + Timeline toggle,
  day-by-day plans from a Malaysia-wide catalog of 435 attractions across 95
  destination names plus reusable trip-scoped **Custom Places** (`0013`) with
  optional Malaysia geocoding, drag-and-drop **Smart Auto-Reflow**, inline
  Quick-Add (`A` / `/` / `Ctrl+K`), `±15m` micro-controls & keyboard shortcuts,
  session `Ctrl+Z` / `Ctrl+Y` Undo & Redo, SDG 12 responsible travel reminders,
  saved versions, cross-destination conflict `replan`, and road travel times
  from openrouteservice (or honest `Unavailable` status when coordinates/routes
  are missing).
- **Journal & Community (M4)** is complete: 3-day parallel `TripOverviewPanel`
  with `>3`-day group paging, verified stop-linked posts, WebP photos, 5-version
  AI caption `History` with grouped manual-edit `Undo`, public **Travel
  Moments** feed (`/moments`, pre-seeded with 20 Malaysia sample stories on
  first launch; guest read-only + member likes & comments),
  single-post share snapshots, and MYT-grouped **Share Entire Trip** albums with
  independent revocation.
- Real sign-in and sign-up with per-user data (built-in demo/admin account
  `test@taoas.local`, password `123456`), Oracle 11g Thick support and the
  target v1 contracts.

See [Versions.md](Versions.md) (Chinese PR-by-PR milestone ledger), the
[changelog](CHANGELOG.md) and the [v1.1.0 release notes](docs/releases/v1.1.0.md).

## Download the Windows app

1. Open the project's **Releases** page on GitHub and download
   `TAOAS-v1.1.0-windows-x64.zip` from the latest release.
2. Extract the zip, open the `TAOAS` folder and double-click `TAOAS.exe`.
   A DeepSeek API setup dialog opens first so you can paste your API key (or
   skip to run without AI), and then your browser opens TAOAS. No Python,
   Node.js or Git needed.
3. If Windows says "Windows protected your PC", click **More info**, then
   **Run anyway** (the app is not code-signed yet).
4. Sign in with `test@taoas.local` and password `123456`, or register your
   own account.

Data is stored in `%LOCALAPPDATA%\TAOAS`. Run `TAOAS.exe --seed-demo` for demo
trips and `TAOAS.exe --reset-data` to start over. For a demo computer, follow
[docs/demo-setup.md](docs/demo-setup.md).

## Modules and owners

| Module | What it does | Status in v0.1.0 EA | Status in v1.1.0 (`main` & `dev`) | Owner |
| --- | --- | --- | --- | --- |
| Destination (`/api/destination`) | AI consultation, scores the destination, compares alternatives | Stub | Real: DeepSeek consultation + shared draft, 95-key Malaysia catalog, Open-Meteo weather/climate normals, dated GDELT / U.S. advisories, saved-trip direct goal checks, fixed-date comparisons & confirmed switch | M1 teammate + integration lead |
| Budget (`/api/budget/v1`) | Estimates transport & stay costs, category budgets & actual ledger | Stub prices, real totals | Real: persisted `BudgetEstimateSnapshot` (`0008`–`0009`), category budget plan, `Expense Ledger`, currency `409` guard & shared M3/M4 read-only cards | M2 teammate |
| Itinerary (`/api/itinerary`) | Plans each day with travel times, custom places, Kanban reflow, SDG 12 reminders & conflicts | Stub | Real: 435 attractions for 95 destinations + trip Custom Places (`0013`), 3-day Kanban drag-and-drop Smart Auto-Reflow, Quick-Add, keyboard shortcuts, Undo/Redo, versions & `/replan` | integration lead (M3) |
| Journal (`/api/journal`) | 3-day trip overview, journal posts, Travel Moments & trip albums | Stub | Real: 3-day `TripOverviewPanel`, stop-linked posts, WebP photos, 5-version AI caption history + multi-step Undo, `/moments` community & MYT trip albums (`0010`–`0012`) | M4 teammate + integration lead |
| Trips (`/api/trips`) | The shared trip data used by every module | Real | Real; publishes the shared 95-name destination list and unchanged-`PATCH` microsecond `updated_at` guard | integration lead |
| Users and login (`/api/users`) | Sign in, sign up, current user | Fake login | Real: password sign-in, sign-up, per-user data | integration lead |
| Data sources and integrations | Weather, places, news, routes, language model through one layer | Real (news and routes mock) | Real: Open-Meteo weather (with historical climate normals) and places, GDELT and U.S. State Department news/advisories, openrouteservice routes (with an API key, otherwise mock), DeepSeek language model (`DEEPSEEK_API_KEY`) | integration lead |
| Frontend shell, Material 3 design system, Windows app | App layout, shared components, packaging | Real | Real (Complete Sunset-Orange `#8B5000` Desktop Material Design 3 light/dark system & `TAOAS.exe` launcher) | integration lead |

## Documentation

- [Backend README](backend/README.md): set up, run and test the API.
- [Frontend README](frontend/README.md): run the web app and build your module page.
- [Material 3 design guide](frontend/docs/md3-design.md) (Chinese): the move of
  the whole frontend to Material Design 3, its timeline, token and component
  mapping, and rules; [visual preview](frontend/docs/md3-preview.html).
- [API contract index](backend/contracts/README.md): current running interfaces
  and the separate [target v1 design](backend/contracts/v1/README.md).
- [Database design guide](backend/docs/database-design.md): implemented schema
  across `0001_user_account`–`0013_itinerary_custom_places` (23 application tables, 14
  Oracle sequences) and alignment notes for the target v1 contracts.
- [Documentation audit](docs/documentation-audit.md): historical 2026-11-14 audit (`1150c6c` baseline) and merged-branch cleanup record.
- [Demo setup](docs/demo-setup.md): prepare a Windows computer for a demo.
- [Packaging](packaging/README.md): how the Windows app is built and released.
- [Version history](Versions.md) (Chinese), [Changelog](CHANGELOG.md) and [release notes](docs/releases/).
- [AGENTS.md](AGENTS.md): rules for every contributor; read it before contributing.

## Development

Backend development targets **Oracle 11g only**. MySQL adaptation has been
cancelled. Follow the Oracle setup in [backend/README.md](backend/README.md)
and use `start-dev.cmd` for daily development. Database changes must be
verified on Oracle; existing SQLite tests serve only as regression checks.

See [the backend setup guide](backend/README.md) to install dependencies, start
the API, and run tests. See [the frontend guide](frontend/README.md) to run the
web app (React + TypeScript) and build your module page. GitHub Actions runs
"Backend tests" and "Frontend checks" on Ubuntu and Windows for every push and
pull request, and "Windows app" builds and checks `TAOAS.exe`.

## Temporary authentication

Everyone signs in on the `/login` page; each account sees only its own trips and
module data. Anyone can create an account on `/register`: enter an email (only
its format is checked, no email is sent), then choose a password.

There is no fake login any more (`FAKE_AUTH` was removed; an old value in
`.env` is ignored). At every start the backend creates the tables if needed
(Oracle requires Alembic migrations first) and any missing team accounts and
the demo account, all with the password `123456`. To change shared settings,
sign in with an admin account or the demo account:

| Name | Email | Data Sources admin |
| --- | --- | --- |
| Demo account, "Test User" (ID 1) | `test@taoas.local` | yes |
| Ji Tianjiao | `jitianjiao@student.usm.my` | yes |
| Lin Huajian | `linhuajian@student.usm.my` | yes |
| Lin Genping | `lingenping@student.usm.my` | yes |
| Jin Leyan | `jinleyan@student.usm.my` | no |

Repeated startups reuse these accounts and never change them. Registered
accounts are never admins. `AUTH_SECRET_KEY` signs the login cookie, and
`ADMIN_EMAILS` lists who may change data sources.
Public health and ping endpoints remain available without signing in.

Other modules should inject the current user through the shared dependency:

```python
from fastapi import Depends

from app.core.auth import get_current_user
from app.users.schemas import UserRead


def protected_feature(current_user: UserRead = Depends(get_current_user)) -> str:
    """Use the authenticated account in a feature's route handler."""
    return current_user.name
```

Use this parameter in a FastAPI route handler, with that module's own response
schema. Keep `Depends(get_current_user)` when real JWT authentication arrives;
its implementation will change while callers keep receiving `UserRead`.
Do not import `users.models` or query its table from other modules. See the
[users API and service contract](backend/contracts/users.md) for public access.

Run `python -m pytest` from `backend/`. Tests use a separate temporary SQLite
database per test, including startup seeding, and never use local `taoas.db`.
Optional database integration tests use separate test databases. Follow the
backend guide to run Oracle acceptance tests against `TAOAS_TEST`; the default
regression suite alone does not verify a live Oracle connection.
