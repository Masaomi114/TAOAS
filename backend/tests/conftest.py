"""Keep every test, including application startup, off the local database."""

from collections.abc import Generator
from pathlib import Path

import pytest
from sqlalchemy.engine import Engine
from sqlmodel import create_engine

from app.core import db
from app.core.config import settings


@pytest.fixture(autouse=True)
def test_engine(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Generator[Engine, None, None]:
    """Use a fresh temporary SQLite file for each test and close it afterward."""
    database_url = f"sqlite:///{tmp_path / 'test.sqlite3'}"
    engine = create_engine(database_url, connect_args={"check_same_thread": False})
    monkeypatch.setattr(settings, "database_url", database_url)
    monkeypatch.setattr(settings, "fake_auth", True)
    monkeypatch.setattr(db, "engine", engine)
    try:
        yield engine
    finally:
        engine.dispose()
