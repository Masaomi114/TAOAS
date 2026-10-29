"""Business logic for data-source settings.

Public functions (documented in contracts/datasources.md):

- resolve_setting(session, service): which provider and API key a service
  uses right now. app.integrations.registry calls it on every request, so a
  change on the Data Sources page applies to the very next request.
- list_data_sources(), update_data_source(), save_test_result(): used by
  this module's router.

Where a value comes from (first match wins):
  1. "settings":    saved on the Data Sources page (this module's table)
  2. "environment": an environment variable or backend/.env
  3. "default":     "mock" (no API key)

API keys are encrypted with Fernet (from the cryptography package) using
SETTINGS_ENCRYPTION_KEY. Plain keys are never stored, logged or returned.
"""

import logging
from dataclasses import dataclass
from datetime import datetime, timezone

from cryptography.fernet import Fernet, InvalidToken
from sqlmodel import Session, select

from app.core.config import settings
from app.datasources.models import DataSourceSetting
from app.datasources.schemas import (
    ConnectionTestResult,
    DataSourceRead,
    DataSourceUpdate,
    LastTestResult,
    ProviderOption,
    ValueSource,
)
from app.integrations.cache import shared_cache
from app.integrations.catalog import DEFAULT_PROVIDER, SERVICE_NAMES, ServiceInfo, get_service_info

logger = logging.getLogger(__name__)

GENERATE_KEY_COMMAND = (
    'python -c "from cryptography.fernet import Fernet; '
    'print(Fernet.generate_key().decode())"'
)
MISSING_ENCRYPTION_KEY_MESSAGE = (
    "API keys cannot be saved because SETTINGS_ENCRYPTION_KEY is not set. "
    f"Generate a key with: {GENERATE_KEY_COMMAND} "
    "Then add SETTINGS_ENCRYPTION_KEY=<the printed key> to backend/.env and restart the backend."
)
INVALID_ENCRYPTION_KEY_MESSAGE = (
    "API keys cannot be saved because SETTINGS_ENCRYPTION_KEY is not a valid key. "
    f"Generate a new one with: {GENERATE_KEY_COMMAND} "
    "Then put it in backend/.env and restart the backend."
)
# The saved key was encrypted with a different SETTINGS_ENCRYPTION_KEY.
CHANGED_ENCRYPTION_KEY_WARNING = (
    "The saved key cannot be read with the current encryption key. "
    "Please enter the key again."
)
# SETTINGS_ENCRYPTION_KEY is missing or invalid, so no saved key can be read.
MISSING_ENCRYPTION_KEY_WARNING = (
    "The saved key cannot be read because SETTINGS_ENCRYPTION_KEY is missing or "
    "invalid. Set it in backend/.env, restart the backend and enter the key again."
)
# Shown in place of the hidden part of a key: "••••3f9a".
HINT_DOTS = "••••"


class UnknownServiceError(Exception):
    """The URL names a service that does not exist."""


class EncryptionKeyError(Exception):
    """SETTINGS_ENCRYPTION_KEY is missing or invalid, so keys cannot be saved."""


class DataSourceValidationError(Exception):
    """A PATCH request asked for something that is not allowed.

    `field` is the request field the message is about, e.g. "provider".
    """

    def __init__(self, field: str, message: str) -> None:
        super().__init__(message)
        self.field = field
        self.message = message


@dataclass
class ResolvedSetting:
    """What one service uses right now, after applying the precedence rules."""

    service: str
    # Always a known, implemented provider that has the key it needs.
    provider: str
    value_source: ValueSource
    # The plain API key, for providers only. Never log or return it.
    api_key: str | None
    api_key_source: ValueSource | None
    # Explains why the configured provider or key could not be used.
    warning: str | None


def utc_now() -> datetime:
    """Return the current UTC time."""
    return datetime.now(timezone.utc)


def clean(value: str | None) -> str | None:
    """Treat empty or blank text (e.g. "KEY=" in .env) as not set."""
    if value is None or value.strip() == "":
        return None
    return value.strip()


# ---------- Encryption ----------


def get_fernet() -> Fernet:
    """Return the Fernet object for SETTINGS_ENCRYPTION_KEY.

    Raises EncryptionKeyError with a helpful message when the key is missing
    or not a valid Fernet key.
    """
    key = clean(settings.settings_encryption_key)
    if key is None:
        raise EncryptionKeyError(MISSING_ENCRYPTION_KEY_MESSAGE)
    try:
        return Fernet(key.encode())
    except (ValueError, TypeError):
        raise EncryptionKeyError(INVALID_ENCRYPTION_KEY_MESSAGE)


def can_encrypt() -> bool:
    """True when API keys can be saved."""
    try:
        get_fernet()
    except EncryptionKeyError:
        return False
    return True


def encrypt_api_key(api_key: str) -> str:
    """Encrypt a key for storage. Raises EncryptionKeyError."""
    return get_fernet().encrypt(api_key.encode()).decode()


