# Destination API contract

> Current implementation reference. The [agreed target contract](v1/destination.md) supersedes the earlier design discussion. Target HTTP operations still require implementation where marked.

`/api/destination` scores a trip's destination and suggests better ones. Every
endpoint below uses `Depends(get_current_user)` from `app.core.auth`. Endpoints
that take a `trip_id` look up the trip with
`app.trips.service.get_trip_for_user()`; a missing trip or another user's trip
returns 404 `{"detail": "Trip not found"}`. Without login they return 401.
`GET /api/destination/ping` stays public.

| Endpoint | Request | Response |
| --- | --- | --- |
| `GET /api/destination/factors` | none | 200, `FactorCatalog` (`algorithm_version` and supported `factors`) |
| `POST /api/destination/translate` | `DestinationTranslationRequest` | 200, `DestinationTranslationResponse`; 503 language provider unavailable |
| `POST /api/destination/suggest-weights` | `SuggestWeightsRequest` | 200, `SuggestWeightsResponse`; 503 language provider unavailable or invalid suggestions |
| `POST /api/destination/consult` | `DestinationConsultRequest` | 200, `DestinationConsultResponse`; 401 unauthenticated; 422 invalid messages or unsupported destination in confirmed planning mode; 503 language provider unavailable |
| `POST /api/destination/consult/recalculate` | `DestinationScoreRecalculationRequest` | 200, recalculated goals and overall score; 401 unauthenticated; 422 invalid or non-low-scoring goal removal |
| `POST /api/destination/consult/alternatives` | `DestinationAlternativePlanRequest` | 200, only complete plans with a higher recalculated score; 401 unauthenticated; 422 inconsistent trip analysis; 503 language provider unavailable or invalid model output |
| `POST /api/destination/analyze` | `AnalyzeRequest` | 200, `AnalyzeResponse`; 404 if trip not found; 422 for invalid weights or unsupported destination |
| `POST /api/destination/alternatives` | `AlternativesRequest` | 200, `AlternativesResponse`; 404 if trip not found; 422 for unsupported destination |
| `POST /api/destination/consult/compare` | `DestinationAlternativePlanRequest` | 200 `DestinationComparison`, 401 unauthenticated, 422 invalid trip, 503 provider failure |
| `GET /api/destination/{trip_id}/summary` | none | 200, `DestinationSummary`; 404 if trip not found |

The destination analysis module applies the shared TAOAS destination list
through `app.trips.service.is_supported_destination()`: every Malaysian state,
federal territory, city, island and highland that the itinerary attraction
catalog covers (95 names, e.g. Melaka, Ipoh, Cameron Highlands, Miri). Shared
trip creation and updates do not apply this list. Planning analysis and the
saved-trip scoring/alternatives endpoints return 422 when a place is outside it.

All schemas are in `app/destination/schemas.py`. Field-level descriptions and
examples are also in [openapi.json](openapi.json) and at `/docs`.

## Request fields

`DestinationConsultRequest`: `messages`, 1 to 30 `{role, content}` messages; role is `user` or `assistant`, each content is non-empty and at most 4000 characters, and the last message must be from the user. `selected_factors` optionally selects `weather` and/or `safety_news` as standalone items; both are selected by default. The endpoint is stateless and does not create or save a trip or conversation.

`DestinationScoreRecalculationRequest`: a completed `goal_analyses` list, the existing trip-wide `factor_analyses`, and `excluded_goals`. Each excluded goal must match a scored goal whose backend-recomputed score is 60 or lower. The operation recalculates goal and overall scores; it does not call the language model or modify stored data.

`DestinationAlternativePlanRequest`: the unpersisted `trip_info`, completed goal and trip-wide factor analyses, and `allow_destination_changes`. The first stage sets this to `false`; proposals may change dates but must retain the destination. If no higher-scoring date plan is found, the user may request a second stage with it set to `true`, allowing destination changes. All goals, goal order, per-goal natural/cultural weights, selected standalone factors, and trip duration are preserved. Proposed goal/factor scores are preliminary model estimates; the server recomputes each goal score and the overall equal mean, and filters out every plan that does not strictly improve on the recalculated original score. No trip or conversation is stored.

**Goal feasibility across the catalogue.** A confirmed activity that conflicts with the destination or dates is scored, even if it is not a local specialty. A very poor fit uses the 1–15 band. When the provider explicitly describes a local conflict but leaves it unscored, the backend uses 10 for both components, with natural/cultural weights of 90/10 for beach and island hopping goals or 50/50 otherwise. Ambiguity or missing evidence alone never establishes a mismatch. Weather and advisory updates only supply standalone factors. A completed low score offers an opt-in comparison with the original goals and dates.

