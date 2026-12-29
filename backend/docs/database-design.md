# TAOAS database design and implementation status

This guide distinguishes the existing schema from the storage needed by the
[target API contracts v1](../contracts/v1/README.md). The earlier table sketch
predated those contracts and is superseded by the requirements below. Suggested
business table names are design guidance, not implemented tables or migrations.
Module owners finalize physical designs with the integration lead as they
implement the target contracts.

## Existing database

Backend feature development, integration and acceptance target **Oracle 11g**.
Use `TAOAS_DEV` for development and the separate `TAOAS_TEST` for acceptance.
SQLite/PostgreSQL support remains for existing regression tests and legacy
packaging; MySQL adaptation is cancelled.

| Module | Existing table(s) | Alembic revision |
| --- | --- | --- |
| users | `user_account` | `0001_user_account` |
| trips | `trip_plan` | `0002_trip_plan` |
| datasources | `datasource_setting` | `0003_datasources_setting` |
| journal | `journal_book`, `journal_entry` | `0004_journal_posts` |
| journal | `journal_photo` | `0005_journal_photos` |
| journal | `journal_post_share`, `journal_shared_photo` | `0006_journal_share_snapshots` |
| itinerary | `itin_itinerary`, `itin_activity`, `itin_version`, `itin_version_item` | `0007_itinerary_snapshot` |
| budget | `budget_estimate_snapshot`, `budget_plan`, `budget_expense` | `0008_budget_saved_estimates`, `0009_budget_currency` |
| journal | `journal_moment`, `journal_like` | `0010_journal_moments` |
| journal | `journal_public_moment`, `journal_comment` | `0011_journal_community` |
| journal | `journal_album`, `journal_album_post`, `journal_album_photo` | `0012_journal_album` |
| itinerary | `itin_custom_place` | `0013_itinerary_custom_places` (current head) |

These definitions live in their modules' `models.py` (23 application tables plus
`alembic_version`, with 14 Oracle sequences). Destination (`dest_`) operates as a
stateless consultation, comparison and live/catalog evaluation service without
dedicated database tables. `trip_plan` has no physical `timezone` column;
`app.trips.service.get_trip_snapshot_for_user()` resolves the destination's IANA
timezone (`Asia/Kuala_Lumpur` or `Asia/Kuching`) through `app/trips/timezones.py`.

## Ownership and storage rules

- Each module owns its tables and uses its prefix: `dest_`, `budget_`, `itin_`,
  `journal_`, `trip_`, `user_`, `datasource_`.
- Other modules use HTTP or the service functions published in the contracts.
  Never import another module's models or query its tables. References to
  another table in foreign-key declarations do not permit cross-module queries.
- Missing external data is SQL NULL with the corresponding availability state.
  Zero is a known value, such as zero cost; it is not a substitute for unknown.
- Preserve source, retrieval/publication time and estimate flags alongside data.
  Preserve complete inputs and calculation/algorithm versions for historical results.
- Small payload lists and snapshots can use `PortableJSON`; Oracle 11g stores
  them as encoded NCLOB, not a native JSON column. Fields needed for SQL
  filtering, sorting, uniqueness and joins need suitable separate columns.
- Use the existing Oracle-compatible types in `app/core/db_types.py` where
  appropriate. Primary keys use sequences; do not use 12c IDENTITY or MAX(id)+1.
  Table, index, sequence and constraint names must fit the 30-character limit.
- Do not compare, order or index encoded LOB payloads. Use deliberately sized
  indexable columns for keys. Validate new numeric/storage choices on Oracle.
- Existing timestamps store naive UTC with microseconds. Target DTOs require
  aware UTC: restore UTC explicitly at the service boundary when reading them.
  Local itinerary dates/times retain the destination's IANA timezone separately.
- JSON money remains numeric. Target budget calculations use Decimal with
  ROUND_HALF_UP, not binary-float rounding; the current trip budget column's
  BINARY_DOUBLE compatibility does not prescribe future budget table types.

## Business storage status and requirements

### Optional future persistence (`dest_`)

#### Destination (`dest_` — stateless in `v1.0.0`; optional v1 snapshot design)

See [M1](../contracts/v1/destination.md).

- Save each analysis with a stable ID, full input snapshot, algorithm version,
  nullable total score/status, available-weight coverage and original factor order.
- Save factor scores, effective weights, source/time and explanations. Unknown
  scores remain NULL; known zero scores remain available.
- Save one weather row per trip date, individual field states, coverage and the
  original evidence used for summaries. News relevance is a number in 0..1,
  not a string; preserve article and query-level provenance separately.
- Own the reviewed Malaysian candidate directory. Each alternative comparison
  needs its own immutable record linked to the analysis, common factor set,
  coverage, directory version, considered candidates and skipped reasons.
- Select latest analysis by `(analyzed_at DESC, analysis_id DESC)`; preserve
  stable ordering and the first-page upper bound for history pagination.

Possible table families include `dest_analysis`, `dest_factor_score`,
`dest_weather_day`, `dest_news_item`, candidate and comparison tables. These
names do not define a complete physical schema.

### Implemented business storage and v1 alignment notes

#### Budget (`budget_` — implemented in `0008_budget_saved_estimates` & `0009_budget_currency`)

See [running M2 contract](../contracts/budget.md) and [M2 v1 target](../contracts/v1/budget.md).

