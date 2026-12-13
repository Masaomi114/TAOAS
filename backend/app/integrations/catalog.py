"""Which services exist and which providers each one can use.

This list drives the Data Sources page and the checks in PATCH
/api/datasources/{service}. To add a provider:

1. Write its class in the service's file (e.g. weather.py).
2. Add it to the list below with implemented=True.
3. Teach registry.py to build it.

Providers with implemented=False are shown as "Coming soon" and cannot be
selected yet.
"""

from dataclasses import dataclass
from typing import Literal

ServiceName = Literal["weather", "geocoding", "news", "routes"]

# The order here is the order on the Data Sources page.
SERVICE_NAMES: list[ServiceName] = ["weather", "geocoding", "news", "routes"]

# Every service starts with mock data until someone chooses a real provider.
DEFAULT_PROVIDER = "mock"


@dataclass(frozen=True)
class ProviderInfo:
    """One provider a service can use."""

    id: str
    display_name: str
    requires_api_key: bool
    implemented: bool


@dataclass(frozen=True)
class ServiceInfo:
    """One kind of outside data, e.g. weather."""

    name: ServiceName
    display_name: str
    description: str
    providers: list[ProviderInfo]
    # Environment variables that may set the provider and the API key.
    provider_env_var: str
    api_key_env_var: str | None

    def find_provider(self, provider_id: str) -> ProviderInfo | None:
        """Return the provider with this id, or None if there is none."""
        for provider in self.providers:
            if provider.id == provider_id:
                return provider
        return None

    def uses_api_keys(self) -> bool:
        """True when at least one provider of this service needs an API key."""
        return any(provider.requires_api_key for provider in self.providers)


MOCK = ProviderInfo("mock", "Mock data", requires_api_key=False, implemented=True)

SERVICES: dict[str, ServiceInfo] = {
    "weather": ServiceInfo(
        name="weather",
        display_name="Weather",
        description="Daily forecasts for destination scoring and the itinerary.",
        providers=[
            MOCK,
            ProviderInfo("open-meteo", "Open-Meteo", requires_api_key=False, implemented=True),
            ProviderInfo("openweather", "OpenWeather", requires_api_key=True, implemented=False),
        ],
        provider_env_var="WEATHER_PROVIDER",
        api_key_env_var=None,
    ),
    "geocoding": ServiceInfo(
        name="geocoding",
        display_name="Places",
        description="Turns destination names into map coordinates.",
        providers=[
            MOCK,
            ProviderInfo("open-meteo", "Open-Meteo", requires_api_key=False, implemented=True),
        ],
        provider_env_var="GEOCODING_PROVIDER",
        api_key_env_var=None,
    ),
    "news": ServiceInfo(
        name="news",
        display_name="News",
        description="Recent news about a destination, used for safety checks.",
        providers=[
            MOCK,
            ProviderInfo("gdelt", "GDELT DOC API", requires_api_key=False, implemented=True),
            ProviderInfo(
                "us-travel-advisories",
                "U.S. Department of State Advisories (U.S. travelers)",
                requires_api_key=False,
                implemented=True,
            ),
            ProviderInfo("newsapi", "NewsAPI", requires_api_key=True, implemented=False),
        ],
        provider_env_var="NEWS_PROVIDER",
        api_key_env_var="NEWS_API_KEY",
    ),
    "routes": ServiceInfo(
        name="routes",
        display_name="Routes",
        description="Travel distance and time between two places in the itinerary.",
        providers=[
            MOCK,
            ProviderInfo(
                "openrouteservice", "openrouteservice", requires_api_key=True, implemented=False
            ),
        ],
        provider_env_var="ROUTES_PROVIDER",
        api_key_env_var="ROUTES_API_KEY",
    ),
}


def get_service_info(service: str) -> ServiceInfo | None:
    """Return the service with this name, or None if it does not exist."""
    return SERVICES.get(service)
