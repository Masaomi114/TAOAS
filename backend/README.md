# TAOAS backend

Travel All-in-One Assistant System is a university group project. This starter
uses Python 3.11+, FastAPI, SQLModel, Alembic, pytest, and httpx. A temporary
development login and user accounts are available; real authentication will be
implemented later. Outside data (weather, places, news, routes) goes through
`app/integrations/`; see "Using outside data in your module" below.

## 1. Create and activate a virtual environment

Open a terminal in the repository, then move into the backend folder. Run all
commands below from `backend/` so the default SQLite file stays in one place.

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
```

On macOS/Linux, activate it with `source .venv/bin/activate` instead.
An activated environment keeps this project's packages separate from other
Python projects. If PowerShell blocks activation, you can use
`.venv\Scripts\python.exe` in place of `python` in the commands below.

## 2. Install dependencies and configure settings

```powershell
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

On macOS/Linux, use `cp .env.example .env` for the last command. Edit `.env` when
you need different settings. Environment variables override the `.env` file.
Never commit `.env` or API keys; `.env.example` contains safe examples only.

The default is `DATABASE_URL=sqlite:///./taoas.db`. SQLite requires no database
server. To use PostgreSQL, create a database on your PostgreSQL server, then set:

```dotenv
DATABASE_URL=postgresql://postgres:password@localhost:5432/taoas
```

The PostgreSQL driver is included in `requirements.txt`; application code does
not need to change. URL-encode special characters in usernames and passwords.
Restart the server after changing settings.

## 3. Run the server

```powershell
python -m uvicorn app.main:app --reload
```

Open <http://127.0.0.1:8000/docs> to explore and try the API. Stop the server
with Ctrl+C. The frontend development origin `http://localhost:5173` is allowed
by CORS.

The available endpoints are:

| Endpoint | Response |
| --- | --- |
| `GET /health` | `{"status":"ok","version":"0.1.0-ea"}` |
| `GET /api/trips/ping` | `{"module":"trips","status":"ok"}` |
| `POST/GET /api/trips`, `GET/PATCH/DELETE /api/trips/{trip_id}` | Current user's trips; see [trips contract](contracts/trips.md) |
| `GET /api/destination/ping` | `{"module":"destination","status":"ok"}` |
| `/api/destination/...` | Destination scoring (stub); see [destination contract](contracts/destination.md) |
| `GET /api/budget/ping` | `{"module":"budget","status":"ok"}` |
| `/api/budget/...` | Cost estimates (stub); see [budget contract](contracts/budget.md) |
| `GET /api/itinerary/ping` | `{"module":"itinerary","status":"ok"}` |
| `/api/itinerary/...` | Day-by-day plans (stub); see [itinerary contract](contracts/itinerary.md) |
| `GET /api/journal/ping` | `{"module":"journal","status":"ok"}` |
| `/api/journal/...` | Travel journal (stub); see [journal contract](contracts/journal.md) |
| `GET /api/users/me` | Current user's `id`, `name`, `email`, and `created_at` |
| `/api/datasources/...` | Data source settings for the integration lead; see [datasources contract](contracts/datasources.md) |

Health and ping routes are public availability checks. `/api/users/me` uses
`Depends(get_current_user)` from `app.core.auth` and never returns a password
hash. `.env.example` sets `FAKE_AUTH=true` (when unset, it is off): startup
creates tables if needed and seeds ID `1`, `Test User`, `test@taoas.local`.
Existing test account data is preserved on restart; a different account at ID 1
causes startup to fail.

