"""Read settings from environment variables and backend/.env."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Environment variables override values in the local .env file."""

    database_url: str = "sqlite:///./taoas.db"
    # Oracle 11g requires Thick mode. Client paths stay in backend configuration.
    oracle_thick_mode: bool = True
    oracle_client_lib_dir: str | None = None
    oracle_client_config_dir: str | None = None

    # Off unless FAKE_AUTH=true is set, so a missing setting never skips login.
    fake_auth: bool = False

    # Data sources. A provider saved on the Data Sources page wins over these;
    # when neither is set, the provider is "mock". See app/datasources/.
    weather_provider: str | None = None
    geocoding_provider: str | None = None
    news_provider: str | None = None
    routes_provider: str | None = None
    news_api_key: str | None = None
    routes_api_key: str | None = None
    # Language-model integration. The key is read only by the backend.
    deepseek_api_key: str | None = None
    deepseek_model: str = "deepseek-flash"
    deepseek_base_url: str = "https://api.deepseek.com"
    # Fernet key that encrypts API keys saved on the Data Sources page.
    settings_encryption_key: str | None = None

    # Production mode: a folder with the built frontend (index.html and
    # assets/). When set, the backend also serves the web app at "/".
    # Leave it unset in development, where "npm run dev" serves the frontend.
    frontend_dist_dir: Path | None = None

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
