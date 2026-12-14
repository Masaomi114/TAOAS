# TAOAS — Travel All-in-One Assistant System

The full team's [target API contract v1](backend/contracts/v1/README.md) includes
the agreed business rules, module schemas, OpenAPI design and contract tests.

TAOAS helps you plan a trip in one place: choose and score a destination,
estimate the budget, build a day-by-day itinerary and keep a travel journal.
It is a university group project (CAT304W Group 3) with a FastAPI backend and
a React + TypeScript frontend.

**Current version: v0.2.0 Beta**, the first beta. Most of the app now does
real work; budget still uses example prices, and the frontend's move to
Material Design 3 has only started.

- **Itinerary (M3)** is complete: day-by-day plans from a Malaysia-wide
  catalog of 435 attractions (100 on Penang Island) for 95 destination names
  (states, federal territories, cities, islands and highlands, in English and
  Malay), saved versions, manual edits, and real travel times from
  openrouteservice once its API key is set (estimates otherwise).
- **Journal (M4)** is complete: posts tied to a place, photos, AI captions,
  revocable share links and ZIP photo downloads. AI features need a DeepSeek
  API key (`DEEPSEEK_API_KEY`).
- **Destination (M1)** has an AI travel consultant (DeepSeek) at
  `/destination`, weight suggestions and attraction scores from the itinerary
  catalog; weather, news and the other factor scores are still examples.
- Real sign-in and sign-up with per-user data (demo account
  `test@taoas.local`, password `123456`), Oracle 11g support and the target
  v1 contracts.

See the [changelog](CHANGELOG.md) and the [release notes](docs/releases/v0.2.0-beta.md).

## Download the Windows app

1. Open the project's **Releases** page on GitHub and download
   `TAOAS-v0.2.0-beta-windows-x64.zip` from the latest release.
2. Extract the zip, open the `TAOAS` folder and double-click `TAOAS.exe`.
   Your browser opens TAOAS. No Python, Node.js or Git needed.
3. If Windows says "Windows protected your PC", click **More info**, then
   **Run anyway** (the app is not code-signed yet).
4. Sign in with `test@taoas.local` and password `123456`, or register your
   own account.

Data is stored in `%LOCALAPPDATA%\TAOAS`. Run `TAOAS.exe --seed-demo` for demo
trips and `TAOAS.exe --reset-data` to start over. For a demo computer, follow
[docs/demo-setup.md](docs/demo-setup.md).

## Modules and owners

| Module | What it does | Status in v0.1.0 EA | Status in v0.2.0 Beta | Owner |
| --- | --- | --- | --- | --- |
| Destination (`/api/destination`) | AI consultation, scores the destination, suggests alternatives | Stub | Partly real: DeepSeek consultation and weight suggestions, attraction scores from the itinerary catalog; weather, news and other factor scores are examples | M1–M4 teammates |
| Budget (`/api/budget`) | Estimates transport, stay and daily costs | Stub prices, real totals | Unchanged: stub prices, real totals | M1–M4 teammates |
| Itinerary (`/api/itinerary`) | Plans each day with travel times and conflicts | Stub | Real: 435 attractions for 95 destinations, priorities, saved versions, manual edits, travel times (openrouteservice or estimates) | M1–M4 teammates |
| Journal (`/api/journal`) | Travel journal entries and sharing | Stub | Real: posts, photos, AI captions, share links, ZIP downloads | M1–M4 teammates |
| Trips (`/api/trips`) | The shared trip data used by every module | Real | Real; also publishes the shared 95-name destination list | integration lead |
| Users and login (`/api/users`) | Sign in, sign up, current user | Fake login | Real: password sign-in, sign-up, per-user data | integration lead |
| Data sources and integrations | Weather, places, news, routes, language model through one layer | Real (news and routes mock) | Real; routes through openrouteservice (with an API key, otherwise mock), DeepSeek language model (`DEEPSEEK_API_KEY`); news mock | integration lead |
| Frontend shell, Material 3 design system, Windows app | App layout, shared components, packaging | Real | Real (Material 3 migration in progress) | integration lead |

## Documentation

- [Backend README](backend/README.md): set up, run and test the API.
- [Frontend README](frontend/README.md): run the web app and build your module page.
- [Material 3 design guide](frontend/docs/md3-design.md) (Chinese): the move of
  the whole frontend to Material Design 3, its timeline, token and component
  mapping, and rules; [visual preview](frontend/docs/md3-preview.html).
- [API contract index](backend/contracts/README.md): current running interfaces
  and the separate [target v1 design](backend/contracts/v1/README.md).
- [Database design guide](backend/docs/database-design.md): existing tables and
  storage requirements for the target contracts; proposed business tables are not implemented.
- [Documentation audit](docs/documentation-audit.md): reviewed documents, code evidence and remaining implementation gaps.
- [Demo setup](docs/demo-setup.md): prepare a Windows computer for a demo.
- [Packaging](packaging/README.md): how the Windows app is built and released.
- [Changelog](CHANGELOG.md) and [release notes](docs/releases/).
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
