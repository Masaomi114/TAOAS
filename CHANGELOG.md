# Changelog

All notable changes to TAOAS are written down in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses [Semantic Versioning](https://semver.org/). Pre-release
versions carry a tag after a dash, for example `0.1.0-ea`, shown to people as
"v0.1.0 EA". The Git tag of a release is `v` plus the version (`v0.1.0-ea`).

## [Unreleased]

## [0.2.0-beta] – v0.2.0 Beta

The first beta. **Beta means most of the app now does real work**: accounts,
trips, itineraries and the journal are real, destination analysis is partly
real, and budget still uses example prices. Release notes:
[docs/releases/v0.2.0-beta.md](docs/releases/v0.2.0-beta.md).

### Added

- Windows app `TAOAS-v0.2.0-beta-windows-x64.zip`; version `0.2.0-beta`
  (shown as "v0.2.0 BETA") in `backend/app/__init__.py` and
  `frontend/package.json`.
- Sign-in: a Material 3 `/login` page, `POST /api/users/login` and
  `/logout` with a signed HttpOnly cookie and salted PBKDF2 password hashes.
  Every page needs a signed-in account; each account sees only its own data
  (a test checks this across trips, destination, budget, itinerary and journal).
  Every start creates the team accounts and the demo account
  `test@taoas.local` (password `123456`). Data sources are limited to
  `ADMIN_EMAILS` (the admins and the demo account).
- Sign-up: a two-step Material 3 `/register` page (email, then password twice)
  and `POST /api/users/register`. Only the email format is checked; no email
  is sent. New accounts are signed in at once and are never admins.
- Destination analysis (M1): an AI travel consultation (DeepSeek, through
  `app.integrations`) that collects goals and factors in a chat
  (`POST /api/destination/consult`), suggests factor weights
  (`/suggest-weights`), recalculates the score after a low-scoring goal is
  removed (`/consult/recalculate`) and proposes only plans that score higher
  (`/consult/alternatives`); goals can be edited before the trip is created,
  and `/translate` shows user text in English or Chinese. The consultant has
  its own page at `/destination` with a **Destination** link in the navigation
  bar; "Continue to trip details" opens `/trips/new` with the results filled
  in. Weather, news and the factor scores other than natural attractions and
  cultural sites are still example data.
- Travel journal (M4): one journal per trip with posts that need a place
  (suggested from the trip's itinerary), editing and deletion; up to 9
  photos per post (JPEG, PNG or WebP, at most 5 MB each, stored as WebP);
  AI-written social media captions (DeepSeek) with undo and editable copy
  text; revocable public share links with a read-only shared page
  (`/api/journal/shared/{code}`) and share status; and a ZIP download of a
  post's photos. Migrations `0004_journal_create_posts`,
  `0005_journal_create_photos` and `0006_journal_share_snapshots`.
- Curated M3 attraction supplements across Malaysia (`CURATED_ATTRACTIONS_BY_REGION`
  and an expanded 100-place `PENANG_ATTRACTIONS` focused on Penang Island in
  `app/itinerary/catalog_data.py`, growing the nationwide catalog from 244 to
  435 places) plus additional island, Penang district, city and federal-territory
  aliases: fills missing landmarks and local stops across Penang Island (George
  Town heritage sites, clan houses, temples, interactive museums, hawker streets,
  Gurney/Pulau Tikus, Tanjung Bungah, Batu Ferringhi, Teluk Bahang, Air Itam,
  Gelugor/USM, Balik Pulau and Batu Maung) as well as Batu Caves, Kuala Selangor,
  Port Dickson, Seremban, Cameron Highlands, Tioman Island, Fraser's Hill, Taman
  Negara, Redang, Perhentian, Semporna, Kundasang, Labuan, Perlis, Desaru, Mersing,
  Langkawi, Pangkor, Taiping, Kuching, Miri, Bintulu and Mulu so every supported
  sub-destination offers at least 5 local attractions with its own provenance.
- Nationwide M3 catalog reviewed state by state: private palaces, closed or
  doubtful places and remote expedition peaks are left out, some types and one
  name are corrected (`REVIEW_*` tables in `scripts/build_malaysia_catalog.py`,
  listed in `backend/docs/m3-catalog-review.md`); places that OSM marks as
  disused are dropped and one-digit opening hours such as `9:00` are read.
- `test-oracle.cmd` runs the Oracle acceptance test with one password prompt:
  it starts stopped Oracle XE services, waits until TAOAS_TEST can log in and
  uses a private pytest temporary folder.
- Oracle 11g Thick-mode support, portable storage types and sequence-backed
  keys for the three existing tables; Oracle setup, seed and acceptance-test helpers.
- `start-dev.cmd` starts migrations, FastAPI and Vite in one console with a
  prompted development password.
- Separate target API contracts in `backend/contracts/v1/`, target Pydantic
  models, reproducible target OpenAPI and frontend types, and schema tests.
  Business persistence, photo storage, anonymous sharing and real login remain pending.
- Itinerary (M3) phase 1 on the v1 contract: curated Penang attraction catalog
  (`GET /api/itinerary/attractions`), priority-based generation with locked
  items, saved immutable versions with `expected_version` checks, PATCH edits,
  staleness detection and migration `0007_itinerary_create_snapshot`.
  Phase 2 adds paginated version history (`GET /{trip_id}/versions`),
  read-only historical versions (`GET /{trip_id}/versions/{version}`),
  `resolve_item_reference()` for journal links, and an itinerary page with an
  attraction picker, priority and day-window options, lock/move editing and
  version history.
  An optional `overflow` request field (`"keep"` by default, unchanged
  behaviour) can be set to `"unschedule"`: chosen attractions that do not fit
  the 4-visits-a-day limit are then left out by lowest priority and listed in
  the version's new `unscheduled` list, shown on the itinerary page.
- Itinerary manual edits: `POST /api/itinerary/{trip_id}/items` adds one
  catalog attraction as a locked visit (exact time or best free slot) and
  `DELETE /api/itinerary/{trip_id}/items/{item_id}` removes a visit; both save
  a new version. Every version now says how it was made (`change_kind`:
  generated, item_updated, item_added, item_removed), also in the version
  history. The itinerary page has "Add a place" and a confirmed "Remove".
- Nationwide M3 attraction catalog: `scripts/build_malaysia_catalog.py`
  builds `app/itinerary/catalog_malaysia.py` for every state and federal
  territory except Penang from OpenStreetMap (ODbL) and Wikidata (CC0), with a
  review list in `backend/docs/m3-catalog-review.md`; downloads are resumable
  and rotate between public Overpass mirrors, and `--from-pbf` reads a
  Geofabrik extract when Overpass is down (250 places from the 2026-12-06
  extract). Destination names now cover
  states, federal territories, cities, islands and highlands (English and
  Malay names); a city offers its nearby attractions.
- Per-attraction reminders from OpenStreetMap tags (fee, wheelchair, place of
  worship, beach, peak, waterfall, heritage) next to the kind-of-place
  guidance; the new optional `reminder_notes` field gives each reminder's
  source.
- The opt-in Oracle live test (`scripts.oracle_setup test`) now also runs the
  M3 itinerary flow: generate, conflicts, the unscheduled list, edits, version
  history, staleness and cascade delete.
- `scripts/import_osm_attractions.py`: an offline helper that compares the
  M3 Penang catalog with OpenStreetMap (Overpass API) and writes a review
  report; it never changes the catalog itself.
- openrouteservice route provider (API key from the Data Sources page or
  `ROUTES_API_KEY`), using HeiGIT's `api.heigit.org/openrouteservice` address
  (the old `api.openrouteservice.org` was shut down in November 2026).
- `test-ors.cmd` runs an opt-in live openrouteservice test with one hidden key
  prompt: real routes for three travel modes and a generated Penang itinerary.

### Changed

- Backend feature development and acceptance now target Oracle 11g only:
  `TAOAS_DEV` for development and `TAOAS_TEST` for integration tests. MySQL
  adaptation is cancelled; SQLite/PostgreSQL remain legacy regression coverage.
- Development, migration, demo and database-design documentation now distinguish
  the running stub APIs, target contracts and historical v0.1.0 EA packaging.
- Date fields show and read dates as day/month/year in English and
  year/month/day in Chinese.
- The README now shows each module's status on `dev` next to its v0.1.0 EA
  status (itinerary and journal complete, destination partly real, budget
  unchanged).
- The frontend is moving from the Apple HIG look to Material Design 3 (seed
  colour sunset orange `#8B5000`, Roboto Flex, adaptive navigation). The
  [Material 3 design guide](frontend/docs/md3-design.md) and a
  [visual preview](frontend/docs/md3-preview.html) describe the decisions, the
  ten-step migration and the token and component mapping; `AGENTS.md`, the
  READMEs and the demo checklist now point to it. The code follows in later
  pull requests.

### Fixed

- `get_trip_snapshot_for_user()` now accepts every destination the itinerary
  catalog understands (95 Malaysian states, territories, cities, islands and
  highlands, e.g. Melaka, Ipoh, Cameron Highlands, Miri, Labuan), not only the
  first six, and reads "Melaka, Malaysia" like "Melaka". A test keeps the trips
  timezone table and the itinerary catalog in step.
- Every module now accepts the same destinations: trips publishes
  `is_supported_destination()`, and destination analysis uses it instead of its
  own six-city list. Destination analysis scores `natural_attractions` and
  `cultural_sites` from the itinerary attraction catalog (new public
  `app.itinerary.service.list_destination_attractions()`) instead of fixed
  example numbers. The itinerary module now takes its trip snapshot from
  `get_trip_snapshot_for_user()`; the temporary `trip_input.py` adapter is gone.
- M3 conflicts now include `outside_day_window`: a visit that starts before or
  ends after the version's planned day (`day_start_time`-`day_end_time`) is
  reported. Before, an attraction kept with overflow "keep" that did not fit
  could be placed in the evening (e.g. 18:56-19:56 for an 18:00 day end)
  without any warning. The `Conflict.type` enum gains this value.

### Removed

- `FAKE_AUTH`: there is no way to skip signing in. An old `FAKE_AUTH` value
  in `.env` is ignored, and the Windows app no longer writes it.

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

[Unreleased]: https://github.com/Masaomi114/TAOAS/compare/v0.2.0-beta...dev
[0.2.0-beta]: https://github.com/Masaomi114/TAOAS/releases/tag/v0.2.0-beta
[0.1.0-ea]: https://github.com/Masaomi114/TAOAS/releases/tag/v0.1.0-ea
