"""Public request/response contracts for /api/datasources.

API keys are write-only: a request may send one, but no response ever
contains it. Responses only say whether a key is set and show its last four
characters (api_key_hint).
"""

from datetime import datetime
from typing import Literal

from pydantic import Field, SecretStr
from sqlmodel import SQLModel

ServiceName = Literal["weather", "geocoding", "news", "routes"]
# Where the current value comes from: the Data Sources page, .env, or the default.
ValueSource = Literal["settings", "environment", "default"]


class ProviderOption(SQLModel):
    """One provider a service can use."""

    id: str
    display_name: str
    requires_api_key: bool
    # False: shown as "Coming soon" and cannot be selected yet.
    implemented: bool


class LastTestResult(SQLModel):
    """The latest "Test connection" result for a service."""

    ok: bool
    message: str
    tested_at: datetime


class DataSourceRead(SQLModel):
    """One service as shown on the Data Sources page."""

    service: ServiceName
    display_name: str
    description: str
    providers: list[ProviderOption]
    # The provider requests use right now.
    provider: str
    value_source: ValueSource
    # True when at least one provider of this service needs an API key.
    uses_api_key: bool
    api_key_set: bool
    # The key's last four characters, e.g. "••••3f9a". Never the full key.
    api_key_hint: str | None = Field(default=None, examples=["••••3f9a"])
    api_key_source: Literal["settings", "environment"] | None = None
    # False when SETTINGS_ENCRYPTION_KEY is missing, so keys cannot be saved.
    can_save_api_key: bool
    last_test: LastTestResult | None = None
    # A problem with the setting, e.g. an unknown provider in .env.
    warning: str | None = None
    updated_at: datetime | None = None


class DataSourceUpdate(SQLModel):
    """Body of PATCH /api/datasources/{service}. Every field is optional."""

    provider: str | None = Field(default=None, examples=["open-meteo"])
    # Write-only. Sent once, stored encrypted, never returned.
    api_key: SecretStr | None = Field(
        default=None,
        description="Write-only. Stored encrypted and never returned by any endpoint.",
    )
    clear_api_key: bool = False


class ConnectionTestResult(SQLModel):
    """Result of POST /api/datasources/{service}/test."""

    service: ServiceName
    provider: str
    ok: bool
    message: str
    latency_ms: int | None
    tested_at: datetime
    # A short example of the data, e.g. "Tomorrow: Partly cloudy, 25–32 °C".
    sample_summary: str | None
