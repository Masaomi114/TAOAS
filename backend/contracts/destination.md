# Destination API contract

> Current implementation reference. The [agreed target contract](v1/destination.md) supersedes the open questions below. Target HTTP operations still require implementation where marked.

`/api/destination` scores a trip's destination and suggests better ones. Every
endpoint below uses `Depends(get_current_user)` from `app.core.auth`. Endpoints
that take a `trip_id` look up the trip with
`app.trips.service.get_trip_for_user()`; a missing trip or another user's trip
returns 404 `{"detail": "Trip not found"}`. Without login they return 401.
`GET /api/destination/ping` stays public.

| Endpoint | Request | Response |
| --- | --- | --- |
| `POST /api/destination/suggest-weights` | `SuggestWeightsRequest` | 200, `SuggestWeightsResponse` |
| `POST /api/destination/analyze` | `AnalyzeRequest` | 200, `AnalyzeResponse`; 404 if trip not found; 422 for invalid weights |
| `POST /api/destination/alternatives` | `AlternativesRequest` | 200, `AlternativesResponse`; 404 if trip not found |
| `GET /api/destination/{trip_id}/summary` | none | 200, `DestinationSummary`; 404 if trip not found |

All schemas are in `app/destination/schemas.py`. Field-level descriptions and
examples are also in [openapi.json](openapi.json) and at `/docs`.

## Request fields

`SuggestWeightsRequest`: `request_text` (string, not empty).

`AnalyzeRequest`: `trip_id` (integer) and `factors`, a non-empty list of
`{name, weight}`. Each `weight` is between 0 and 1, and all weights must sum to
1 with a tolerance of 0.01. Otherwise the API returns 422.

`AlternativesRequest`: `trip_id` (integer).

## Response fields

`SuggestWeightsResponse`: `factors`, a list of `{name, category, suggested_weight,
matched_keywords}`. `category` is one of `"natural"`, `"cultural"`, `"weather"`,
`"news"`, `"other"`. The `suggested_weight` values sum to 1. They are only
suggestions; the user can change them before calling `/analyze`.
`matched_keywords` lists words from the request text and may be empty.

`AnalyzeResponse`:

- `trip_id`, `destination` (from the trip), `analyzed_at` (ISO 8601 datetime).
- `total_score`: 0 to 1, or `null` when no factor has data. It is calculated
  only from factors with status `"available"`. Their weights are re-scaled to
  sum to 1, so missing data never counts as good or bad (AGENTS.md rule 5).
- `factors`: one entry per requested factor, in request order:
  `{name, weight, normalized_score, status, source, retrieved_at, explanation}`.
  `status` is `"available"` or `"unavailable"`. When it is unavailable,
  `normalized_score`, `source` and `retrieved_at` are `null`.
- `weather_summary` (`WeatherSummary` or `null`): `{condition, temperature_c,
  warnings, source, retrieved_at}`. `warnings` is a list of strings and may
  be empty.
- `weather_summary_status`: `"available"` or `"unavailable"`. When it is
  `"unavailable"`, `weather_summary` is `null`.
- `news`: a list of `{title, source, published_at, relevance (0 to 1), verified
  (boolean)}`. It may be empty.

`AlternativesResponse`: `original_score` (0 to 1, or `null` when the trip's
destination cannot be scored), `better_alternatives` and `message`.
`better_alternatives` is a list of `{destination, total_score, reasons}`. It
contains ONLY destinations whose `total_score` is higher than `original_score`,
sorted from highest to lowest. When none is higher, the list is empty and
`message` is `"No better alternative found"`.

`DestinationSummary`: `trip_id`, `destination` and `interests` (from the trip),
and `weather_summary` and `weather_summary_status` (as above).

Status fields follow AGENTS.md rule 5: a value that may be unavailable has a
sibling field `<field>_status` on the same object. Each item in `factors` is
one value, so it keeps its own `status` field.

## Public functions in `app.destination.service`

- `get_destination_summary(session: Session, trip: TripRead) -> DestinationSummary`:
  the same data as `GET /{trip_id}/summary`, for the itinerary module. The
  caller must look up `trip` with `get_trip_for_user()` first.
- `build_alternatives_response(original_score, candidates) -> AlternativesResponse`:
  filters and sorts candidates using the rule above. Keep it when you replace
  the stub, because a contract test uses it.

## Stub status

- **Real now:** login and trip checks (401/404), weight validation (422),
  `total_score` calculation, and filtering and sorting of alternatives.
- **Still fake:** keyword matching in `suggest_weights` (a small fixed keyword
  list), factor scores (a fixed table where `safety_news` is always
  `"unavailable"` and unknown factor names are also unavailable), weather
  (always "Partly cloudy", 31 °C), news (one made-up article), and alternatives
  (Ipoh, Langkawi and Melaka with a fixed original score of 0.68). Every fake
  value uses the source `"Example data (stub)"`.
- Nothing is stored. The stub does not create tables.

## Open questions for review

- Please confirm the status fields: `weather_summary_status` (next to
  `weather_summary`) and `factors[].status`.
- Should the list of factor names be fixed (an enum) or stay free text?
- Should `analyze` results be saved in a `dest_` table, so that
  `/alternatives` reuses the latest `total_score` instead of computing it again?
- How should we choose candidate destinations for `/alternatives`, and how
  many should we return at most?
- Which weather and news providers should we use, and how should a source be
  marked `verified`?
- Should duplicate factor names in `/analyze` be rejected with 422?
