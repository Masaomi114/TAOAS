# Changelog

All notable changes to TAOAS are written down in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses [Semantic Versioning](https://semver.org/). Pre-release
versions carry a tag after a dash, for example `0.1.0-ea`, shown to people as
"v0.1.0 EA". The Git tag of a release is `v` plus the version (`v0.1.0-ea`).

## [Unreleased]

### Added

- Sign-in: a Material 3 `/login` page, `POST /api/users/login` and
  `/logout` with a signed HttpOnly cookie and salted PBKDF2 password hashes.
  Every page needs a signed-in account; each account sees only its own data
  (a test checks this across trips, destination, budget, itinerary and journal).
  With `FAKE_AUTH=true` startup creates four development accounts (password
  `123456`). Data sources are limited to `ADMIN_EMAILS`. `FAKE_AUTH` no longer
  skips login.

- Oracle 11g Thick-mode support, portable storage types and sequence-backed
  keys for the three existing tables; Oracle setup, seed and acceptance-test helpers.
- `start-dev.cmd` starts migrations, FastAPI and Vite in one console with a
  prompted development password.
- Separate target API contracts in `backend/contracts/v1/`, target Pydantic
  models, reproducible target OpenAPI and frontend types, and schema tests.
  Business persistence, photo storage, anonymous sharing and real login remain pending.

### Changed

- Backend feature development and acceptance now target Oracle 11g only:
  `TAOAS_DEV` for development and `TAOAS_TEST` for integration tests. MySQL
  adaptation is cancelled; SQLite/PostgreSQL remain legacy regression coverage.
- Development, migration, demo and database-design documentation now distinguish
  the running stub APIs, target contracts and historical v0.1.0 EA packaging.

## [0.1.0-ea] – v0.1.0 EA (Early Access)

The "foundation" milestone. **EA (Early Access) means the foundation is
ready, but the module features are still stubs**: the destination, budget,
itinerary and journal endpoints return realistic example data in the format of
the draft contracts, while their real logic is being built by the module owners.

### Added

- **Windows app**: `TAOAS-v0.1.0-ea-windows-x64.zip` with `TAOAS.exe`, which
  starts the backend and the web app together with a double-click. No Python,
  Node.js or Git needed. Data is stored per user in `%LOCALAPPDATA%\TAOAS`
  (database, settings with a per-computer encryption key, logs). Options:
  `--no-browser`, `--port N`, `--seed-demo`, `--reset-data`.
- **Production mode** in the backend: with `FRONTEND_DIST_DIR` set, FastAPI
  also serves the built frontend at `/`, with a single-page-app fallback and
  correct caching headers. Development (`uvicorn` + `npm run dev`) is unchanged.
- **Demo data**: `python -m scripts.seed_demo` (from `backend/`) creates the
  shared demo scenario (George Town, Penang to Langkawi, 2 travellers,
  MYR 1,500) and two smaller trips, with dates relative to today.
- **Version number** `0.1.0-ea` in `backend/app/__init__.py` and
  `frontend/package.json` (a test keeps them equal). `/health` and `/docs`
  report it, and the account menu shows "TAOAS v0.1.0 EA".
- **Windows in CI**: "Backend tests" and "Frontend checks" run on Ubuntu and
  Windows. The new "Windows app" workflow builds the zip, smoke-tests
  `TAOAS.exe` and attaches the zip to published GitHub releases.
- Foundation already on `dev` before this release: temporary fake
  authentication, users, the shared trips API, API contracts v1 (draft,
  under team review) and stub endpoints for the four modules, SQLite foreign-key enforcement and
  migration-chain tests, the frontend skeleton with its design system and
  light/dark mode, the integrations layer (Open-Meteo weather and geocoding,
  mock news and routes), the Data Sources settings page and the
  [database design draft](backend/docs/database-design.md) for module owners.
- `.gitattributes` (`* text=auto`) so line endings stay consistent between
  Windows and other systems.
- Documentation: [release notes](docs/releases/v0.1.0-ea.md),
  [demo setup](docs/demo-setup.md) and [how the Windows app is
  built](packaging/README.md).

### Changed

- `GET /health` now also returns `version` (an added field; `status` is unchanged).
- `alembic.ini` sets `path_separator = os`, which removes Alembic's deprecation
  warning and handles Windows paths with spaces correctly.

### Notes

- Login is fake: everyone is "Test User" (`FAKE_AUTH=true`).
- Weather forecasts cover the next 14 days only; news and routes are mock data.
- Data-source settings and the encryption key are stored per computer.
- The Windows app is not code-signed, so SmartScreen may warn on first start
  ("More info", then "Run anyway").

[Unreleased]: https://github.com/Masaomi114/TAOAS/compare/v0.1.0-ea...dev
[0.1.0-ea]: https://github.com/Masaomi114/TAOAS/releases/tag/v0.1.0-ea