def decrypt_api_key(encrypted: str) -> str | None:
    """Decrypt a stored key, or return None when that is not possible.

    That happens when SETTINGS_ENCRYPTION_KEY is missing, or was replaced by a
    different key after this one was saved (Fernet raises InvalidToken then).
    """
    try:
        return get_fernet().decrypt(encrypted.encode()).decode()
    except (EncryptionKeyError, InvalidToken):
        return None


def key_hint(api_key: str) -> str:
    """Show only the last four characters: "abcd1234" -> "••••1234"."""
    return HINT_DOTS + api_key[-4:]


# ---------- Reading the current setting ----------


def get_service_or_error(service: str) -> ServiceInfo:
    """Return the catalog entry for `service`, or raise UnknownServiceError."""
    info = get_service_info(service)
    if info is None:
        raise UnknownServiceError(
            f"Unknown data source '{service}'. Known data sources: {', '.join(SERVICE_NAMES)}."
        )
    return info


def get_setting_row(session: Session, service: str) -> DataSourceSetting | None:
    """Return the saved row for a service, or None if nothing was saved."""
    statement = select(DataSourceSetting).where(DataSourceSetting.service == service)
    return session.exec(statement).first()


def env_provider(service: str) -> str | None:
    """The provider set in the environment (or .env) for this service."""
    values = {
        "weather": settings.weather_provider,
        "geocoding": settings.geocoding_provider,
        "news": settings.news_provider,
        "routes": settings.routes_provider,
    }
    return clean(values.get(service))


def env_api_key(service: str) -> str | None:
    """The API key set in the environment (or .env) for this service."""
    values = {
        "news": settings.news_api_key,
        "routes": settings.routes_api_key,
    }
    return clean(values.get(service))


def resolve_setting(session: Session, service: str) -> ResolvedSetting:
    """Work out which provider and API key `service` uses right now.

    If the configured provider cannot be used (unknown, not implemented yet,
    or missing its API key), "mock" is used instead and `warning` says why.
    Raises UnknownServiceError for an unknown service name.
    """
    info = get_service_or_error(service)
    row = get_setting_row(session, service)
    warnings: list[str] = []

    # 1. The provider.
    provider: str
    value_source: ValueSource
    provider_from_env = env_provider(service)
    if row is not None and row.provider:
        provider, value_source = row.provider, "settings"
    elif provider_from_env is not None:
        provider, value_source = provider_from_env, "environment"
    else:
        provider, value_source = DEFAULT_PROVIDER, "default"

    # 2. The API key.
    api_key: str | None = None
    api_key_source: ValueSource | None = None
    if row is not None and row.api_key_encrypted:
        api_key = decrypt_api_key(row.api_key_encrypted)
        if api_key is None:
            # Not usable: carry on as if no key were saved (no error, no 500).
            if can_encrypt():
                warnings.append(CHANGED_ENCRYPTION_KEY_WARNING)
            else:
                warnings.append(MISSING_ENCRYPTION_KEY_WARNING)
        else:
            api_key_source = "settings"
    key_from_env = env_api_key(service)
    if api_key is None and key_from_env is not None:
        api_key, api_key_source = key_from_env, "environment"

    # 3. Check that the provider can really be used.
    problem = provider_problem(info, provider, api_key)
    if problem is not None:
        where = "on this page" if value_source == "settings" else f"in {info.provider_env_var}"
        warnings.append(f"{problem} (set {where}), so Mock data is used instead.")
        logger.warning("Data source %s: %s; using mock data", service, problem)
        provider, value_source = DEFAULT_PROVIDER, "default"

    return ResolvedSetting(
        service=service,
        provider=provider,
        value_source=value_source,
        api_key=api_key,
        api_key_source=api_key_source,
        warning=" ".join(warnings) or None,
    )


def provider_problem(info: ServiceInfo, provider_id: str, api_key: str | None) -> str | None:
    """Return why a provider cannot be used, or None when it is fine."""
    provider = info.find_provider(provider_id)
    if provider is None:
        known = ", ".join(option.id for option in info.providers)
        return f'"{provider_id}" is not a known {info.display_name} provider (known: {known})'
    if not provider.implemented:
        return f"{provider.display_name} is not available yet (coming soon)"
    if provider.requires_api_key and api_key is None:
        return f"{provider.display_name} needs an API key, but none is set"
    return None


def build_read(session: Session, info: ServiceInfo) -> DataSourceRead:
    """Describe one service for the API, without ever including the key."""
    resolved = resolve_setting(session, info.name)
    row = get_setting_row(session, info.name)

    last_test = None
    if row is not None and row.last_test_at is not None and row.last_test_ok is not None:
        last_test = LastTestResult(
            ok=row.last_test_ok,
            message=row.last_test_message or "",
            tested_at=row.last_test_at,
        )

    # A saved key that cannot be decrypted still counts as "set", without a hint.
    saved_key_exists = row is not None and bool(row.api_key_encrypted)
    return DataSourceRead(
        service=info.name,
        display_name=info.display_name,
        description=info.description,
        providers=[
            ProviderOption(
                id=option.id,
                display_name=option.display_name,
                requires_api_key=option.requires_api_key,
                implemented=option.implemented,
            )
            for option in info.providers
        ],
        provider=resolved.provider,
        value_source=resolved.value_source,
        uses_api_key=info.uses_api_keys(),
        api_key_set=resolved.api_key is not None or saved_key_exists,
        api_key_hint=key_hint(resolved.api_key) if resolved.api_key else None,
        api_key_source=resolved.api_key_source or ("settings" if saved_key_exists else None),
        can_save_api_key=can_encrypt(),
        last_test=last_test,
        warning=resolved.warning,
        updated_at=row.updated_at if row is not None else None,
    )