`FAKE_AUTH` bypasses login for development. Set it to `false` and restart in any
environment that must require authentication. Protected routes then return 401
until real JWT authentication is implemented. See the [root README's dependency
example](../README.md#temporary-authentication) and [users contract](contracts/users.md)
for how feature modules should use the dependency without depending on user tables.

## 4. Run the tests

```powershell
python -m pytest
```

FastAPI's `TestClient` uses httpx to test the application in-process, so you do
not need to start a server. GitHub Actions runs these tests on every push and
pull request, on Ubuntu (Python 3.11, plus PostgreSQL) and Windows (Python 3.13);
every job must pass. Add feature tests in `tests/<module>/` as the project grows.
The shared test fixture replaces the database engine with a temporary SQLite
database for each test, including startup seeding; local `taoas.db` is never used.
Tests that need PostgreSQL run only when `TEST_POSTGRES_URL` points to an empty
test database (GitHub Actions sets it); otherwise they are skipped.

## 5. Demo data

Create the shared demo trips for the fake-auth test user (ID 1):

```powershell
python -m scripts.seed_demo
python -m scripts.seed_demo --reset
```

It adds George Town (Penang) to Langkawi, starting in 3 days for 3 days,
2 travellers, MYR 1,500, interests nature / local food / culture, plus an
Ipoh day trip and two days in Melaka. Dates are counted from today, so the
weather stays inside the 14-day forecast window. Running it again creates no
duplicates: the existing demo trips get today's dates. `--reset` first deletes
all of the test user's trips. It uses `DATABASE_URL` like the server and saves
trips through `app.trips.service`, never by writing to the table directly.

## 6. Version and production mode (the Windows app)

The release version is `__version__` in `app/__init__.py` (`0.1.0-ea`, shown
to people as "v0.1.0 EA"). It must equal `version` in `frontend/package.json`;
`tests/core/test_version.py` checks this. `/health` and `/docs` show it.

In production mode the backend also serves the built frontend. Set
`FRONTEND_DIST_DIR` to the output of `npm run build` (for example
`FRONTEND_DIST_DIR=../frontend/dist`) and FastAPI serves it at `/`: page
paths such as `/trips/3/budget` return `index.html` (no-cache), files in
`assets/` get a one-year cache, and `/api`, `/docs` and `/health` work as
before. Leave it unset in development; nothing changes then.

`app/launcher.py` starts everything as one program, which is what the
Windows app `TAOAS.exe` runs. From source:

```powershell
cd ..\frontend
npm run build
cd ..\backend
python -m app.launcher
```

It keeps its data in `%LOCALAPPDATA%\TAOAS` (not `backend/taoas.db`), creates a
`.env` there with its own `SETTINGS_ENCRYPTION_KEY` on the first run, runs the
migrations, and opens the browser. See [packaging/README.md](../packaging/README.md)
for the options and how the app is built.

## Project layout and team boundaries

- `app/main.py`: application, CORS, health check, and router registration.
- `app/launcher.py`: starts the backend and built frontend as one desktop program.
- `app/core/`: settings, database session dependency, authentication dependency,
  and serving the built frontend in production mode (`frontend.py`).
- `app/users/`: user accounts, public user schema, and `/api/users/me`.
- `app/trips/`: the shared trip API, available only through `/api/trips`.
- `app/destination/`, `app/budget/`, `app/itinerary/`, `app/journal/`: team modules.
- `app/integrations/`: the only way to reach outside services (weather, places,
  news, routes); see [integrations.md](contracts/integrations.md).
- `app/datasources/`: which provider each outside service uses, and its API key
  (the Data Sources page in the app).
- `alembic/`: database migration environment and revision files.
- `tests/`: automated tests, with one folder per module.
- `contracts/`: API contract documents and the exported `openapi.json`.
- `docs/`: design documents, such as the [database design draft](docs/database-design.md).
- `scripts/`: helper scripts, such as `export_openapi.py` and `seed_demo.py`.

Each team module has `router.py` (HTTP endpoints), `schemas.py` (request/response
contracts), `models.py` (owned tables), and `service.py` (business logic).
The destination, budget, itinerary, and journal modules currently have stub
endpoints and no tables; users owns `user_account` and trips owns `trip_plan`.
Read [the repository contributor rules](../AGENTS.md) before adding features.
Each module's contract in `contracts/` (for example the
[trips contract](contracts/trips.md)) lists its endpoints and public service
functions.
Document future public functions in the API contract before other modules call them.

