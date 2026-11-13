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

| Module | Existing table | Alembic revision |
| --- | --- | --- |
| users | `user_account` | `0001_user_account` |
| trips | `trip_plan` | `0002_trip_plan` |
| datasources | `datasource_setting` | `0003_datasources_setting` (current head) |

These definitions live in their modules' `models.py`. Destination, budget,
itinerary and journal currently have no tables. Their target DTOs and OpenAPI
do not create persistence. The existing trips table also has no timezone
column; the target trip snapshot service remains to be implemented.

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

## Business storage requirements (not implemented)

### Destination (`dest_`)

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

### Budget (`budget_`)

See [M2](../contracts/v1/budget.md).

- Store each estimate's full trip/request snapshot and calculation version,
  including rooms, original prices, transport mode and original currency.
- Transport is the whole-party return total. Accommodation uses rounded
  per-room nightly price × rooms × nights; rooms defaults to 1.
- Costs, total, difference and over-budget may be NULL with their paired
  statuses. Unknown transport cannot become zero or a fixed example fare.
- Preserve source/time, quote units, currency and estimate flags. There is no
  current fare, hotel or currency-exchange provider; do not infer a price from routes.
- GET reads a saved estimate, never recalculates it. Sort history by
  `(estimated_at DESC, estimate_id DESC)` with stable cursor bounds.

A `budget_estimate` family may store structured snapshots and searchable keys;
the module owner chooses normalization without changing the public DTO.

### Itinerary (`itin_`)

See [M3](../contracts/v1/itinerary.md).

- M3 owns its reviewed attraction catalog. Preserve attraction details and
  route evidence in each version instead of joining mutable catalog values
  into historical responses.
- Both generation and effective edits save immutable versions. Version
  allocation, expected-version checks and current-version changes are atomic.
- Separate stable, globally unique logical `item_id` from a version row's
  physical primary key. Reusing an item in a new version retains its logical ID.
- Save full trip/generation inputs, local date/time, timezone, locks, priority,
  travel states and estimate metadata. Preserve locked activities on regeneration.
- Reminders and conflicts can be calculated from the saved evidence using
  version-consistent rules; never recalculate history from current external data.

An `itin_itinerary` / `itin_item` / `itin_attraction` family needs additional
snapshot and logical-ID design; the earlier three-table sketch is insufficient.

### Journal (`journal_`)

See [M4](../contracts/v1/journal.md).

- Enforce one `journal_book` per trip, including concurrent creates. Entries
  have stable IDs and transactionally maintained consecutive order.
- Keep nullable `itinerary_item_id` as a soft link. Resolve current/historical/
  missing/unlinked through M3's target public service; do not add an itinerary FK.
- Store private photo keys and metadata, not absolute paths or image bytes.
  File storage and its configuration are target work, not available runtime settings.
- Separate share-management ID from public token. Store the token's hash,
  creation/revocation state and immutable selected-content snapshots.
- A membership-only `journal_share_entry` is insufficient. Public text, order,
  captions and independent photo references must survive source edits/deletions.
  Private notes and internal resource/storage identifiers never enter public DTOs.
- Revocation and trip deletion invalidate both public JSON and photo access.
  Database cascade does not remove files: journal must implement retryable
  file cleanup and compensation when file/database operations fail.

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
   revision. At this revision 0003 is occupied by datasources; 0004 is the next
   candidate, not a permanently reserved number.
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
