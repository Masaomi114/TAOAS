# Integrations interface (Python)

HTTP timeouts default to 10 seconds. DeepSeek chat completions use 60 seconds
per HTTP operation on each attempt, with the same single retry as other providers.

> Current implementation reference. The [agreed target contract](v1/shared.md) defines the implementation target alongside this runtime reference. Target HTTP operations still require implementation where marked.

`app/integrations/` is the **only** way TAOAS reaches outside services (AGENTS.md
rule 11). It is not an HTTP API: modules call these Python functions from their
`service.py`. Which provider answers (mock data, Open-Meteo, ...) is chosen by
the integration lead on the Data Sources page ([datasources.md](datasources.md));
your code does not change when the provider changes.

## Getting a provider

```python
from app.integrations.registry import (
    get_geocoding_provider,
    get_language_provider,
    get_news_provider,
    get_route_provider,
    get_weather_provider,
)
```

Each data-source function takes the request's `session` and returns a provider
(`get_language_provider()` reads the backend environment configuration directly). Call it on
every request (do not store the provider in a global): it reads the current
setting each time, so changes apply immediately.

| Function | Method | Returns |
| --- | --- | --- |
| `get_weather_provider(session)` | `.get_forecast(lat, lng, start_date, end_date)` / `.get_climate_normals(lat, lng, start_date, end_date)` | `list[DailyWeather]` / `list[DailyClimateNormal]` |
| `get_geocoding_provider(session)` | `.geocode(place_name)` | `GeocodingResult` or `None` (not found) |
| `get_news_provider(session)` | `.search(location, from_date, to_date)` | `list[NewsArticle]` (may be empty) |
| `get_route_provider(session)` | `.get_route(origin_lat, origin_lng, dest_lat, dest_lng, mode)` | `RouteResult` |
| `get_language_provider()` | `.complete(messages, response_format, temperature, max_tokens)` | assistant text |

## Return shapes

All results are Pydantic models; use their attributes, or `.model_dump()` for a dict.

- `DailyWeather` (`app.integrations.weather`): `date`, `condition` (e.g.
  `"Partly cloudy"`), `temp_min_c`, `temp_max_c`, `precipitation_mm`, `warnings`
  (list of strings: `"Heavy rain expected"` from 50 mm/day or heavy-rain codes,
  `"Thunderstorms expected"`), `weather_status` (`"available"` | `"unavailable"`),
  `source`, `retrieved_at`.
- `DailyClimateNormal` (`app.integrations.weather`): `date`, `temp_min_c`,
  `temp_max_c`, `precipitation_mm`, `years_sampled`, `source`, `retrieved_at`.
  Returned by `OpenMeteoProvider.get_climate_normals()` as a historical
  same-season estimate when a future trip date is beyond the 14-day forecast
  window (`MockWeatherProvider` returns `[]`).
- `GeocodingResult` (`app.integrations.geocoding`): `name`, `country`, `lat`,
  `lng`, `source`, `retrieved_at`.
- `NewsArticle` (`app.integrations.news`): `title`, `url`, `source`, optional
  `published_at`, and optional official advisory details (`advisory_level`,
  `advisory_label`, `regional_warning`). Providers: `mock` (source `"Mock data"`),
  `gdelt` (GDELT DOC API, keyless, recent international news coverage) and
  `us-travel-advisories` (U.S. Department of State Travel Advisories public
  ArcGIS layer, keyless). Time-filtered news respects the
  requested date range; a current official travel advisory is returned as the
  latest available guidance regardless of the planned trip dates. Advisory
  sources must state whose government's advice it represents.
- `RouteResult` (`app.integrations.routes`): `distance_km`, `duration_min`,
  `route_status` (`"available"` | `"unavailable"`), `source`, `retrieved_at`.
  `mode` is `"driving"`, `"walking"`, `"cycling"` or `"transit"`.
  Providers: `mock` (straight line, source `"Mock data"`) and `openrouteservice`
  (needs an API key; answers cached for 30 minutes; source `"openrouteservice"`).
  openrouteservice has no public transport, so `"transit"` is `"unavailable"`.

## How unavailable data is reported

- **One day or one route missing** (beyond the forecast horizon of 14 days,
  missing values, unknown travel mode): the item is still returned, with `null`
  values and `weather_status` / `route_status` `"unavailable"`. Never guess a value.
- **Place not found**: `geocode()` returns `None`.
- **The outside service failed as a whole** (timeout, network error, 5xx after one
  retry 0.5 seconds later, bad answer): `ExternalServiceError` from `app.integrations.base` is raised.
  Its `service` and `message` are readable and never contain keys. Catch it and
  mark your values `"unavailable"` (AGENTS.md rule 5). No other exception type
  (such as httpx errors) ever reaches your code.

Results are cached for 30 minutes per provider and request; the cache for a
service is cleared whenever its setting changes.

## Example: destination module (weather summary)

```python
from app.integrations.base import ExternalServiceError
from app.integrations.registry import get_geocoding_provider, get_weather_provider
from app.destination.schemas import WeatherSummary


def load_weather(session, trip):
    """Return (WeatherSummary or None, status) for the trip's first day."""
    try:
        place = get_geocoding_provider(session).geocode(trip.destination)
        if place is None:
            return None, "unavailable"
        day = get_weather_provider(session).get_forecast(
            place.lat, place.lng, trip.start_date, trip.start_date
        )[0]
    except ExternalServiceError:
        return None, "unavailable"
    if day.weather_status == "unavailable":
        return None, "unavailable"
    summary = WeatherSummary(
        condition=day.condition,
        temperature_c=day.temp_max_c,
        warnings=day.warnings,
        source=day.source,
        retrieved_at=day.retrieved_at,
    )
    return summary, "available"
```

## Example: itinerary module (travel time between two stops)

```python
from app.integrations.base import ExternalServiceError
from app.integrations.registry import get_route_provider


def travel_minutes(session, from_stop, to_stop):
    """Driving minutes between two stops, or None when unavailable."""
    try:
        route = get_route_provider(session).get_route(
            from_stop.lat, from_stop.lng, to_stop.lat, to_stop.lng, "driving"
        )
    except ExternalServiceError:
        return None
    return route.duration_min  # None when route.route_status == "unavailable"
```

## Testing your module

Tests never reach the internet: `tests/conftest.py` replaces the HTTP client so
any real request fails the test, and every test starts with all services on
`"mock"`. The mock providers return fixed, realistic data (`source` =
`"Mock data"`), including one unavailable weather day in every five.

## DeepSeek language model

The language provider uses DeepSeek's OpenAI-compatible Chat Completions API. Configure `DEEPSEEK_API_KEY` in the backend environment, with optional `DEEPSEEK_MODEL` (default `deepseek-flash`), `DEEPSEEK_BASE_URL` (default `https://api.deepseek.com`), and `DEEPSEEK_REASONING_EFFORT` (`none`, `low`, `high` or `max`; default `none`). The key is server-side only and must never be sent to the browser, logged, or committed.

The DeepSeek API is stateless: callers must send the conversation history needed for each reply. The provider returns model text; modules must validate structured content before using it as application data.
