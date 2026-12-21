# Itinerary API contract

> Current implementation reference for Module 3. The field-level rules are in
> the [v1 target contract](v1/itinerary.md); this page lists what the running
> backend implements now.

`/api/itinerary` plans a trip day by day, saves every result as an immutable
version, and checks each version for conflicts. Every endpoint except ping
uses `Depends(get_current_user)` and looks up the trip with
`app.trips.service.get_trip_for_user()`. A missing trip or another user's trip
returns 404 `{"detail": "Trip not found"}`; without login the answer is 401.

| Endpoint | Request | Response | Status |
| --- | --- | --- | --- |
| `GET /api/itinerary/ping` | none | 200 `PingResponse`, public | implemented |
| `GET /api/itinerary/attractions?trip_id=&limit=&cursor=` | query | 200 `AttractionPage`; 422 bad cursor | implemented |
| `POST /api/itinerary/generate` | `GenerateSnapshotRequest` | 200 `ItinerarySnapshot`; 409 version or locked-item conflict (including cross-destination locks); 422 unknown attraction, unsupported destination or invalid options | implemented |
| `POST /api/itinerary/{trip_id}/replan` | `ReplanSnapshotRequest` | 200 `ItinerarySnapshot`; 404 trip/itinerary; 409 version, trip timestamp or mismatched `release_item_ids`; 422 unknown attraction, unsupported destination or invalid options | implemented |
| `GET /api/itinerary/{trip_id}` | none | 200 `ItinerarySnapshot`; 404 `Itinerary not found` before the first generation | implemented |
| `PATCH /api/itinerary/{trip_id}/items/{item_id}` | `ItemSnapshotUpdate` | 200 `ItinerarySnapshot`; 404 itinerary/item; 409 version or `Trip changed; ...`; 422 day/time | implemented |
| `POST /api/itinerary/{trip_id}/items` | `ItemSnapshotCreate` | 200 `ItinerarySnapshot`; 404 itinerary; 409 version, `Trip changed; ...` or `Attraction is already in the itinerary`; 422 attraction/day/time | implemented |
| `DELETE /api/itinerary/{trip_id}/items/{item_id}?expected_version=` | query | 200 `ItinerarySnapshot`; 404 itinerary/item; 409 version or `Trip changed; ...`; 422 without `expected_version` | implemented |
| `GET /api/itinerary/{trip_id}/versions` | `limit` (1–100, default 20), `cursor` | 200 `ItineraryVersionPage`, newest first; 422 bad cursor | implemented |
| `GET /api/itinerary/{trip_id}/versions/{version}` | none | 200 `ItinerarySnapshot` exactly as saved; 404 `Itinerary version not found` | implemented |

All schemas are in `app/itinerary/schemas.py`; the exported contract is in
[openapi.json](openapi.json) and at `/docs`.

## What the implementation does

- **Attraction catalog.** Penang uses the hand-checked entries in
  `app/itinerary/catalog_data.py`. Every other state and federal territory
  combines hand-checked regional supplements (`CURATED_ATTRACTIONS_BY_REGION` in
  `catalog_data.py`, covering iconic landmarks, islands, highlands and smaller
  states where OpenStreetMap lacks Wikidata tags) with
  `app/itinerary/catalog_malaysia.py`, generated (never edited by hand) by
  `python -m scripts.build_malaysia_catalog` from OpenStreetMap (ODbL) and
  Wikidata (CC0): only places with a Wikidata link and at least two Wikipedia
  articles (four for peaks unless `REVIEW_KEPT`), up to 25 best known per
  region. Its `source` says "pending verification"; the review list is
  `docs/m3-catalog-review.md`. Every attraction has real coordinates, `source`,
  `retrieved_at` and a `visit_duration_estimate` marked `is_estimate: true`.
  Unknown opening hours are `null` with `opening_hours_status: "unavailable"`.
- **Destination names.** `DESTINATION_AREAS` in `catalog_data.py` maps states,
  federal territories (English and Malay names) and cities, islands and
  highlands to a region. A city only offers attractions within its radius
  (whole state when fewer than 5 are that close). Unknown names are not
  guessed: no catalog, and generate returns 422.
- **Catalog builder.** The builder saves each region's download as soon as it
  arrives in `--raw-dir` (default `backend/catalog-raw/`, git-ignored), so a
  run that stopped because Overpass was busy continues where it stopped; it
  rotates between public Overpass mirrors. `--offline` rebuilds from the saved
  files. When Overpass is down, `--from-pbf <file>` reads a Geofabrik extract
  of the same OSM data instead (needs the developer-only package `osmium`;
  the backend never imports it). The current catalog was built that way from
  the 2026-12-06 extract. Places in fewer than 2 Wikipedias, OSM objects whose
  Wikidata link points to a general idea or a person, and more than 8 places of
  worship or 5 peaks per region are left out; the review list names the wrong
  links.
- **Catalog review from OpenStreetMap.** `python -m scripts.import_osm_attractions
  --output review.json` (run in `backend/`) asks the Overpass API for named
  tourist places in Penang, matches them to the catalog by name and distance
  and writes a JSON review report: matched entries with OSM hours and
  coordinates, catalog entries OSM did not find, and new candidates. It only
  takes one same-every-day opening window from OSM and never guesses hours.
  It never edits `catalog_data.py`: a teammate copies checked facts by hand.
  OSM data is © OpenStreetMap contributors (ODbL 1.0); when OSM facts are
  used, `CATALOG_SOURCE` must credit them. `--input saved.json` re-runs the
  matching offline; `--overpass-url` (or `OVERPASS_URL`) picks another
  Overpass instance when the public one is busy.
