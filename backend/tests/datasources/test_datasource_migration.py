"""Check the datasource_setting migration on a temporary database."""

from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError

BACKEND_DIR = Path(__file__).resolve().parents[2]


def test_upgrade_downgrade_upgrade(test_engine: Engine) -> None:
    """Upgrade, remove the data-source migration, and upgrade again."""
    config = Config(str(BACKEND_DIR / "alembic.ini"))

    command.upgrade(config, "head")
    columns = {column["name"] for column in inspect(test_engine).get_columns("datasource_setting")}
    assert columns == {
        "id",
        "service",
        "provider",
        "api_key_encrypted",
        "last_test_at",
        "last_test_ok",
        "last_test_message",
        "updated_at",
        "updated_by_user_id",
    }

    # A named revision, so later migrations on top do not change this test.
    command.downgrade(config, "0002_trip_plan")
    tables = inspect(test_engine).get_table_names()
    assert "datasource_setting" not in tables
    assert "trip_plan" in tables

    command.upgrade(config, "head")
    assert "datasource_setting" in inspect(test_engine).get_table_names()


def test_service_is_unique_and_user_must_exist(test_engine: Engine) -> None:
    """One row per service; updated_by_user_id must point to a real user."""
    command.upgrade(Config(str(BACKEND_DIR / "alembic.ini")), "head")
    insert = sa.text(
        "INSERT INTO datasource_setting (service, provider, updated_by_user_id) "
        "VALUES (:service, 'mock', :user_id)"
    )

    with test_engine.begin() as connection:
        connection.execute(insert, {"service": "weather", "user_id": None})

    with pytest.raises(IntegrityError):
        with test_engine.begin() as connection:
            connection.execute(insert, {"service": "weather", "user_id": None})

    with pytest.raises(IntegrityError):
        with test_engine.begin() as connection:
            connection.execute(insert, {"service": "news", "user_id": 999})
