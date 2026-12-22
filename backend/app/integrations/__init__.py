"""The integration layer: the ONLY way TAOAS reaches outside services.

Modules never call an external API directly. They ask the registry for the
provider the integration lead chose on the Data Sources page:

    from app.integrations.registry import get_weather_provider

    provider = get_weather_provider(session)
    days = provider.get_forecast(lat, lng, start_date, end_date)

Files in this package:

- base.py: the one helper for outgoing HTTP requests and ExternalServiceError.
- cache.py: a small in-memory cache so we do not ask the same question twice.
- catalog.py: the list of services and providers shown on the Data Sources page.
- weather.py, geocoding.py, news.py, routes.py: one interface per service,
  with a real provider (where available) and a mock provider.
- budget_quotes.py: flight/train fare and accommodation quote interfaces;
  no providers have been selected yet.
- deepseek.py: the backend-only DeepSeek language-model provider.
- registry.py: get_weather_provider(session),
  get_transportation_quote_provider(session), and friends.

See contracts/integrations.md for the return shapes and examples.
"""