- **Timezone.** Resolved from M3's destination directory:
  `Asia/Kuala_Lumpur` for Peninsular Malaysia, `Asia/Kuching` for Sabah,
  Sarawak and Labuan. Unknown destinations are rejected with 422 on generate.
- **Overflow.** By default (`overflow: "keep"`) every chosen attraction is
  scheduled and over-full days are reported as conflicts. With
  `overflow: "unschedule"` the generator keeps at most 4 visits a day inside
  the day window and known opening hours, high priority first, and returns the
  chosen attractions that did not fit in `unscheduled` (saved with the
  version; edits keep it). Locked visits are always kept.
- **Generation options.** `GenerateSnapshotRequest` adds three optional
  fields: `day_start_time` (default `09:00:00`), `day_end_time` (default
  `18:00:00`) and `travel_mode` (`driving` default, `walking`, `cycling`,
  `transit`). They are saved in `generation_input`.
- **Priority.** `user_priority` 1/2/3 always wins. Otherwise
  `app/itinerary/preferences.py` derives nature/culture weights from the
  trip's interests and request text (temporary, until Module 1 publishes its
  factor weights) and gives local cultural places priority when they match.
  Without any preference words every attraction is `"medium"`.
- **Scheduling** (`app/itinerary/scheduler.py`, algorithm
  `priority-greedy-v1`): locked items stay; the rest are placed high priority
  first into the cheapest gap that fits the window and known opening hours;
  attractions that fit nowhere are kept and reported as conflicts.
- **Travel times** come from `app.integrations` (`get_route_provider`): the
  mock provider by default, or openrouteservice when chosen on the Data
  Sources page. A failing provider or unsupported mode (openrouteservice has
  no `transit`) gives `travel_time_status: "unavailable"`, never 0 minutes.
- **Manual add and remove.** `POST /{trip_id}/items` adds one catalog
  attraction as a locked visit (exact `day` + `start_time`, or the best free
  slot on a given day or any day); a full day is saved with a conflict, not
  refused. `DELETE /{trip_id}/items/{item_id}` removes a visit, locked ones
  too; its ID is never reused. Both keep the `unscheduled` list (an added
  attraction leaves it) and need `expected_version`.
- **change_kind** on every version and version summary says how it was made:
  `generated`, `item_updated`, `item_added` or `item_removed`.
- **Reminders** (`app/itinerary/reminders.py`): M3's guidance for the kind of
  place plus facts from the attraction's OpenStreetMap tags (fee, wheelchair,
  place of worship, beach, peak, waterfall, heritage ...). `reminder_notes`
  repeats `reminders` with the source of each one. Nothing is written about a
  place that its data does not say.
- **Versions.** Generation and effective edits create version N+1 in one
  transaction, guarded by `expected_version` (compare-and-swap on
  `itin_itinerary.current_version`). `item_id` is a stable, never-reused
  logical ID. Regeneration keeps locked items and reuses the IDs of activities
  that are chosen again.
- **Trip changes.** `is_stale` is true when the trip's `updated_at` differs
  from the saved `input_snapshot`. PATCH, POST items and DELETE items then
  return 409 and the user must regenerate.
- **Conflicts** are calculated from the saved version on every read:
  `overlap` (every overlapping pair), `insufficient_travel_time` (known travel
  only), `too_many_activities` (more than 4 per day),
  `outside_opening_hours` (known hours only) and `outside_day_window` (a visit
  that starts before `day_start_time` or ends after `day_end_time` of the
  version's `generation_input`, e.g. an attraction kept with overflow "keep"
  that did not fit, or one moved into the evening).

## Tables (migration `0007_itinerary_create_snapshot.py`)

`itin_itinerary` (current-version pointer, one per trip), `itin_activity`
(logical item IDs), `itin_version` (immutable versions with input snapshots)
and `itin_version_item` (activities of a version). All are deleted with their
trip (`ON DELETE CASCADE`).

## Public functions in `app.itinerary.service`

- `get_itinerary(session, trip) -> ItinerarySnapshot`: the current saved
  version. `trip` must already be authorized through the trips module.
  Raises `ItineraryNotFoundError` when nothing was generated yet.
- `find_conflicts(days) -> list[Conflict]` and
  `refresh_travel_times(day, get_travel=None)`: helpers kept for existing
  callers; new modules should only depend on `get_itinerary`.
- `get_itinerary_version(session, trip, version) -> ItinerarySnapshot | None`:
  one saved version exactly as it was saved, or `None` when it does not exist.
- `resolve_item_reference(session, trip, item_id) -> ItemReference`: for
  journal links. `item_id=None` gives `unlinked`; an item in the current
  version gives `current` with its day; an item only in older versions gives
  `historical` with the newest version that has it; anything else (including
  another trip's item) gives `missing`.
- `list_destination_attractions(destination) -> list[AttractionSnapshot]`: the
  attraction catalog M3 offers for a destination name (the hand-checked catalog
  plus the nationwide OpenStreetMap/Wikidata catalog), each with `type`,
  `source` and `retrieved_at`. `[]` for a destination M3 does not know. Used by
  destination analysis to score its natural and cultural factors.
- Version list cursors freeze the newest version of the first page, so
  versions saved while paging do not shift later pages.

## Temporary adapters to replace later

- `app/itinerary/preferences.py` reads interests from the trip; replace
  `load_preference_profile()` with Module 1's saved factor weights once its
  public service exists.