- Implemented tables: `budget_estimate_snapshot` (`budget_est_snap_seq`),
  `budget_plan` (`budget_plan_seq`), and `budget_expense` (`budget_expense_seq`).
- Stores each estimate's full trip/request snapshot and calculation version under
  `/api/budget/v1/*`, including `rooms`, original prices, `transport_mode`, and
  original `currency` (guarded against concurrent currency changes with HTTP 409).
- Transport is the whole-party return total; accommodation uses rounded per-room
  nightly price × rooms × nights (`Decimal` `ROUND_HALF_UP`). Missing amounts
  remain `NULL` with paired `"unavailable"` status—never fake demonstration fares.
- `GET /api/budget/v1/{trip_id}` and `/estimates` read persisted immutable
  snapshots sorted by `(estimated_at DESC, estimate_id DESC)`. Category plans
  and `Expense Ledger` rows store their original currency and remain strictly
  separated from transport/accommodation cost estimates.

#### Itinerary (`itin_` — implemented in `0007_itinerary_snapshot`)

See [M3](../contracts/v1/itinerary.md) and the [running M3 contract](../contracts/itinerary.md).

- Implemented tables: `itin_itinerary` (one current-version pointer per trip),
  `itin_activity` (stable, never-reused logical `item_id`), `itin_version`
  (immutable saved versions with `input_snapshot`, `generation_input`,
  `unscheduled` and `change_kind`), and `itin_version_item` (activities of one
  version with local wall-clock seconds, route provenance and frozen attraction
  snapshot).
- Satisfies the v1 storage rules: M3 owns its reviewed attraction catalog,
  generation and effective edits atomically allocate immutable versions guarded
  by `expected_version`, locked items are preserved on regeneration, and
  historical responses never re-join mutable catalog or live route data.

#### Journal (`journal_` — implemented in `0004`–`0006` and `0010`–`0012`)

See [running M4 contract](../contracts/journal.md) and [M4 v1 target](../contracts/v1/journal.md).

- Persisted tables (12 tables owned by `journal`):
  - Core books, posts & private photos (`0004`–`0005`): `journal_book`
    (`journal_book_seq`, unique `trip_id`), `journal_entry`
    (`journal_entry_seq`, ordered posts with `place_name`, verified soft
    `itinerary_item_id`, private `notes` and `photo_paths`), and `journal_photo`
    (private display-sized WebP bytes in `LargeBinary`).
  - Single-post share snapshots (`0006`): `journal_post_share` and
    `journal_shared_photo` (revocable single-post HTML/WebP snapshots omitting
    `notes` and surviving later edits to the source post).
  - Travel Moments community (`0010`–`0011`): `journal_moment` (member feed
    opt-in), `journal_public_moment` (public guest opt-in and optional
    `sample_topic`), `journal_like` (composite `(entry_id, user_id)` likes), and
    `journal_comment` (`journal_comment_seq` with `ix_journal_comment_entry_id`).
  - Revocable trip albums (`0012`): `journal_album`, `journal_album_post`
    (`ix_journal_album_post_code`), and `journal_album_photo` (`LargeBinary`
    snapshot copies grouped by Malaysia Time posting dates, independent of
    single-post links).
- Additional target requirements if/when cutting over to the full
  [v1 journal DTOs](../contracts/v1/journal.md):
  - Multi-entry share management (`ShareSnapshotRead` / `PublicShareRead`),
    separate management `share_id` vs hashed public token, and paginated share
    listings.
  - If moving photo bytes from database `LargeBinary` columns to private local
    file storage (`PhotoUploadMetadata` multipart uploads), store only opaque
    storage keys in the database and add retryable physical file cleanup on
    post/share revocation and trip deletion.

## Cross-module lifecycle

Each trip-owned top-level business record references `trip_plan.id` by table
name, with deletion cascades propagated through its module-owned children.
Shared catalog records need not belong to a single trip. For example:

```python
trip_id: int = Field(
    sa_column=Column(
        Integer, ForeignKey("trip_plan.id", ondelete="CASCADE"),
        index=True, nullable=False,
    )
)
```

The example assumes SQLModel's `Field` and SQLAlchemy's `Column`, `Integer`
and `ForeignKey` are imported. It is a declaration, not permission to read trips
outside the public API. Journal's activity link references the stable logical
ID; missing activities do not delete journal text or reassign its link.

## Migrations and acceptance

Follow the [backend migration guide](../README.md#database-migrations).

1. Fetch `origin` and start a feature/fix branch from `origin/dev`.
2. Inspect the current Alembic head and choose the next unused module-prefixed
   revision. At `v1.1.0`, `0001` through `0013` are occupied
   (`0013_itinerary_custom_places` is the current head); `0014` is the next candidate.
3. Add one migration for the database change; review Oracle sequence/type/DDL
   behavior. Target DTO-only changes do not require table migrations.
4. Run regression tests and Oracle upgrade/downgrade/persistence acceptance on
   the dedicated test schema. Never downgrade development or user data to base.
5. Open a PR into `dev`. All Ubuntu and Windows backend/frontend jobs must pass.

`tests/core/test_migration_chain.py` already enforces a single head and unique
revision/file numbers. Do not rewrite merged migrations. If an unmerged
migration was already applied or shared, coordinate its upgrade path before
renumbering. The [v1 decisions](../contracts/v1/decisions.md) and each module's
acceptance list remain the source of truth for business storage requirements.