`DestinationConsultResponse`: `reply`, `trip_info`, `goal_status`, `goals`, `analysis_status`, `goal_analyses`, `factor_analyses` and `overall_score`. Before confirmation, only goals are returned. Each scorable goal has natural and cultural component scores from 0 to 100 and its own `factor_weights` pair (`natural`, `cultural`) summing to 1. The model selects each pair according to which dimension directly affects that goal's feasibility; the backend calculates the goal score as the weighted sum. Weather and current-affairs analyses are each performed once for the whole trip and returned only as standalone `factor_analyses`; they are not repeated in individual goal explanations. `overall_score` is the equal arithmetic mean of all scorable goal scores and available selected-factor scores; unavailable factor values and unanalyzable goals are excluded. `analysis_status` is `needs_goal_disposition` while the user must choose to discard or retain any unanalyzable goal; retained goals are marked `unanalyzable_kept`, displayed without a score and excluded from the mean. The `trip_info` draft contains only explicitly stated trip information; missing fields are null or empty. When Open-Meteo (for both Weather and Places) and GDELT DOC API or U.S. Department of State Travel Advisories (for News) are enabled on Data Sources, `/consult` fetches live forecast data (falling back to historical same-season climate normals marked `is_estimate: true` beyond the 14-day forecast horizon) and recent news or official advisories with real `source` and `retrieved_at`; when those providers remain on `mock` or lack full trip coverage, the corresponding standalone factor is reported as `unavailable`. The frontend must let the user confirm before handing it to Module 2. Model output is schema-validated and score aggregation is performed by the backend.

`DestinationTranslationRequest`: `texts` (1 to 50 strings, each at most 4000 characters) and `language` (`"en"` or `"zh"`). Translates displayed user-authored text without altering analysis inputs; returns `DestinationTranslationResponse` (`translations`: list of strings in the same order).

`SuggestWeightsRequest`: `request_text` (string, not empty).

`AnalyzeRequest`: `trip_id` (integer) and `factors`, a non-empty list of
`{name, weight}`. Each `weight` is between 0 and 1, and all weights must sum to
1 with a tolerance of 0.01. Otherwise the API returns 422.

**Optional destination comparison (5.2.5)** runs only on explicit request after a completed analysis, independent of low scores. Send the original trip, goal analyses, factor analyses and language. Date changes and focus filters do not apply. The service compares the other places in the eight-place M1 candidate list using the original dates, scored goals, natural/cultural weights and available standalone factors. Unscored goals and unavailable factors stay out of both averages. Candidates missing comparable evidence count as skipped. Only strictly higher estimates are returned, highest first, with component explanations and provenance. No trip is written. Zero comparable candidates with skipped entries indicates insufficient data. A perfect score cannot be improved.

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

`DestinationAlternativePlanResponse`: `original_score` on the 0–100 scale,
`plans` grouped by each low-scoring `focus_goal`, `unresolved_low_score_goals`,
`destination_search_available`, and `message`.
Each plan includes its destination and dates, the model-described changes,
improvements and tradeoffs, a backend-calculated original/proposed/delta score
for every goal, trip-wide factor results, and the backend-calculated overall
score and change. Plans are sorted highest first and contain only strict
improvements. If a date-only search finds no improvement, the frontend can ask
before starting destination search. If destination search also finds no better
plan, the frontend offers goal revision or removal.

These are the existing runtime fields. The older response has no
`total_score_status` or `original_score_status`, and factor items use `status`.
The separate v1 DTOs add the explicit sibling statuses required for target
responses; do not mistake the older field set for full target compliance.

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
- **Model-assisted only:** `suggest_weights` asks DeepSeek for four factor importance weights and normalizes them. These are user-editable suggestions, not destination scores or evidence-based suitability values. The form supplies destination, dates, duration and preferences; users can accept the suggestion or retain their current choices, then include or exclude factors with checkboxes. At least one factor must remain selected and selected weights are normalized to 100%.
- **From the attraction catalog:** in `POST /analyze`, `natural_attractions`
  counts the destination's catalog places of type natural, protected_area or
  wildlife, and `cultural_sites` those of type cultural, historical or market
  (from `app.itinerary.service.list_destination_attractions()`). The score is
  the count divided by 10, capped at 1.0; the explanation names the count and
  examples, and `source`/`retrieved_at` are the catalog's. A destination
  without catalog places gives `"unavailable"`, never 0.
- **Saved-trip external factors, weather, news and alternatives:** in `POST /analyze` and `GET /{trip_id}/summary`, non-catalog factor scores without a calibrated rule return `null` with `"unavailable"` (never fake example numbers). `weather_summary` and `news` query `app.integrations` only when live providers (`open-meteo` for weather/geocoding, `gdelt` or `us-travel-advisories` for news) are configured on Data Sources; otherwise `weather_summary` is `null` (`"unavailable"`) and `news` is `[]`. `POST /alternatives` compares Malaysian catalog destinations using identical cultural/natural weights derived from the trip and returns only strictly higher-scoring candidates.
- Nothing is stored. The module does not create tables yet.
- `POST /consult` sends the current conversation to the configured DeepSeek API. It does not persist messages or create a trip. When live weather/geocoding (Open-Meteo) or news/advisory providers (`gdelt`, `us-travel-advisories`) are active on Data Sources, `/consult` supplies their real evidence and provenance to the trip-wide factor evaluation; otherwise those factors remain `"unavailable"` rather than guessed.

## Target implementation

The earlier open questions are resolved in [v1 decisions](v1/decisions.md).
Use the [module target contract](v1/destination.md) for new implementation and
acceptance; the runtime behavior described above remains unchanged until the
coordinated endpoint transition.
