"""Tests for /api/datasources: listing, changing, API keys, access and testing."""

from typing import Any

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlmodel import Session

from app.core.config import settings
from app.datasources import service as datasource_service
from app.datasources.models import DataSourceSetting
from app.datasources.schemas import ConnectionTestResult, DataSourceRead
from app.integrations import base, catalog, registry
from app.integrations.catalog import MOCK, ProviderInfo, ServiceInfo
from app.integrations.news import MockNewsProvider
from tests.contract_helpers import assert_matches_schema
from tests.integrations.fake_services import RecordingHandler, client_for, forecast_handler

SECRET_KEY = "news-secret-key-ab12cd34"


@pytest.fixture
def encryption_key(monkeypatch: pytest.MonkeyPatch) -> str:
    """Set a valid SETTINGS_ENCRYPTION_KEY for this test."""
    key = Fernet.generate_key().decode()
    monkeypatch.setattr(settings, "settings_encryption_key", key)
    return key


@pytest.fixture
def news_provider_with_key(monkeypatch: pytest.MonkeyPatch) -> None:
    """Pretend a news provider that needs a key is already implemented."""
    news = ServiceInfo(
        name="news",
        display_name="News",
        description="Test news",
        providers=[
            MOCK,
            ProviderInfo("newsapi", "NewsAPI", requires_api_key=True, implemented=True),
        ],
        provider_env_var="NEWS_PROVIDER",
        api_key_env_var="NEWS_API_KEY",
    )
    monkeypatch.setitem(catalog.SERVICES, "news", news)


def get_service(client: TestClient, name: str) -> dict[str, Any]:
    """Return one service from GET /api/datasources."""
    response = client.get("/api/datasources")
    assert response.status_code == 200
    return next(item for item in response.json() if item["service"] == name)


def saved_row(engine: Engine, name: str) -> DataSourceSetting | None:
    """Read the saved row straight from the database (test setup only)."""
    with Session(engine) as session:
        return datasource_service.get_setting_row(session, name)


# ----- GET -----


def test_list_shows_every_service_with_defaults(client: TestClient) -> None:
    """Four services, all mock by default, matching the schema exactly."""
    response = client.get("/api/datasources")

    assert response.status_code == 200
    services = response.json()
    assert [item["service"] for item in services] == ["weather", "geocoding", "news", "routes"]
    for item in services:
        result = assert_matches_schema(item, DataSourceRead)
        assert result.provider == "mock"
        assert result.value_source == "default"
        assert result.api_key_set is False
        assert result.api_key_hint is None
        assert result.last_test is None
        assert result.can_save_api_key is False

    weather = services[0]
    providers = {option["id"]: option for option in weather["providers"]}
    assert providers["open-meteo"] == {
        "id": "open-meteo",
        "display_name": "Open-Meteo",
        "requires_api_key": False,
        "implemented": True,
    }
    assert providers["openweather"]["implemented"] is False
    assert weather["uses_api_key"] is True
    assert services[1]["uses_api_key"] is False


