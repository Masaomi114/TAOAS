# Data sources API contract

> Current implementation reference. The [agreed target contract](v1/shared.md) defines the implementation target alongside this runtime reference. Target HTTP operations still require implementation where marked.

`/api/datasources` lets the integration lead choose which provider each outside
service uses, save API keys and test connections. It is infrastructure owned by
the integration lead and used by the frontend's Data Sources page
(`/settings/data-sources`).

Every endpoint uses `Depends(require_admin)` from `app.core.auth`. Only signed-in
accounts listed in `ADMIN_EMAILS` are admins; everyone else gets **403**
`{"detail": "Only the integration lead can change data sources."}` (and 401 when
not signed in).

| Endpoint | Request | Response |
| --- | --- | --- |
| `GET /api/datasources` | none | 200, list of `DataSourceRead` (weather, geocoding, news, routes) |
| `PATCH /api/datasources/{service}` | `DataSourceUpdate` | 200, `DataSourceRead`; 404 unknown service; 422 refused change; 400 missing encryption key |
| `POST /api/datasources/{service}/test` | none | 200, `ConnectionTestResult`; 404 unknown service |

All schemas are in `app/datasources/schemas.py`; see also [openapi.json](openapi.json).

## Where a value comes from

For each service, the first match wins:

1. `"settings"`: saved on the Data Sources page (table `datasource_setting`).
2. `"environment"`: `WEATHER_PROVIDER`, `GEOCODING_PROVIDER`, `NEWS_PROVIDER`,
   `ROUTES_PROVIDER`, `NEWS_API_KEY`, `ROUTES_API_KEY` (environment or `backend/.env`).
3. `"default"`: provider `"mock"`, no key.

A change saved here applies to the next request at once (no restart) and clears
that service's cache. If the configured provider cannot be used (unknown name,
not implemented yet, or missing its key), `"mock"` is used, `value_source` is
`"default"`, and `warning` explains why.

## Fields

`DataSourceRead`: `service` (`"weather"`, `"geocoding"`, `"news"`, `"routes"`),
`display_name`, `description`, `providers` (list of `{id, display_name,
requires_api_key, implemented}`), `provider` (the one in use), `value_source`,
`uses_api_key` (some provider of this service needs a key), `api_key_set`,
`api_key_hint` (e.g. `"••••3f9a"`, or `null`), `api_key_source` (`"settings"`,
`"environment"` or `null`), `can_save_api_key` (false when
`SETTINGS_ENCRYPTION_KEY` is missing or invalid), `last_test` (`{ok, message,
tested_at}` or `null`), `warning` (string or `null`), `updated_at`.

`DataSourceUpdate` (all optional): `provider` (string), `api_key` (string,
write-only), `clear_api_key` (boolean, default false). Omitted fields are not
changed.

`ConnectionTestResult`: `service`, `provider`, `ok`, `message`, `latency_ms`
(integer or `null`), `tested_at`, `sample_summary` (string or `null`).

## Rules

- **API keys are write-only.** No response, error message or log ever contains a
  key; only `api_key_set` and `api_key_hint` (last four characters). 422 errors
  from this API never repeat the submitted values.
- Keys are encrypted with Fernet using `SETTINGS_ENCRYPTION_KEY`. Saving a key
  without it returns **400** with the command to generate one. Keyless providers
  can always be chosen.
- **422** (FastAPI's shape, `loc` names the field) for: an unknown provider, a
  provider marked not implemented ("coming soon"), a provider that requires a key
  when none is available, an empty key, both `api_key` and `clear_api_key`, a key
  for a service whose providers use none, and removing the key the current
  provider needs.
- A saved key that cannot be decrypted (`SETTINGS_ENCRYPTION_KEY` was replaced
  by a different key, or removed) is treated as not usable: `api_key_set` stays
  true, `api_key_hint` is `null`, `warning` says "The saved key cannot be read
  with the current encryption key. Please enter the key again.", and a provider
  that needs the key falls back to `"mock"`. No endpoint returns a 500 for this.
- Changing the provider or key resets `last_test`.
- `POST /test` sends one small request through the current provider, bypassing
  the cache: weather = tomorrow's forecast for George Town, Penang (5.4141,
  100.3288); geocoding = `"Penang"`; news = `"Penang, Malaysia"` over the next
  7 days (through `mock`, `gdelt` or `us-travel-advisories`); routes = driving
  from George Town to Penang International Airport (through `mock` or
  `openrouteservice`). A failing
  provider returns 200 with `ok: false` and a readable `message`, never a 500.
  The result is stored and shown as `last_test`.

## Public functions in `app.datasources.service`

- `resolve_setting(session: Session, service: str) -> ResolvedSetting`: the
  provider, value source and API key a service uses right now. Used by
  `app.integrations.registry`; **feature modules should call the registry
  instead** (see [integrations.md](integrations.md)). Raises
  `UnknownServiceError` for an unknown name.

The module owns the `datasource_setting` table (one row per service).
