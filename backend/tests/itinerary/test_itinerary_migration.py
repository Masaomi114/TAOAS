"""Check the 0007 itinerary migration on a temporary SQLite database."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect
from sqlalchemy.engine import Engine

BACKEND_DIR = Path(__file__).resolve().parents[2]
ITINERARY_TABLES = {
    "itin_itinerary",
    "itin_activity",
    "itin_version",
    "itin_version_item",
    "itin_custom_place",
}


def test_itinerary_migration_upgrade_downgrade_upgrade(test_engine: Engine) -> None:
    """All five itin_ tables appear, disappear cleanly, and come back."""
    config = Config(str(BACKEND_DIR / "alembic.ini"))

    command.upgrade(config, "head")
    tables = set(inspect(test_engine).get_table_names())
    assert ITINERARY_TABLES <= tables
    item_columns = {c["name"] for c in inspect(test_engine).get_columns("itin_version_item")}
    assert {"activity_id", "start_seconds", "travel_time_status", "attraction"} <= item_columns
    custom_columns = {c["name"] for c in inspect(test_engine).get_columns("itin_custom_place")}
    assert {"trip_id", "destination", "name", "place_type", "visit_duration_min", "lat", "lng", "notes"} <= custom_columns
    trip_keys = inspect(test_engine).get_foreign_keys("itin_itinerary")
    assert trip_keys[0]["referred_table"] == "trip_plan"
    assert trip_keys[0]["options"].get("ondelete") == "CASCADE"
    custom_keys = inspect(test_engine).get_foreign_keys("itin_custom_place")
    assert custom_keys[0]["referred_table"] == "trip_plan"
    assert custom_keys[0]["options"].get("ondelete") == "CASCADE"

    command.downgrade(config, "0012_journal_album")
    assert "itin_custom_place" not in set(inspect(test_engine).get_table_names())

    command.downgrade(config, "0006_journal_share_snapshots")
    tables = set(inspect(test_engine).get_table_names())
    assert not ITINERARY_TABLES & tables
    assert "trip_plan" in tables

    command.upgrade(config, "head")
    assert ITINERARY_TABLES <= set(inspect(test_engine).get_table_names())