## Database migrations

Add tables in the owning module's `models.py`, using the required table prefix.
The infrastructure in `core/db.py` imports all model modules so Alembic can
discover `SQLModel.metadata`. For a new module, register its models there too.
For database endpoints, inject a session with FastAPI's `Depends(get_session)`;
the dependency closes the session after each request.

For a fresh database with `FAKE_AUTH=false`, apply the included user migration
before starting the server:

```powershell
python -m alembic upgrade head
```

After adding or changing tables, create and review a new migration:

```powershell
python -m alembic revision --autogenerate -m "Describe the schema change"
python -m alembic upgrade head
```

Review the generated revision before applying or committing it. Alembic uses
the same `DATABASE_URL` as the app and supports SQLite and PostgreSQL. There is
an initial revision for `user_account`, followed by one for `trip_plan`.
With `FAKE_AUTH=false`, startup does not
create tables or seed users; use migrations for shared schema changes. With
`FAKE_AUTH=true`, startup calls `create_db_and_tables()` for local development.
If that has already created `user_account` in a local database, confirm it matches
the initial migration and run `python -m alembic stamp 0001_user_account` to mark
that existing schema before applying future migrations.

## Adding a migration when several people work at the same time

A migration is a small Python file in `alembic/versions/` that changes the
database (for example, adds your module's table). Alembic keeps migrations in
one straight line: each file names the one before it in `down_revision`.

```text
0001_user_account  <-  0002_trip_plan  <-  0003_budget_estimate  <-  ...
```

The newest migration is called the **head**. If two people both create a
migration on top of `0002`, Alembic gets two heads and does not know which one
comes first. The steps below avoid that. Run every command in PowerShell from
the `backend` folder with the virtual environment activated.

### 1. Sync with `origin/dev` first

Start from the newest `dev`, so you can see everyone's migrations:

```powershell
git fetch origin
git switch -c feature/budget-estimate origin/dev
```

If you already have a branch, bring in the latest `dev` instead:

```powershell
git fetch origin
git merge origin/dev
```

Then list the migrations that already exist:

```powershell
Get-ChildItem alembic\versions
python -m alembic heads
```

`alembic heads` should print exactly one revision, for example
`0002_trip_plan (head)`. Your migration goes after that one.

### 2. Create one migration per change

Add or change your tables in your module's `models.py` first. Then create one
migration for that change. Name it with the **next number** and your **module**:
`NNNN_<module>_<description>`. If the newest file is `0002_...`, yours is
`0003_budget_estimate`.

Alembic compares your models with a database that is already up to date, so
use a throwaway database for this. Your own `taoas.db` is not touched:

```powershell
$env:DATABASE_URL = "sqlite:///./migration_check.db"
python -m alembic upgrade head
python -m alembic revision --autogenerate -m "budget estimate" --rev-id 0003_budget_estimate
```

`--rev-id` sets the revision id, and the new file gets the same name:
`alembic\versions\0003_budget_estimate.py`.

### 3. Review the file before committing

Autogenerate is a helper, not a guarantee. Open the new file and check:

- `revision = "0003_budget_estimate"` and `down_revision` is the head you saw in
  step 1 (for example `"0002_trip_plan"`).
- `upgrade()` only creates or changes **your module's** tables (with your prefix,
  such as `budget_`). Delete anything that touches other modules' tables.
- `downgrade()` undoes exactly what `upgrade()` does.

Then try it on the same throwaway database, and delete it afterwards:

```powershell
python -m alembic upgrade head
python -m alembic downgrade base
python -m alembic upgrade head
Remove-Item Env:DATABASE_URL
Remove-Item migration_check.db
```

