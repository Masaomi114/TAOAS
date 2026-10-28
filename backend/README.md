# TAOAS backend

Travel All-in-One Assistant System is a university group project. This starter
uses Python 3.11+, FastAPI, SQLModel, Alembic, pytest, and httpx. Authentication,
database tables, and external integrations will be implemented later.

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
| `GET /health` | `{"status":"ok"}` |
| `GET /api/trips/ping` | `{"module":"trips","status":"ok"}` |
| `GET /api/destination/ping` | `{"module":"destination","status":"ok"}` |
| `GET /api/budget/ping` | `{"module":"budget","status":"ok"}` |
| `GET /api/itinerary/ping` | `{"module":"itinerary","status":"ok"}` |
| `GET /api/journal/ping` | `{"module":"journal","status":"ok"}` |

These are public availability checks and do not contact the database or external
services. `core/auth.py` is a placeholder for future authentication.

## 4. Run the tests

```powershell
python -m pytest
```

FastAPI's `TestClient` uses httpx to test the application in-process, so you do
not need to start a server. GitHub Actions runs these tests on every push and
pull request. Add feature tests in `tests/<module>/` as the project grows.

## Project layout and team boundaries

- `app/main.py`: application, CORS, health check, and router registration.
- `app/core/`: settings, database session dependency, and future authentication.
- `app/trips/`: the shared trip API, available only through `/api/trips`.
- `app/destination/`, `app/budget/`, `app/itinerary/`, `app/journal/`: team modules.
- `app/integrations/`: future wrappers for weather, news, and routes APIs.
- `alembic/`: database migration environment and revision files.
- `tests/`: automated tests.
- `contracts/`: exported OpenAPI contracts.

Each team module has `router.py` (HTTP endpoints), `schemas.py` (request/response
contracts), `models.py` (owned tables), and `service.py` (business logic).
The model files intentionally contain no tables yet because ping needs none.
Read [the repository contributor rules](../AGENTS.md) before adding features.
There are no published cross-module service functions yet; document any future
public service functions in the API contract before other modules call them.

## Database migrations

Add tables in the owning module's `models.py`, using the required table prefix.
The infrastructure in `core/db.py` imports all model modules so Alembic can
discover `SQLModel.metadata`. For a new module, register its models there too.
For database endpoints, inject a session with FastAPI's `Depends(get_session)`;
the dependency closes the session after each request.

After adding or changing tables:

```powershell
python -m alembic revision --autogenerate -m "Describe the schema change"
python -m alembic upgrade head
```

Review the generated revision before applying or committing it. Alembic uses
the same `DATABASE_URL` as the app and supports SQLite and PostgreSQL. There is
no initial revision because no application tables exist yet. The server does
not automatically create tables. `create_db_and_tables()` is available for
small local experiments; use migrations for shared schema changes.

## Export the API contract

With the server running, open a second terminal in `backend/` and run:

```powershell
python -c "import urllib.request; urllib.request.urlretrieve('http://127.0.0.1:8000/openapi.json', 'contracts/openapi.json')"
```

Share the exported contract when coordinating with the frontend. Request and
response fields belong in each module's `schemas.py`. Changing or removing an
existing field needs team approval; adding optional fields is allowed.