def test_environment_values_are_reported(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Values from .env are shown with value_source "environment"."""
    monkeypatch.setattr(settings, "geocoding_provider", "open-meteo")
    monkeypatch.setattr(settings, "routes_api_key", "env-routes-key-7777")

    geocoding = get_service(client, "geocoding")
    assert geocoding["provider"] == "open-meteo"
    assert geocoding["value_source"] == "environment"

    routes = get_service(client, "routes")
    assert routes["api_key_set"] is True
    assert routes["api_key_hint"] == "••••7777"
    assert routes["api_key_source"] == "environment"
    assert "env-routes-key-7777" not in str(client.get("/api/datasources").json())


# ----- PATCH: providers -----


def test_switch_provider(client: TestClient, test_engine: Engine) -> None:
    """Choosing a provider saves it with who changed it and when."""
    response = client.patch("/api/datasources/weather", json={"provider": "open-meteo"})

    assert response.status_code == 200
    body = assert_matches_schema(response.json(), DataSourceRead)
    assert body.provider == "open-meteo"
    assert body.value_source == "settings"
    assert body.updated_at is not None
    row = saved_row(test_engine, "weather")
    assert row is not None
    assert row.provider == "open-meteo"
    assert row.updated_by_user_id == 1


def test_saved_setting_beats_environment(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Settings > environment > default."""
    monkeypatch.setattr(settings, "weather_provider", "open-meteo")
    assert get_service(client, "weather")["value_source"] == "environment"

    client.patch("/api/datasources/weather", json={"provider": "mock"})

    weather = get_service(client, "weather")
    assert weather["provider"] == "mock"
    assert weather["value_source"] == "settings"


def test_unknown_provider_is_rejected(client: TestClient) -> None:
    """An unknown provider gets a clear 422 in FastAPI's error shape."""
    response = client.patch("/api/datasources/weather", json={"provider": "accuweather"})

    assert response.status_code == 422
    error = response.json()["detail"][0]
    assert error["loc"] == ["body", "provider"]
    assert "'accuweather' is not a Weather provider" in error["msg"]
    assert "open-meteo" in error["msg"]


def test_not_implemented_provider_is_rejected(client: TestClient, test_engine: Engine) -> None:
    """A "coming soon" provider cannot be selected, and nothing is saved."""
    response = client.patch("/api/datasources/weather", json={"provider": "openweather"})

    assert response.status_code == 422
    assert "coming soon" in response.json()["detail"][0]["msg"]
    assert saved_row(test_engine, "weather") is None


def test_provider_that_needs_a_key_requires_one(
    client: TestClient, news_provider_with_key: None, encryption_key: str
) -> None:
    """Without any key, a key-only provider is refused; with the key it works."""
    response = client.patch("/api/datasources/news", json={"provider": "newsapi"})
    assert response.status_code == 422
    assert "needs an API key" in response.json()["detail"][0]["msg"]

    response = client.patch(
        "/api/datasources/news", json={"provider": "newsapi", "api_key": SECRET_KEY}
    )
    assert response.status_code == 200
    assert response.json()["provider"] == "newsapi"


def test_key_from_environment_is_enough(
    client: TestClient, news_provider_with_key: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """NEWS_API_KEY in .env lets the key-only provider be selected."""
    monkeypatch.setattr(settings, "news_api_key", "env-news-key-5555")

    response = client.patch("/api/datasources/news", json={"provider": "newsapi"})

    assert response.status_code == 200
    assert response.json()["api_key_source"] == "environment"


def test_unknown_service_is_404(client: TestClient) -> None:
    """Only the four known services exist."""
    response = client.patch("/api/datasources/flights", json={"provider": "mock"})
    assert response.status_code == 404
    assert "Unknown data source 'flights'" in response.json()["detail"]
    assert client.post("/api/datasources/flights/test").status_code == 404


# ----- PATCH: API keys -----


def test_api_key_is_encrypted_at_rest_and_never_returned(
    client: TestClient, test_engine: Engine, encryption_key: str
) -> None:
    """The database holds ciphertext; responses only show the hint."""
    response = client.patch("/api/datasources/news", json={"api_key": SECRET_KEY})

    assert response.status_code == 200
    assert SECRET_KEY not in response.text
    body = response.json()
    assert body["api_key_set"] is True
    assert body["api_key_hint"] == "••••cd34"
    assert body["api_key_source"] == "settings"

    row = saved_row(test_engine, "news")
    assert row is not None and row.api_key_encrypted
    assert row.api_key_encrypted != SECRET_KEY
    assert SECRET_KEY not in row.api_key_encrypted
    assert Fernet(encryption_key.encode()).decrypt(row.api_key_encrypted.encode()).decode() == SECRET_KEY

    assert SECRET_KEY not in client.get("/api/datasources").text


def test_api_key_is_not_logged(
    client: TestClient,
    encryption_key: str,
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Saving a key logs that it changed, never the key."""
    # Alembic tests switch existing loggers off (logging.config.fileConfig); switch it on.
    monkeypatch.setattr(datasource_service.logger, "disabled", False)
    with caplog.at_level("DEBUG"):
        client.patch("/api/datasources/news", json={"api_key": SECRET_KEY})
    assert "Data source news changed" in caplog.text
    assert "key saved" in caplog.text
    assert SECRET_KEY not in caplog.text


def test_saving_a_key_without_encryption_key_explains_how_to_fix_it(
    client: TestClient, test_engine: Engine
) -> None:
    """A clear 400 with the command to generate a key; nothing is saved."""
    response = client.patch("/api/datasources/news", json={"api_key": SECRET_KEY})

    assert response.status_code == 400
    detail = response.json()["detail"]
    assert "SETTINGS_ENCRYPTION_KEY is not set" in detail
    assert "Fernet.generate_key()" in detail
    assert SECRET_KEY not in response.text
    assert saved_row(test_engine, "news") is None


def test_keyless_providers_work_without_encryption_key(client: TestClient) -> None:
    """Choosing Open-Meteo never needs SETTINGS_ENCRYPTION_KEY."""
    response = client.patch("/api/datasources/weather", json={"provider": "open-meteo"})
    assert response.status_code == 200
    assert response.json()["can_save_api_key"] is False


def test_invalid_encryption_key(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """A malformed SETTINGS_ENCRYPTION_KEY also gives a helpful 400."""
    monkeypatch.setattr(settings, "settings_encryption_key", "not-a-real-key")

    response = client.patch("/api/datasources/news", json={"api_key": SECRET_KEY})

    assert response.status_code == 400
    assert "not a valid key" in response.json()["detail"]


def test_clear_api_key(client: TestClient, test_engine: Engine, encryption_key: str) -> None:
    """clear_api_key removes the saved key."""
    client.patch("/api/datasources/news", json={"api_key": SECRET_KEY})

    response = client.patch("/api/datasources/news", json={"clear_api_key": True})

    assert response.status_code == 200
    assert response.json()["api_key_set"] is False
    assert response.json()["api_key_hint"] is None
    row = saved_row(test_engine, "news")
    assert row is not None and row.api_key_encrypted is None


def test_cannot_remove_the_key_the_current_provider_needs(
    client: TestClient, news_provider_with_key: None, encryption_key: str
) -> None:
    """Removing the only key of a key-only provider is refused."""
    client.patch("/api/datasources/news", json={"provider": "newsapi", "api_key": SECRET_KEY})

    response = client.patch("/api/datasources/news", json={"clear_api_key": True})

    assert response.status_code == 422
    assert "Choose another provider" in response.json()["detail"][0]["msg"]


@pytest.mark.parametrize(
    ("body", "message"),
    [
        ({"api_key": "   "}, "must not be empty"),
        ({"api_key": SECRET_KEY, "clear_api_key": True}, "not both"),
    ],
)
def test_bad_key_requests(
    client: TestClient, encryption_key: str, body: dict[str, Any], message: str
) -> None:
    """Empty keys and contradictory requests are refused."""
    response = client.patch("/api/datasources/news", json=body)
    assert response.status_code == 422
    assert message in response.json()["detail"][0]["msg"]
    assert SECRET_KEY not in response.text


def test_key_for_a_service_without_key_providers(client: TestClient, encryption_key: str) -> None:
    """Geocoding providers do not use keys, so a key is refused."""
    response = client.patch("/api/datasources/geocoding", json={"api_key": SECRET_KEY})
    assert response.status_code == 422
    assert "do not use an API key" in response.json()["detail"][0]["msg"]


@pytest.mark.parametrize(
    "body",
    [
        {"api_key": 987654321123},
        {"api_key": ["news-secret-in-a-list"]},
        {"api_key": "news-secret-ok", "clear_api_key": "news-secret-not-a-bool"},
    ],
)
def test_validation_errors_never_echo_the_input(client: TestClient, body: dict[str, Any]) -> None:
    """FastAPI's 422 normally repeats the bad value; here it must not."""
    response = client.patch("/api/datasources/news", json=body)

    assert response.status_code == 422
    assert "987654321123" not in response.text
    assert "news-secret" not in response.text
    assert "input" not in response.json()["detail"][0]


def test_other_modules_keep_normal_validation_errors(client: TestClient) -> None:
    """The handler only changes /api/datasources responses."""
    response = client.post("/api/trips", json={"origin": "KL"})
    assert response.status_code == 422
    assert "input" in response.json()["detail"][0]


def test_replaced_encryption_key_is_handled_gracefully(
    client: TestClient,
    test_engine: Engine,
    news_provider_with_key: None,
    encryption_key: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A different but valid SETTINGS_ENCRYPTION_KEY makes the saved key unusable.

    Decrypting raises InvalidToken; the API treats the key as not set, warns,
    falls back to mock data and never answers with a 500.
    """
    saved = client.patch(
        "/api/datasources/news", json={"provider": "newsapi", "api_key": SECRET_KEY}
    )
    assert saved.json()["provider"] == "newsapi"
    monkeypatch.setattr(settings, "settings_encryption_key", Fernet.generate_key().decode())

    news = get_service(client, "news")

    assert news["api_key_set"] is True
    assert news["api_key_hint"] is None
    assert news["provider"] == "mock"
    assert news["value_source"] == "default"
    assert (
        "The saved key cannot be read with the current encryption key. "
        "Please enter the key again." in news["warning"]
    )
    assert "needs an API key" in news["warning"]
    assert SECRET_KEY not in str(news)

    with Session(test_engine) as session:
        assert isinstance(registry.get_news_provider(session), MockNewsProvider)

    tested = client.post("/api/datasources/news/test")
    assert tested.status_code == 200
    assert tested.json()["provider"] == "mock"

    # Entering the key again with the new encryption key fixes it.
    response = client.patch("/api/datasources/news", json={"api_key": SECRET_KEY})
    assert response.status_code == 200
    assert response.json()["api_key_hint"] == "••••cd34"
    assert response.json()["warning"] is None


def test_missing_encryption_key_with_a_saved_key(
    client: TestClient, encryption_key: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """If SETTINGS_ENCRYPTION_KEY is removed later, the warning says so."""
    client.patch("/api/datasources/news", json={"api_key": SECRET_KEY})
    monkeypatch.setattr(settings, "settings_encryption_key", None)

    news = get_service(client, "news")

    assert news["api_key_hint"] is None
    assert "SETTINGS_ENCRYPTION_KEY is missing or invalid" in news["warning"]


# ----- Access -----


def test_require_admin_rejects_accounts_not_in_admin_emails(client: TestClient) -> None:
    """A signed-in account that is not in ADMIN_EMAILS gets 403 on every endpoint."""
    response = client.post(
        "/api/users/login", json={"email": "linhuajian@student.usm.my", "password": "123456"}
    )
    assert response.status_code == 200

    for response in (
        client.get("/api/datasources"),
        client.patch("/api/datasources/weather", json={"provider": "mock"}),
        client.post("/api/datasources/weather/test"),
    ):
        assert response.status_code == 403
        assert "integration lead" in response.json()["detail"]


# ----- POST /test -----


def test_test_endpoint_success_is_stored(client: TestClient) -> None:
    """The mock provider passes; the result appears in the list afterwards."""
    response = client.post("/api/datasources/weather/test")

    assert response.status_code == 200
    result = assert_matches_schema(response.json(), ConnectionTestResult)
    assert result.ok is True
    assert result.provider == "mock"
    assert result.latency_ms is not None
    assert result.sample_summary and "George Town" in result.sample_summary

    last_test = get_service(client, "weather")["last_test"]
    assert last_test["ok"] is True
    assert last_test["message"] == result.message


def test_test_endpoint_with_open_meteo(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Open-Meteo is called (through MockTransport) for George Town, tomorrow."""
    handler = RecordingHandler([forecast_handler])
    monkeypatch.setattr(base, "make_client", lambda: client_for(handler))
    client.patch("/api/datasources/weather", json={"provider": "open-meteo"})

    response = client.post("/api/datasources/weather/test")

    assert response.json()["ok"] is True
    assert response.json()["message"].startswith("Open-Meteo answered in")
    params = handler.requests[0].url.params
    assert (params["latitude"], params["longitude"]) == ("5.4141", "100.3288")
    assert params["start_date"] == params["end_date"]


def test_test_endpoint_geocoding_open_meteo(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The geocoding test searches for "Penang"."""
    answer = {"results": [{"name": "Penang", "latitude": 5.4, "longitude": 100.3, "country": "Malaysia"}]}
    handler = RecordingHandler([httpx.Response(200, json=answer)])
    monkeypatch.setattr(base, "make_client", lambda: client_for(handler))
    client.patch("/api/datasources/geocoding", json={"provider": "open-meteo"})

    response = client.post("/api/datasources/geocoding/test")

    assert response.json()["ok"] is True
    assert response.json()["sample_summary"] == "Penang, Malaysia: 5.4000, 100.3000"
    assert handler.requests[0].url.params["name"] == "Penang"


def test_test_endpoint_failure_is_readable_and_stored(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An outage gives 200 with ok=false and a readable message, never a 500."""
    handler = RecordingHandler([httpx.ConnectError("down"), httpx.ConnectError("down")])
    monkeypatch.setattr(base, "make_client", lambda: client_for(handler))
    client.patch("/api/datasources/weather", json={"provider": "open-meteo"})

    response = client.post("/api/datasources/weather/test")

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is False
    assert body["message"] == "Open-Meteo could not be reached (network error); tried 2 times."
    assert body["sample_summary"] is None
    assert get_service(client, "weather")["last_test"]["ok"] is False


def test_changing_the_provider_resets_the_last_test(client: TestClient) -> None:
    """An old test result never describes a different provider."""
    client.post("/api/datasources/weather/test")
    assert get_service(client, "weather")["last_test"] is not None

    client.patch("/api/datasources/weather", json={"provider": "open-meteo"})

    assert get_service(client, "weather")["last_test"] is None