SQLite checks foreign keys in this project (like PostgreSQL does), so a
migration that leaves a row pointing to a missing row fails here, not later.
On SQLite, foreign keys are checked at the end of each migration rather than
statement by statement; the app and the tests always run with foreign keys on.
Never commit `migration_check.db`.

### 4. Run the tests

```powershell
python -m pytest
```

`tests/core/test_migration_chain.py` checks that there is exactly one head,
that every revision id is unique, that every `down_revision` exists, and that
file numbers are not repeated. GitHub runs the same tests ("Backend tests") on
your pull request.

### 5. If the tests say there are "multiple heads"

You will see a message like:

```text
AssertionError: Alembic has 2 head revisions: 0003_budget_estimate, 0003_itin_day_plan.
```

This means someone else merged a migration into `dev` after you started. Fix
it like this:

1. Get their migration: `git fetch origin` and then `git merge origin/dev`.
2. Run `python -m alembic heads`. One head is yours; the other is theirs.
3. Open **your** migration file and change `down_revision` to **their**
   revision id (for example `down_revision = "0003_itin_day_plan"`). Also update
   the `Revises:` line in the docstring.
4. Give your file and revision the next free number: rename the file to
   `0004_budget_estimate.py` and set `revision = "0004_budget_estimate"`.
5. Run `python -m alembic heads` again (it must show one head), then
   `python -m pytest`, then commit and push.

Only ever edit **your own** migration. Never change a migration that is already
on `dev`.

### When to ask the integration lead

Ask before you continue if:

- you are not sure which revision is the latest on `dev`;
- your change must alter another module's table or a migration already on `dev`;
- the migration tests still fail after you followed the steps above;
- you need to change a table that already holds real data and are unsure how
  `downgrade()` should work.

## Export the API contract

From `backend/`, run (no server needed):

```powershell
python scripts/export_openapi.py
```

This writes `contracts/openapi.json`. Run it again and commit the file whenever
you change an endpoint or a schema, and share it when coordinating with the
frontend. Request and response fields belong in each module's `schemas.py`.
Changing or removing an existing field needs team approval; adding optional
fields is allowed.

## How to replace your module's stub

The destination, budget, itinerary, and journal endpoints already work, but
they return example data (a "stub"). This lets the frontend and other modules
start now. Your job as module owner is to replace the example data with real
logic **without changing what the API looks like**.

### 1. Read your contract first

Open `contracts/<your module>.md`. It lists every endpoint, every field, the
rules the API must follow, which parts are still fake ("Stub status"), and
questions for you to decide ("Open questions for review").

### 2. Know which files to edit

| File | What to do |
| --- | --- |
| `app/<module>/service.py` | **Edit this.** Replace the body of each function marked `# STUB: replace with real implementation`. |
| `app/<module>/models.py` | Add your tables here when you need to save data. Table names must start with your module prefix (`dest_`, `budget_`, `itin_`, `journal_`). |
| `alembic/versions/` | Add a migration for your new tables (see "Database migrations" above). |
| `tests/<module>/` | Add tests for your new logic in new files. |
| `app/<module>/schemas.py` | **Do not change existing fields.** You may add new optional fields. |
| `app/<module>/router.py` | Normally no changes. It already checks the login and the trip, then calls `service.py`. |

To find the stubs, search the project for `STUB:` (in VS Code, press
Ctrl+Shift+F and type `STUB:`).

### 3. What must not change

- Function names, parameters, and return types in `service.py`. The router
  and other modules call them. Every function already receives `session`, so
  you can use the database without touching the router.
- Existing fields in `schemas.py`, including their names, types, and whether
  they can be `null`. Changing or removing a field needs team approval
  (AGENTS.md rule 4).
