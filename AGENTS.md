# TAOAS contributor rules

These rules apply to all contributors and coding agents across this repository.

1. Each module (`destination`, `budget`, `itinerary`, `journal`, `trips`, `users`, `datasources`) owns its own tables. Table names use the module prefix: `dest_`, `budget_`, `itin_`, `journal_`, `trip_`, `user_`, `datasource_`, respectively.
2. A module must NEVER import another module's `models.py` or query another module's tables. Cross-module data is only obtained through that module's HTTP API or its public functions in `service.py` listed in the API contract.
3. Trip data is owned by the `trips` module. Other modules get it only through `/api/trips` or the public functions listed in [backend/contracts/trips.md](backend/contracts/trips.md) (`get_trip_for_user()`, `get_trip_snapshot_for_user()` and `is_supported_destination()`, where the first two also check that the trip belongs to the user). Never read `trip_plan` directly.
4. Every API request and response uses Pydantic/SQLModel schemas defined in that module's `schemas.py`. Changing or removing an existing field is a breaking change and needs team approval; adding optional fields is allowed.
   After changing a running endpoint or schema, run `python scripts/export_openapi.py` in `backend/` and `npm run gen:api` in `frontend/`. After changing a target (v1) schema in `backend/contracts/v1/`, run `python scripts/export_target_openapi.py`, check it with `python scripts/export_target_openapi.py --check`, and run `npm run gen:api:target`. Commit every regenerated file (see [Export the API contract](backend/README.md#export-the-api-contract)).
5. Missing external data must be returned as score/value `null` with status `"unavailable"`, never silently treated as good or bad. When a value may be unavailable, add a sibling field named `<field>_status` (`"available"` | `"unavailable"`) on the same object, without unit suffixes such as `_min`; the value itself is `null` when unavailable.
6. Estimated values must be marked with `is_estimate: true` and include their source.
7. External information (weather, news, prices) must include `source` and `retrieved_at`/`published_at`.
8. API keys come only from environment variables or from the encrypted data-source settings saved by the integration lead. Never put keys in code, the frontend, logs or Git, and never commit .env.
9. Every new feature needs pytest tests in `backend/tests/<module>/`.
   Every schema change needs exactly one Alembic migration named NNNN_<module>_<description>.py, and the migration chain must keep a single head.
10. Keep code beginner-readable: type hints, docstrings, no clever tricks.
11. Modules reach outside services only through app.integrations (get_weather_provider etc.). Never call an external API directly from a module.

## Backend database policy

- Oracle 11g is the sole database target for backend feature development, integration and acceptance. MySQL adaptation has been cancelled; do not add MySQL drivers, migrations or compatibility code.
- Use the existing Oracle Thick-mode connection setup and Alembic migrations. Develop against `TAOAS_DEV`; run database integration tests against the separate `TAOAS_TEST` schema.
- New models, queries and migrations must work on Oracle 11g. Verify database changes on Oracle before treating them as ready for integration.
- Oracle 11g limits that SQLite does not catch (details in [backend/docs/database-design.md](backend/docs/database-design.md#ownership-and-storage-rules)):
  - Table, index, sequence and constraint names must be at most 30 characters. Give long index and constraint names explicitly.
  - Primary keys use sequences through `primary_key(...)` in `app/core/db_types.py`; never use 12c `IDENTITY` or `MAX(id)+1`.
  - Use the portable types in `app/core/db_types.py` (`PortableJSON`, `PortableBoolean`, `PortableDateTime`, `OracleText`, `indexed_text`) instead of database-specific column types. Never compare, order or index JSON/LOB payloads.
  - In a migration's Oracle `downgrade`, drop tables with `DROP TABLE ... PURGE` and drop their sequences, as the existing migrations do.
- CI runs SQLite and PostgreSQL only; it never connects to Oracle. A pull request that changes models, queries or migrations must also pass `python -m scripts.oracle_setup test` against an empty `TAOAS_TEST` schema (see [backend/README.md](backend/README.md#4-run-regression-and-oracle-acceptance-tests)), and its description must say that it did.
- Existing SQLite tests and legacy packaging support remain regression infrastructure, not alternative development targets. Passing SQLite tests alone does not establish Oracle compatibility.

## Frontend rules

These rules apply to everything in `frontend/`. See [frontend/README.md](frontend/README.md) for how to follow them.

1. Shared code (`src/api`, `src/styles`, `src/theme`, `src/components`, `src/lib`, `src/pages`, `App.tsx`) is owned by the integration lead; change it only through a pull request reviewed by the integration lead.
2. Each folder in `src/modules/` is owned by that module's teammate. A module must never import from another module's folder.
3. Call the backend only through `src/api/client.ts` with the generated types. Never call `fetch` directly in a page or component.
4. After the backend contract changes, run `npm run gen:api` and commit the updated `src/api/schema.d.ts`. After a target (v1) contract change, run `npm run gen:api:target` and commit `src/api/target-schema.d.ts`.
5. The app follows Material Design 3; see [frontend/docs/md3-design.md](frontend/docs/md3-design.md). Never hard-code colours, font sizes or spacing; use the Material 3 tokens (`--md-sys-*`, landing in PR 1 of the MD3 migration timeline) in `src/styles/tokens.css` and do not add new uses of the old `--color-*`, `--text-*`, `--radius-*` or `--shadow-*` tokens once `--md-sys-*` is merged. Every screen must work in both light and dark mode; check it on `/design` and on your own page.
6. Always use `UnavailableValue`, `EstimatedBadge` and `SourceInfo` for missing data, estimates and external information.
7. Every new component needs a test next to it (`<Name>.test.tsx`).

## Git workflow (all contributors and coding agents)

- Never commit or push directly to `main` or `dev`.
- Never open a pull request into `main`.
- Always start work by running `git fetch origin` and creating a new branch from `origin/dev`, named `feature/<short-description>` (or `fix/<short-description>` for bug fixes).
- When finished and all tests pass, open a pull request from your branch into `dev`. Before merging, every matrix job (Ubuntu and Windows) of "Backend tests" and "Frontend checks" must be green. If the pull request changes models, queries or migrations, the Oracle acceptance test in the [Backend database policy](#backend-database-policy) must also have passed, because CI does not run it.
- Only the integration lead merges `dev` into `main`, and only for demo-ready milestones.

## `main` branch protection

`main` holds only demo-ready code. GitHub does not enforce branch protection on this repository yet (private repositories on the free plan cannot use it), so these rules are enforced by the team, not by GitHub. Treat `main` as protected and follow these rules even though GitHub would technically allow otherwise:

- Never force-push to `main`, delete it, or rewrite its history (no rebase, reset, or amend of commits already on `main`).
- `main` changes only through a pull request from `dev`, opened and merged by the integration lead.
- That pull request needs at least one approving review from another team member and green "Backend tests" and "Frontend checks" CI runs before it is merged. Both workflows run as a matrix on Ubuntu and Windows; every matrix job of both workflows must be green.
- Never bypass, disable, or change the branch protection settings without team approval, and never ask a coding agent to do so.
- If something on `main` is broken, fix it on a `fix/<short-description>` branch from `origin/dev`, merge it into `dev`, and let the integration lead bring it to `main`.
