"""Read settings from environment variables and backend/.env."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Environment variables override values in the local .env file."""

    database_url: str = "sqlite:///./taoas.db"
    # Off unless FAKE_AUTH=true is set, so a missing setting never skips login.
    fake_auth: bool = False

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