- Endpoint paths, HTTP methods, and status codes listed in the contract.
- The rules in AGENTS.md: never import another module's `models.py`; get trips
  only through `app.trips.service.get_trip_for_user()`; missing external data
  is `null` with status `"unavailable"`; estimates have `is_estimate` and
  `source`; external data has `source` and `retrieved_at` or `published_at`;
  API keys come only from `.env` or the encrypted Data Sources settings;
  outside services are reached only through `app.integrations`.

When you are done, update the "Stub status" section of your contract and
remove the `# STUB` comments from functions that are now real.

### 4. Run the contract tests

The contract tests in `tests/<module>/test_<module>_contract.py` call every
endpoint and check that the responses still match the schemas. They do not
check the example values, so they must keep passing after your change. If
one fails, your code changed the contract; fix the code, not the test (ask the
team if you really think the contract must change).

Open PowerShell in the `backend` folder and activate the virtual environment
(see step 1 at the top of this README):

```powershell
.venv\Scripts\Activate.ps1
```

Run only your module's tests (replace `budget` with your module):

```powershell
python -m pytest tests/budget
```

Then run all tests before you open a pull request:

```powershell
python -m pytest
```

If the last line says `passed` and does not mention `failed`, everything works. If you
changed a schema (only by adding optional fields), also run
`python scripts/export_openapi.py` and commit the updated
`contracts/openapi.json`.

## Using outside data in your module

Never call an outside API (with httpx, requests, ...) from your module. Ask
`app.integrations` instead. It picks the provider the integration lead chose on
the Data Sources page (mock data until then), adds timeouts, retries and a
30-minute cache, and turns every failure into one error type.

Trips only store the destination's **name**, so first turn the name into
coordinates, then ask for the forecast:

```python
from app.integrations.base import ExternalServiceError
from app.integrations.registry import get_geocoding_provider, get_weather_provider


def forecast_for_trip(session, trip):
    """Return one DailyWeather per trip day, or None if weather is unavailable."""
    try:
        place = get_geocoding_provider(session).geocode(trip.destination)
        if place is None:
            return None  # The place name was not found.
        return get_weather_provider(session).get_forecast(
            place.lat, place.lng, trip.start_date, trip.end_date
        )
    except ExternalServiceError:
        return None  # The weather service is down: report "unavailable".
```

Each day has `weather_status`: when it is `"unavailable"` (for example more than
14 days ahead), its values are `None`. Show it as unavailable; never guess
(AGENTS.md rule 5). Every result has `source` and `retrieved_at`; pass them on
to your API response (rule 7).

Call `get_weather_provider(session)` inside your function each time, so a change
on the Data Sources page applies straight away. All functions, return shapes
and more examples are in [contracts/integrations.md](contracts/integrations.md).
In tests, everything uses mock data and real internet requests are blocked.

## Setting up data sources

Out of the box every service uses **mock data**, which needs no setup. To use
real data, open the app, click your initials (top right) and choose
**Data Sources**. Pick a provider (for example Open-Meteo for weather; it needs
no API key), then press **Test connection**. Changes apply immediately; you do
not need to restart the backend.

Providers that need an API key also need an encryption key, so the API key is
stored encrypted in the database. Create it once, in PowerShell from the
`backend` folder with the virtual environment activated:

```powershell
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Copy the printed text into `backend/.env`:

```dotenv
SETTINGS_ENCRYPTION_KEY=the-printed-text
```

Restart the backend once, then add API keys on the Data Sources page. Keep the
encryption key secret, never commit it, and do not change it later: keys saved
with an old encryption key can no longer be read (the page then asks you to
save them again).

You can also choose providers in `backend/.env` (`WEATHER_PROVIDER=open-meteo`,
see `.env.example`). A choice saved on the Data Sources page wins over `.env`;
the page shows where each value comes from ("Saved here", "From .env",
"Default"). Only the integration lead may change data sources: while
`FAKE_AUTH=true` the development user counts as the integration lead; with
`FAKE_AUTH=false` the page shows that you have no access.
