"""Check that the trip migration applies and reverts on a temporary database."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect
from sqlalchemy.engine import Engine

BACKEND_DIR = Path(__file__).resolve().parents[2]


def test_trip_migration_upgrade_downgrade_upgrade(test_engine: Engine) -> None:
    """upgrade head, downgrade to before trips, then upgrade head again all succeed.

    The shared test_engine fixture points Alembic at a temporary SQLite file.
    """
    config = Config(str(BACKEND_DIR / "alembic.ini"))

    command.upgrade(config, "head")
    tables = inspect(test_engine).get_table_names()
    assert "user_account" in tables
    assert "trip_plan" in tables

    # Go back to just before the trip migration (later migrations are undone too).
    command.downgrade(config, "0001_user_account")
    tables = inspect(test_engine).get_table_names()
    assert "user_account" in tables
    assert "trip_plan" not in tables

    command.upgrade(config, "head")
    columns = {column["name"] for column in inspect(test_engine).get_columns("trip_plan")}
    assert columns == {
        "id",
        "user_id",
        "origin",
        "destination",
        "start_date",
        "end_date",
        "travellers",
        "budget",
        "currency",
        "interests",
        "request_text",
        "created_at",
        "updated_at",
    }