def list_data_sources(session: Session) -> list[DataSourceRead]:
    """Every service, in the order of the Data Sources page."""
    return [build_read(session, get_service_or_error(name)) for name in SERVICE_NAMES]


def get_data_source(session: Session, service: str) -> DataSourceRead:
    """One service. Raises UnknownServiceError."""
    return build_read(session, get_service_or_error(service))


# ---------- Changing the setting ----------


def update_data_source(
    session: Session, service: str, data: DataSourceUpdate, user_id: int
) -> DataSourceRead:
    """Apply a PATCH request and clear the service's cache.

    Raises UnknownServiceError, DataSourceValidationError (-> 422) or
    EncryptionKeyError (-> 400). Nothing is saved when an error is raised.
    """
    info = get_service_or_error(service)
    current = resolve_setting(session, service)

    new_key = None
    if data.api_key is not None:
        new_key = data.api_key.get_secret_value().strip()
        if new_key == "":
            raise DataSourceValidationError("api_key", "The API key must not be empty.")
        if data.clear_api_key:
            raise DataSourceValidationError(
                "api_key", "Send either a new API key or clear_api_key, not both."
            )
        if not info.uses_api_keys():
            raise DataSourceValidationError(
                "api_key", f"{info.display_name} providers do not use an API key."
            )

    # Which key will be available after this change?
    if new_key is not None:
        key_after_change = new_key
    elif data.clear_api_key:
        key_after_change = env_api_key(service)
    else:
        key_after_change = current.api_key

    if data.provider is not None:
        check_provider_choice(info, data.provider, key_after_change)
    elif data.clear_api_key:
        # Removing the key must not break the provider that is in use.
        problem = provider_problem(info, current.provider, key_after_change)
        if problem is not None:
            raise DataSourceValidationError(
                "clear_api_key", f"{problem}. Choose another provider before removing the key."
            )

    # Encrypt before changing anything, so a missing encryption key saves nothing.
    encrypted_key = encrypt_api_key(new_key) if new_key is not None else None

    row = get_setting_row(session, service)
    if row is None:
        row = DataSourceSetting(service=service)

    changed = False
    if data.provider is not None and data.provider != row.provider:
        row.provider = data.provider
        changed = True
    if encrypted_key is not None:
        row.api_key_encrypted = encrypted_key
        changed = True
    if data.clear_api_key and row.api_key_encrypted is not None:
        row.api_key_encrypted = None
        changed = True

    if changed:
        row.updated_at = utc_now()
        row.updated_by_user_id = user_id
        # The old test result was for the old setting.
        row.last_test_at = None
        row.last_test_ok = None
        row.last_test_message = None
        session.add(row)
        session.commit()
        shared_cache.clear_service(service)
        # Never log the key itself, only what changed.
        logger.info(
            "Data source %s changed by user %s: provider=%s, key %s",
            service,
            user_id,
            row.provider,
            "saved" if encrypted_key else ("removed" if data.clear_api_key else "unchanged"),
        )
    return build_read(session, info)


def check_provider_choice(info: ServiceInfo, provider_id: str, api_key: str | None) -> None:
    """Raise DataSourceValidationError if this provider may not be chosen."""
    provider = info.find_provider(provider_id)
    if provider is None:
        known = ", ".join(option.id for option in info.providers)
        raise DataSourceValidationError(
            "provider",
            f"'{provider_id}' is not a {info.display_name} provider. Choose one of: {known}.",
        )
    if not provider.implemented:
        raise DataSourceValidationError(
            "provider", f"{provider.display_name} is coming soon and cannot be selected yet."
        )
    if provider.requires_api_key and api_key is None:
        raise DataSourceValidationError(
            "provider",
            f"{provider.display_name} needs an API key. Add the key first, "
            "or send it in the same request.",
        )


def save_test_result(
    session: Session,
    service: str,
    provider: str,
    ok: bool,
    message: str,
    latency_ms: int | None,
    sample_summary: str | None,
) -> ConnectionTestResult:
    """Store the latest "Test connection" result and return it."""
    get_service_or_error(service)
    tested_at = utc_now()
    row = get_setting_row(session, service)
    if row is None:
        # provider stays None: testing does not choose a provider.
        row = DataSourceSetting(service=service)
    row.last_test_at = tested_at
    row.last_test_ok = ok
    row.last_test_message = message
    session.add(row)
    session.commit()
    return ConnectionTestResult(
        service=service,
        provider=provider,
        ok=ok,
        message=message,
        latency_ms=latency_ms,
        tested_at=tested_at,
        sample_summary=sample_summary,
    )
