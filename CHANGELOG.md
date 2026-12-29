# Changelog

All notable changes to TAOAS are written down in this file, mapped one-to-one
to the repository's merged Pull Requests. For a Chinese PR-by-PR version
ledger, module readiness matrix and database migration timeline, see
[Versions.md](Versions.md).

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses [Semantic Versioning](https://semver.org/). Pre-release
versions carry a tag after a dash, for example `0.7.6-beta`, shown to people as
"v0.7.6 BETA" (or `0.1.0-ea` → "v0.1.0 EA"). Major capability/module PRs bump
the minor version (`0.X.0-*`), while follow-up enhancements, fixes and
documentation PRs bump the patch version (`0.X.Y-*`). Published GitHub Releases carry tags `v0.1.0-ea` (PR #12),
`v0.2.0-beta` (PR #30, corresponding to PR-ledger version `0.7.5-beta`),
`v0.8.4-beta` (PR #37), `v1.0.0` (PR #52), `v1.0.1` (PR #61), and **`v1.1.0`** (this release).

## [1.1.0] - 2026-12-29 – M3 Custom Places, 3-Day Kanban drag-and-drop & keyboard shortcuts, and bundled Travel Moments stories

### Added

- **M3 · Trip-scoped Custom Places & optional Malaysia geocoding** (migration
  `0013_itinerary_custom_places`, table `itin_custom_place` + Oracle sequence
  `itin_custom_place_seq`): create, list, edit, delete, and geocode reusable
  traveller-defined places (`GET/POST /api/itinerary/{trip_id}/custom-places`,
  `POST /api/itinerary/{trip_id}/custom-places/geocode`,
  `PATCH/DELETE /api/itinerary/{trip_id}/custom-places/{place_id}`). Name-only
  places default to 60 minutes with `coordinates_status="unavailable"` and
  honest `travel_time_status="unavailable"` route gaps (never `0 min`); places
  may be scheduled multiple times, recognize Malaysian destination synonyms,
  sync metadata/coordinate updates into fresh schedules, and participate in
  `/replan` lock checks.
- **M3 · Atomic schedule reflow endpoint & 3-Day Parallel Kanban Board**:
  `PUT /api/itinerary/{trip_id}/schedule` (`change_kind="schedule_updated"`)
  atomically saves drag-and-drop reordering, cross-day moves, `±15m` start/stay
  micro-adjustments, empty-trip manual board bootstrapping (`expected_version=0`),
  and multi-step `Ctrl+Z` / `Ctrl+Y` session Undo & Redo while preserving
  logical `item_id`s for M4 journal stop links. Includes **Smart Auto-Reflow**
  around unmoved locked visits (`15 min` fallback buffer), searchable inline
  **QuickAddBar** (`A` / `/` / `Ctrl+K` with one-Enter custom place creation),
  top day-pill cross-page drop targets for `>3`-day trips, **3-day board /
  Timeline** view switch, and full keyboard shortcuts (`?` modal).
- **M4 · Bundled preset Malaysia Travel Moments stories**
  (PR [#59](https://github.com/Masaomi114/TAOAS/pull/59)): `scripts/seed_moments.py`
  and `app.launcher` automatically install 20 curated Malaysian **Travel
  Moments** stories with bundled WebP photos on first startup when no sample
  moments exist, isolating sample authors under `.invalid` addresses without
  affecting real user registrations or deleted stories.
- Release notes [`docs/releases/v1.1.0.md`](docs/releases/v1.1.0.md).

### Changed

- Bumped application version to `1.1.0` across `backend/app/__init__.py`,
  `frontend/package.json`, `frontend/package-lock.json`, and generated OpenAPI /
  TypeScript contracts (`82` HTTP operations across `23` application tables).

## [1.0.1] - 2026-12-25 – In-place trip editing, independent M3 ledger expenses, M4 manual-edit Undo grouping & out-of-catalog destination guidance

### Added

- **Trips · In-place editing of saved trips from the shared trip header**
  (PR [#57](https://github.com/Masaomi114/TAOAS/pull/57)): click **Edit trip**
  on `/trips/:id/*` to update origin, destination, dates, travellers, budget
  limit, currency, interests or special requests in an MD3 modal dialog via
  partial `PATCH /api/trips/{id}`, keeping the same `tripId`, refreshing M1/M3
  downstream views when trip inputs change, and preserving unrelated M2 budget
  drafts across header edits.
- **M3 · Independent `Recorded expenses` display in `ItineraryBudgetStrip` (`TC-09`)**:
  `ItineraryPage` now reads `/api/budget/v1/{trip_id}/summary` through the
  shared `useSavedTripBudget(trip, { includeLedgerSummary: true })` hook and
  renders actual **Recorded expenses** separately alongside **Trip limit** and
  **Transport & stay estimate** (with distinct loading, `0.00`, excluded
  foreign-currency, and retryable error states, plus live refresh on
  `budget-ledger-updated`), without ever merging ledger expenses into the
  cost-snapshot remaining difference.
- **Shared Core · Out-of-catalog destination notice & one-click repair entry (`TC-03`)**:
  saved trips with free-text destinations outside the 95-key Malaysian catalog
  now display an explicit MD3 boundary notice in the shared `TripDetailPage`
  header, M1 `TripDestinationPage`, M2 `TripSetupPanel`, and `TripForm`
  explaining which catalog-dependent operations return HTTP `422` (destination
  analysis, cost snapshots, itinerary generation) versus which remain usable
  (category budget plans, expense ledger, journal posts), with a one-click
  **Choose Malaysian destination** repair action while preserving `/api/trips`
  API compatibility and supported catalog aliases (such as `Pulau Pinang`).
- Release notes [`docs/releases/v1.0.1.md`](docs/releases/v1.0.1.md).

### Changed

- **M4 · Manual-edit Undo grouping in the journal composer (`TC-14`)**:
  entering a contiguous manual edit session after an AI or `History` draft
  pushes the pre-edit text onto `undoStack` once and coalesces consecutive
  keystrokes, resetting the group on `Generate`/`Regenerate`, `History`
  selection, `Undo`, or post switching so `D0 → V1 → M1 → V2` unwinds step by
  step as `M1 → V1 → D0`.
- **M1 · Destination goal mismatch scoring, grouped plan confirmation & 60-second
  DeepSeek timeout** (PRs [#54](https://github.com/Masaomi114/TAOAS/pull/54),
  [#55](https://github.com/Masaomi114/TAOAS/pull/55), and
  [#56](https://github.com/Masaomi114/TAOAS/pull/56)): preserve unresolved goals
  and reply language without inferring numeric scores from prose (`#54`), confirm
  and persist selected grouped destination + date plans on saved trips while
  rejecting mismatched trip analyses (`#56`), and allow 60 seconds per DeepSeek
  attempt (up to 2 attempts; 10 seconds default for other external HTTP calls)
  with a 10-second delayed English waiting status in M1 (`#55`).
- **M2 · Simplified `Cost snapshot` workspace without live quote providers**
  (PR [#58](https://github.com/Masaomi114/TAOAS/pull/58)): renamed the primary
  M2 tab to **Cost snapshot**, collapsed external fare and stay recommendations
  by default (honestly reporting `unavailable` when no commercial provider is
  connected), removed the duplicate trip-creation link, and stopped automatic
  quote searches after saving snapshots or category budgets.
- Clarified `--reset-data` documentation across `packaging/README-FIRST.txt`,
  `packaging/README.md`, and `docs/demo-setup.md` (confirming `YES` deletes the
  entire local `%LOCALAPPDATA%\TAOAS` directory including SQLite database, `.env`
  settings, saved API keys, encryption key, and logs).
- Bumped application version to `1.0.1` across `backend/app/__init__.py`,
  `frontend/package.json`, `frontend/package-lock.json`, and generated OpenAPI /
  TypeScript contracts.

## [1.0.0] - 2026-12-22 – Full four-module framework integration, Travel Moments & Desktop MD3

### Added

- **M2 · Persisted budget snapshots, category budget planner & Expense Ledger**
  (PR [#40](https://github.com/Masaomi114/TAOAS/pull/40), migrations
  `0008_budget_saved_estimates` and `0009_budget_currency`): immutable transport
  and accommodation cost snapshots (`POST /api/budget/v1/estimate`,
  `GET /api/budget/v1/{trip_id}/estimates/{id}`), category budget allocation,
  independent `Expense Ledger` (`POST /api/budget/v1/{trip_id}/expenses`), and
  `expected_currency` `409` optimistic concurrency protection.
- **M4 · Travel Moments community, MYT trip albums & 5-version caption history
  with multi-step Undo** (PR [#42](https://github.com/Masaomi114/TAOAS/pull/42),
  migrations `0010_journal_moments`, `0011_journal_community`, and
  `0012_journal_album`): up to 5 AI caption drafts from original details with
  `History` switching and continuous `undoStack` rollback; `Private / Public`
  audience controls with withdrawal confirmation; public `/moments` feed (guest
  read-only browsing, signed-in idempotent likes and comments); and **Share
  Entire Trip** revocable photo/caption albums grouped by Malaysia Time (MYT),
  independent of single-post share links.
- **Cross-module itinerary conflict `/replan` & verified journal stop links**
  (PR [#43](https://github.com/Masaomi114/TAOAS/pull/43)):
  `POST /api/itinerary/{trip_id}/replan` for explicit user-confirmed lock
  release after destination or date changes; `verify_itinerary_item` write-time
  stop ownership validation and `itinerary_item_status` (`current`,
  `historical`, `missing`, `unlinked`) projection on journal entries.
- **Shared saved-budget applicability layer & M3 2-column desktop workspace**
  (PR [#44](https://github.com/Masaomi114/TAOAS/pull/44)): `lib/savedBudget.ts`
  and `useSavedTripBudget.ts` for read-only M2 budget consumption, plus M3
  2-column desktop timeline, mutually exclusive work panels, top budget strip,
  and conflict lock-release `replan` dialog.
- **M4 3-day parallel `TripOverviewPanel` fused with Travel Moments & albums**
  (PR [#45](https://github.com/Masaomi114/TAOAS/pull/45)): 3-column day-by-day
  trip overview with `>3`-day group paging and day pills, separated 3-metric
  budget cards (Trip Limit / Transport & Stay Estimate / Recorded Ledger
  Expenses), stop-linked post creation & jump-back, and `order`-only post
  reordering preserving public visibility and reactions.
- **M1 saved-trip direct goal check, fixed-date multi-destination comparison &
  confirmed destination switch** (PRs [#38](https://github.com/Masaomi114/TAOAS/pull/38),
  [#47](https://github.com/Masaomi114/TAOAS/pull/47),
  [#48](https://github.com/Masaomi114/TAOAS/pull/48), and
  [#49](https://github.com/Masaomi114/TAOAS/pull/49)): check saved trip goals on
  `/trips/:id/destination` without a duplicate destination form, request ranked
  fixed-date Malaysian alternatives (`POST /api/destination/consult/compare`),
  and confirm switching the saved trip's destination in an MD3 modal dialog.
- Release notes [`docs/releases/v1.0.0.md`](docs/releases/v1.0.0.md).

### Changed

- **Full Desktop Material Design 3 unification** (PR [#46](https://github.com/Masaomi114/TAOAS/pull/46)):
  migrated all 14 shared UI primitives, `NavBar`, `TripDetailPage`, M1 desktop
  welcome panorama (`1366×768` above-the-fold fit), `MomentsPage` grid, and
  `TripShare` off legacy Apple HIG tokens to `--md-sys-*` (`#8B5000` Sunset
  Orange, Light & Dark modes, `125%` Windows DPI scaling).
- `PATCH /api/trips/{id}` skips database writes and leaves `updated_at`
  unchanged when submitted values match existing fields (`T10`, PR [#43](https://github.com/Masaomi114/TAOAS/pull/43)).
- Saved-trip M1 `/api/destination/analyze` and `alternatives` removed synthetic
  stub weather/news and skip undated advisories without fabricating timestamps
  (PR [#43](https://github.com/Masaomi114/TAOAS/pull/43)).
- Bumped application version to `1.0.0` across `backend/app/__init__.py`,
  `frontend/package.json`, `frontend/package-lock.json`, and generated OpenAPI /
  TypeScript contracts; merged milestone delivery into `main` (PR [#50](https://github.com/Masaomi114/TAOAS/pull/50)).

## [0.8.4-beta] - 2026-12-15 – MD3 desktop shell, travel assistant draft flow & DeepSeek startup setup

### Added

- Standalone pre-launch DeepSeek API setup dialog (`app/launcher_setup.py`,
  Tkinter) in `TAOAS.exe`: double-clicking `TAOAS.exe` opens a setup window to
  enter, show/hide, paste, clear or review the DeepSeek API key, model and
  reasoning effort before starting the server, with **Save & Start TAOAS** and
  **Skip (Start without AI)** actions. Settings are saved locally to
  `%LOCALAPPDATA%\TAOAS\.env` without disturbing `SETTINGS_ENCRYPTION_KEY`.
  Added `--skip-setup` and `--setup-only` CLI options (`--no-browser` and
  `TAOAS_SKIP_SETUP=1` also bypass the dialog for automated/CI runs).
- `DEEPSEEK_REASONING_EFFORT` backend configuration setting (`none`, `low`,
  `high`, `max`) for DeepSeek language provider requests (PR [#32](https://github.com/Masaomi114/TAOAS/pull/32)).

- Material Design 3 system tokens (`--md-sys-*`) in `frontend/src/styles/tokens.css`:
  light, dark and system-dark colour roles from the `#8B5000` Tonal Spot scheme,
  caution (amber) and success extra colours, type scale, shapes, elevation,
  state layers, motion and desktop layout sizes, with contrast tests.
- Roboto Flex font (`@fontsource-variable/roboto-flex`), MD3 text classes
  (`.md-title-large` etc.), MD3 `Button` variants (`filled`, `tonal`,
  `outlined`, `text`), `useWideLayout()` for the wide desktop container and the
  `PenangIllustration` component; MD3 samples on `/design`.
- Trip page navigation rail: Destination, Budget, Itinerary and Journal on the
  left, the open one taken from the URL, with a skippable "Continue to …" link
  under each section. `AssistantLayout` now wraps `/destination` and
  `/trips/new` so the assistant and the trip form can share state later.
- Shared trip state for the module tasks: `lib/tripDraft.ts` with
  `TripDraftProvider` / `useTripDraft()` (an in-memory trip draft per account,
  shared by the assistant and the trip form; assistant replies never overwrite
  what the user typed or cleared, and late replies are ignored), and
  `lib/tripBudget.ts` with `useTripBudget()` (the latest budget calculation of
  the open trip, kept per account and trip; edits clear it and out-of-order
  answers are ignored). Test hosts in `frontend/src/test/tripHost.tsx`.
- Malaysian destination catalogue (`lib/malaysiaDestinations.ts`: 16 states and
  federal territories, 67 standard names, 28 aliases, matching the backend's
  timezone and area tables) and the `DestinationPicker` component (search,
  quick picks, browse by state, keyboard and input-method safe).
- The trip's Destination section shows the saved trip, a one-time "Trip saved"
  note after creation, and an optional "Check destination" (culture/nature
  balance, catalogue scores with source).
- `DraftSuggestions`: values the assistant proposed for fields the user already
  filled in, with "Use" and "Keep mine".

### Changed

- The travel assistant fills the shared trip draft: replies are merged field
  by field, a "Plan by hand" / trip draft column sits on the right, "Review
  trip details" is always available, chats survive a visit to `/trips/new`,
  messages are sent before (not after) the display translation, and the goal
  check is optional with Malaysia fixed and nationality optional.
- `/trips/new` is now "Check your trip": every value comes from the shared
  draft, the destination must be on the Malaysian list, "Create trip" sends
  one request (no resend on double click, repeated Enter or a network error)
  and opens the new trip on its Destination section.

- Top app bar: 64 px MD3 bar; the brand and "Travel assistant" open
  `/destination`, and "My trips" stays selected inside a trip.
- The page background and body font now use the MD3 surface and Roboto Flex;
  the sign-in page's `--m3-*` tokens now point at the orange MD3 roles. Older
  `--color-*` tokens are kept until MD3 PR 9.
- The signed-in home is now the travel assistant: `/` and a missing or invalid
  `?next=` after sign-in go to `/destination` (a valid in-app deep link still
  wins).
- The trip page shows a one-line summary (origin, dates, travellers, budget
  limit) with "Trip details" for interests and requests, instead of two large
  cards. Switching sections keeps the trip loaded; opening another trip starts
  fresh.
- Back and Cancel on `/trips/new` return to the assistant or My trips,
  whichever opened the form.

## [0.7.6-beta] - 2026-12-15 – Repository docs, target OpenAPI & PR version ledger (PR [#31](https://github.com/Masaomi114/TAOAS/pull/31))

### Added

- [Versions.md](Versions.md): Chinese PR-by-PR version history (`0.0.1-ea`
  through `0.7.6-beta`), module readiness matrix and Alembic migration timeline,
  cross-linked from the READMEs and this changelog.

### Changed

- Application version updated to `0.7.6-beta` (`v0.7.6 BETA`) in
  `backend/app/__init__.py`, `frontend/package.json`, `frontend/package-lock.json`
  and the exported OpenAPI contracts, backfilling intermediate SemVer versions
  for every merged PR since `0.0.1-ea`.
- Synchronized `README.md`, `backend/README.md`, `frontend/README.md`,
  `AGENTS.md`, `backend/.env.example`, `app/launcher.py` first-run `.env`
  comments, `backend/docs/database-design.md` (all 12 tables and `0007` head),
  `backend/docs/m3-catalog-review.md`, running and v1 contract docs,
  `packaging/README.md`, `packaging/README-FIRST.txt`, `docs/demo-setup.md` and
  `docs/documentation-audit.md` with `dev`.
- Updated `scripts/export_target_openapi.py`, `backend/contracts/v1/openapi.json`
  and `frontend/src/api/target-schema.d.ts` to export M3 manual item creation
  and deletion (`POST`/`DELETE /api/itinerary/{trip_id}/items*`), mark
  `GET /api/destination/factors` and `POST /api/destination/suggest-weights` as
  implemented, and set `x-authentication: public` on `/api/users/login`,
  `/register` and `/logout`.

## [0.7.5-beta] - 2026-12-14 – First Beta release: `v0.2.0 Beta` (PR [#30](https://github.com/Masaomi114/TAOAS/pull/30), tag `v0.2.0-beta`)

The first published **Beta** build on GitHub Releases
(`TAOAS-v0.2.0-beta-windows-x64.zip`). **Beta means most of the app now does
real work**: accounts, trips, itineraries and the journal are real, destination
analysis is partly real, and budget still uses example prices. Release notes:
[docs/releases/v0.2.0-beta.md](docs/releases/v0.2.0-beta.md).

### Added

- Windows app release `TAOAS-v0.2.0-beta-windows-x64.zip` (published under Git
  tag `v0.2.0-beta`), [v0.2.0 Beta release notes](docs/releases/v0.2.0-beta.md),
  and updated sign-in guidance in `packaging/README-FIRST.txt` and
  `docs/demo-setup.md`.

## [0.7.4-ea] - 2026-12-14 – README feature status & changelog sync (PR [#29](https://github.com/Masaomi114/TAOAS/pull/29))

### Changed

- The root `README.md` now shows each module's status on `dev` next to its
  v0.1.0 EA status (itinerary and journal complete, destination partly real,
  budget unchanged), and records the M1, M4 and localized date-field entries in
  the changelog.

## [0.7.3-ea] - 2026-12-14 – Material Design 3 frontend migration guide (PR [#28](https://github.com/Masaomi114/TAOAS/pull/28))

### Changed

- The frontend is moving from the Apple HIG look to Material Design 3 (seed
  colour sunset orange `#8B5000`, Roboto Flex, adaptive navigation). The
  [Material 3 design guide](frontend/docs/md3-design.md) and a
  [visual preview](frontend/docs/md3-preview.html) describe the decisions, the
  ten-PR migration timeline and the token and component mapping; `AGENTS.md`,
  the READMEs and the demo checklist now point to it. The code follows in later
  pull requests.

## [0.7.2-ea] - 2026-12-14 – Standalone destination consultant page (PR [#27](https://github.com/Masaomi114/TAOAS/pull/27))

### Fixed

- Gave the destination AI travel consultant its own page at `/destination` with
  a **Destination** link in the top navigation bar; "Continue to trip details"
  opens `/trips/new` with the confirmed consultation results filled in.

## [0.7.1-ea] - 2026-12-14 – Self-service sign-up & removal of `FAKE_AUTH` (PR [#26](https://github.com/Masaomi114/TAOAS/pull/26))

### Added

- Sign-up: a two-step Material 3 `/register` page (email, then password twice)
  and `POST /api/users/register`. Only the email format is checked; no email
  is sent. New accounts are signed in at once and are never admins.
- Built-in team accounts expanded with Jin Leyan (`jinleyan@student.usm.my`,
  non-admin) and `ADMIN_EMAILS` expanded to include Ji Tianjiao, Lin Huajian,
  Lin Genping and `test@taoas.local`.

### Removed

- `FAKE_AUTH`: there is no way to skip signing in. An old `FAKE_AUTH` value
  in `.env` is ignored, and the Windows app no longer writes it.

## [0.7.0-ea] - 2026-12-14 – Password sign-in & per-user data isolation (PR [#25](https://github.com/Masaomi114/TAOAS/pull/25))

### Added

- Sign-in: a Material 3 `/login` page, `POST /api/users/login` and
  `/logout` with a signed HttpOnly cookie and salted PBKDF2 password hashes.
  Every page needs a signed-in account; each account sees only its own data
  (a test checks this across trips, destination, budget, itinerary and journal).
  Every start creates the built-in accounts and the demo account
  `test@taoas.local` (password `123456`). Data sources are limited to
  `ADMIN_EMAILS`.
- Updated the Windows app CI smoke test to verify unauthenticated `401`
  responses and sign in before calling protected endpoints.

## [0.6.0-ea] - 2026-12-14 – Module 3 itinerary planning & nationwide Malaysia catalog (PR [#24](https://github.com/Masaomi114/TAOAS/pull/24))

### Added

- Itinerary (M3) on the v1 contract: curated Penang attraction catalog
  (`GET /api/itinerary/attractions`), priority-based generation with locked
  items, saved immutable versions with `expected_version` checks, PATCH edits,
  staleness detection, paginated version history (`GET /{trip_id}/versions`),
  read-only historical versions (`GET /{trip_id}/versions/{version}`),
  `resolve_item_reference()` for journal links, an itinerary page with an
  attraction picker, priority and day-window options, lock/move editing and
  version history, optional `overflow: "unschedule"` with saved `unscheduled`
  lists, and migration `0007_itinerary_create_snapshot`.
- Itinerary manual edits: `POST /api/itinerary/{trip_id}/items` adds one
  catalog attraction as a locked visit (exact time or best free slot) and
  `DELETE /api/itinerary/{trip_id}/items/{item_id}` removes a visit; both save
  a new version with `change_kind` (`generated`, `item_updated`, `item_added`,
  `item_removed`).
- Nationwide M3 attraction catalog & curated supplements:
  `scripts/build_malaysia_catalog.py` builds `app/itinerary/catalog_malaysia.py`
  from OpenStreetMap (ODbL) and Wikidata (CC0) with a state-by-state human
  review list (`backend/docs/m3-catalog-review.md`), resumable Overpass/PBF
  extraction and per-attraction OSM reminders (`reminder_notes`), combined with
  an expanded 100-place Penang Island catalog and 108 regional supplements
  (`CURATED_ATTRACTIONS_BY_REGION` in `app/itinerary/catalog_data.py`) to cover
  435 attractions across 95 Malaysian destination names (English and Malay),
  plus `scripts/import_osm_attractions.py`.
- openrouteservice route provider (`api.heigit.org/openrouteservice`, API key
  from Data Sources or `ROUTES_API_KEY`), `test-ors.cmd` for opt-in live route
  testing, and `test-oracle.cmd` + extended `scripts.oracle_setup test`
  covering the M3 itinerary flow on `TAOAS_TEST`.

### Fixed

- `get_trip_snapshot_for_user()` and the new `is_supported_destination()` now
  accept all 95 Malaysian destination names understood by the itinerary catalog
  (including `"Melaka, Malaysia"`), shared across trips, destination analysis
  and itinerary; destination analysis scores `natural_attractions` and
  `cultural_sites` from `app.itinerary.service.list_destination_attractions()`,
  and itinerary drops the temporary `trip_input.py` adapter.
- M3 conflicts now include `outside_day_window` when a visit starts before
  `day_start_time` or ends after `day_end_time`.

## [0.5.1-ea] - 2026-12-14 – Journal photos, AI captions & revocable share snapshots (PR [#22](https://github.com/Masaomi114/TAOAS/pull/22))

### Added

- Journal photos (`0005_journal_create_photos`): up to 9 photos per post (JPEG,
  PNG or WebP, at most 5 MB and 24 MP each, stripped of metadata and stored as
  display-sized WebP), cover-first gallery reordering, and single-post ZIP
  photo downloads (`GET /api/journal/entries/{entry_id}/photos.zip`).
- AI-written social media captions (`POST /api/journal/trip/{trip_id}/caption`,
  powered by DeepSeek through `app.integrations`) with undo and editable copy
  text.
- Revocable single-post public share snapshots (`0006_journal_share_snapshots`,
  `GET`/`POST`/`DELETE /api/journal/entries/{entry_id}/share-link` and public
  read-only `/api/journal/shared/{code}`), omitting private `notes` and keeping
  published snapshots isolated from later post edits.

## [0.5.0-ea] - 2026-12-14 – Persisted travel journal basics (PR [#21](https://github.com/Masaomi114/TAOAS/pull/21))

### Added

- Persisted travel journals (`0004_journal_create_posts`: `journal_book`,
  `journal_entry`): one journal per trip (auto-created on first post in the UI,
  409 on duplicate `POST /api/journal`), posts tied to a place (suggested from
  the trip's itinerary), editing, consecutive reordering and confirmed deletion.

## [0.4.0-ea] - 2026-12-13 – Module 1 destination analysis & AI consultant (PR [#20](https://github.com/Masaomi114/TAOAS/pull/20))

### Added

- Destination analysis (M1): an AI travel consultation (DeepSeek, through
  `app.integrations`) that collects goals and factors in a chat
  (`POST /api/destination/consult`), exposes the factor catalog
  (`GET /api/destination/factors`), suggests factor weights
  (`/suggest-weights`), recalculates the score after a low-scoring goal is
  removed (`/consult/recalculate`), proposes only plans that score higher
  (`/consult/alternatives`), lets goals be edited before the trip is created,
  and translates displayed user text in English or Chinese (`/translate`).
- Live consultation evidence & shared snapshot helpers: keyless `gdelt`
  (GDELT DOC API) and `us-travel-advisories` (U.S. Department of State Travel
  Advisories) news providers selectable on Data Sources, Open-Meteo historical
  same-season climate normals (`get_climate_normals`) marked `is_estimate: true`
  beyond the 14-day forecast window, and
  `app.trips.service.get_trip_snapshot_for_user()`. When enabled on Data
  Sources, `/consult` uses these live providers; saved-trip `/analyze` and
  `/{trip_id}/summary` still return example weather and news.

## [0.3.4-ea] - 2026-12-13 – Localized date field format (PR [#19](https://github.com/Masaomi114/TAOAS/pull/19))

### Changed

- Date fields show and read dates as day/month/year in English and
  year/month/day in Chinese.

## [0.3.3-ea] - 2026-12-05 – Contributor rules clarification (PR [#18](https://github.com/Masaomi114/TAOAS/pull/18))

### Changed

- Clarified Oracle 11g live acceptance requirements, cross-module trip access
  boundaries and OpenAPI / TypeScript regeneration commands in `AGENTS.md`.

## [0.3.2-ea] - 2026-11-14 – Repository documentation & branch audit (PR [#17](https://github.com/Masaomi114/TAOAS/pull/17))

### Changed

- Development, migration, demo and database-design documentation aligned to
  distinguish the running stub APIs, v1 target contracts and historical
  v0.1.0 EA packaging, recorded with merged-branch cleanup evidence in
  [docs/documentation-audit.md](docs/documentation-audit.md).

## [0.3.1-ea] - 2026-11-14 – Oracle 11g sole database policy (PR [#16](https://github.com/Masaomi114/TAOAS/pull/16))

### Changed

- Backend feature development and acceptance standardized on Oracle 11g only
  (`TAOAS_DEV` for development and `TAOAS_TEST` for integration tests); MySQL
  adaptation cancelled, while SQLite/PostgreSQL remain legacy regression
  coverage.

## [0.3.0-ea] - 2026-11-14 – Target API contracts v1 (PR [#15](https://github.com/Masaomi114/TAOAS/pull/15))

### Added

- Separate target API contracts in `backend/contracts/v1/`, target Pydantic
  snapshot models, reproducible target OpenAPI (`scripts/export_target_openapi.py`)
  and frontend types (`src/api/target-schema.d.ts`), and contract safety tests.

## [0.2.1-ea] - 2026-11-09 – Sync Oracle support into `dev` (PR [#14](https://github.com/Masaomi114/TAOAS/pull/14))

### Changed

- Synchronized the Oracle 11g Thick-mode support merged on `main` back into
  `dev`.

## [0.2.0-ea] - 2026-11-09 – Oracle 11g Thick-mode support & dev launcher (PR [#13](https://github.com/Masaomi114/TAOAS/pull/13))

### Added

- Oracle 11g Thick-mode support (`python-oracledb==3.4.2`), portable storage
  types (`PortableJSON`, `PortableBoolean`, `PortableDateTime`, `OracleText`,
  `indexed_text`), explicit NCLOB binding (`ORA-24816` prevention) and
  sequence-backed keys for `user_account`, `trip_plan` and `datasource_setting`;
  Oracle setup, seed and acceptance-test helpers (`scripts.oracle_setup`).
- `start-dev.cmd` starts migrations, FastAPI and Vite in one console with a
  prompted development password.

## [0.1.0-ea] - 2026-10-30 – v0.1.0 EA (Early Access) (PR [#12](https://github.com/Masaomi114/TAOAS/pull/12))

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

## Pre-0.1.0-ea foundation PR versions (`0.0.1-ea` – `0.0.10-ea`)

The ten merged Pull Requests on `dev` that built the `0.1.0-ea` foundation
(full details in [Versions.md](Versions.md)):

- **`0.0.10-ea`** (2026-10-30, PR [#11](https://github.com/Masaomi114/TAOAS/pull/11), `b8652ca`): Draft database design guide (`backend/docs/database-design.md`) for module owners.
- **`0.0.9-ea`** (2026-10-30, PR [#10](https://github.com/Masaomi114/TAOAS/pull/10), `038c3b4`): External integrations layer (Open-Meteo weather & geocoding, 30-min cache), `datasource_setting` table (`0003`) with Fernet key encryption, and the `/settings/data-sources` page.
- **`0.0.8-ea`** (2026-10-30, PR [#9](https://github.com/Masaomi114/TAOAS/pull/9), `c1df929`): SQLite foreign-key enforcement and single-head Alembic migration-chain tests.
- **`0.0.7-ea`** (2026-10-30, PR [#8](https://github.com/Masaomi114/TAOAS/pull/8), `09fcbbc`): React + TypeScript + Vite frontend skeleton, light/dark design tokens, `/design` gallery and module page shells.
- **`0.0.6-ea`** (2026-10-30, PR [#6](https://github.com/Masaomi114/TAOAS/pull/6), `4dea0c4`): Draft running API contracts (`backend/contracts/*.md`, `openapi.json`) and working stub endpoints for M1–M4.
- **`0.0.5-ea`** (2026-10-30, PR [#4](https://github.com/Masaomi114/TAOAS/pull/4), `7f11a2a`): Shared `/api/trips` CRUD API, `trip_plan` table (`0002`), ownership checks and `get_trip_for_user()`.
- **`0.0.4-ea`** (2026-10-30, PR [#5](https://github.com/Masaomi114/TAOAS/pull/5), `4086e1f`): Clarified team-enforced `main` branch protection wording in `AGENTS.md`.
- **`0.0.3-ea`** (2026-10-29, PR [#3](https://github.com/Masaomi114/TAOAS/pull/3), `d8af1c1`): Added `main` branch protection rules to `AGENTS.md`.
- **`0.0.2-ea`** (2026-10-29, PR [#2](https://github.com/Masaomi114/TAOAS/pull/2), `d7335d4`): Temporary fake authentication (`FAKE_AUTH`), `user_account` table (`0001`), `GET /api/users/me` and PostgreSQL CI coverage.
- **`0.0.1-ea`** (2026-10-29, PR [#1](https://github.com/Masaomi114/TAOAS/pull/1), `b0d4f5a` & initial commit `2398517`): FastAPI backend skeleton and `AGENTS.md` Git workflow rules.

[Unreleased]: https://github.com/Masaomi114/TAOAS/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/Masaomi114/TAOAS/releases/tag/v1.0.0
[0.8.4-beta]: https://github.com/Masaomi114/TAOAS/releases/tag/v0.8.4-beta
[0.7.6-beta]: https://github.com/Masaomi114/TAOAS/compare/e0b3139...56957f0
[0.7.5-beta]: https://github.com/Masaomi114/TAOAS/releases/tag/v0.2.0-beta
[0.7.4-ea]: https://github.com/Masaomi114/TAOAS/compare/a6fae18...e70d01b
[0.7.3-ea]: https://github.com/Masaomi114/TAOAS/compare/fc1c429...a6fae18
[0.7.2-ea]: https://github.com/Masaomi114/TAOAS/compare/608d1ef...fc1c429
[0.7.1-ea]: https://github.com/Masaomi114/TAOAS/compare/e2516bd...608d1ef
[0.7.0-ea]: https://github.com/Masaomi114/TAOAS/compare/49a548f...e2516bd
[0.6.0-ea]: https://github.com/Masaomi114/TAOAS/compare/11eb5b5...49a548f
[0.5.1-ea]: https://github.com/Masaomi114/TAOAS/compare/3fa8358...11eb5b5
[0.5.0-ea]: https://github.com/Masaomi114/TAOAS/compare/b34bf3b...3fa8358
[0.4.0-ea]: https://github.com/Masaomi114/TAOAS/compare/67126fc...b34bf3b
[0.3.4-ea]: https://github.com/Masaomi114/TAOAS/compare/9699d86...67126fc
[0.3.3-ea]: https://github.com/Masaomi114/TAOAS/compare/b119026...9699d86
[0.3.2-ea]: https://github.com/Masaomi114/TAOAS/compare/1150c6c...b119026
[0.3.1-ea]: https://github.com/Masaomi114/TAOAS/compare/5c11be9...1150c6c
[0.3.0-ea]: https://github.com/Masaomi114/TAOAS/compare/758f475...5c11be9
[0.2.1-ea]: https://github.com/Masaomi114/TAOAS/compare/6766d53...758f475
[0.2.0-ea]: https://github.com/Masaomi114/TAOAS/compare/v0.1.0-ea...6766d53
[0.1.0-ea]: https://github.com/Masaomi114/TAOAS/releases/tag/v0.1.0-ea
