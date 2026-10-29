"""Check that SQLite enforces foreign keys in the app, in tests, and after Alembic."""

from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.exc import IntegrityError
from sqlmodel import create_engine

from app.core import db
from app.core.db import (
    check_sqlite_foreign_keys,
    enable_sqlite_foreign_keys,
    sqlite_foreign_keys_paused_for_migration,
)

BACKEND_DIR = Path(__file__).resolve().parents[2]


def foreign_keys_setting(engine: Engine) -> int:
    """Open a new connection and return its PRAGMA foreign_keys value."""
    with engine.connect() as connection:
        return connection.exec_driver_sql("PRAGMA foreign_keys").scalar_one()


def upgrade_to_head() -> None:
    """Run alembic upgrade head on the temporary test database."""
    command.upgrade(Config(str(BACKEND_DIR / "alembic.ini")), "head")


def insert_user(connection: Connection, user_id: int) -> None:
    """Add a row to user_account with the given ID."""
    connection.execute(
        sa.text(
            "INSERT INTO user_account (id, name, email, created_at) "
            "VALUES (:id, 'Test', :email, :now)"
        ),
        {"id": user_id, "email": f"user{user_id}@example.com", "now": "2026-01-01 00:00:00"},
    )


def insert_trip(connection: Connection, user_id: int) -> None:
    """Add a row to trip_plan that points to the given user ID."""
    connection.execute(
        sa.text(
            "INSERT INTO trip_plan (user_id, origin, destination, start_date, "
            "end_date, travellers, budget, currency, interests, created_at, "
            "updated_at) VALUES (:user_id, 'A', 'B', :day, :day, 1, 100.0, "
            "'MYR', '[]', :now, :now)"
        ),
        {"user_id": user_id, "day": "2026-12-01", "now": "2026-01-01 00:00:00"},
    )


def test_helper_turns_on_foreign_keys_for_new_sqlite_connections(tmp_path: Path) -> None:
    """A plain SQLite engine has foreign keys off; the helper turns them on."""
    engine = create_engine(f"sqlite:///{tmp_path / 'helper.sqlite3'}")
    try:
        assert foreign_keys_setting(engine) == 0

        enable_sqlite_foreign_keys(engine)
        enable_sqlite_foreign_keys(engine)  # Calling it twice is harmless.
        engine.dispose()  # Throw away old connections so the next one is new.

        assert foreign_keys_setting(engine) == 1
    finally:
        engine.dispose()


def test_test_engine_enforces_foreign_keys(test_engine: Engine) -> None:
    """The shared test fixture uses the helper too."""
    assert foreign_keys_setting(test_engine) == 1


def test_foreign_keys_are_on_after_alembic_upgrade(test_engine: Engine) -> None:
    """Migrations pause foreign keys, but must turn them back on afterwards."""
    upgrade_to_head()

    assert foreign_keys_setting(test_engine) == 1
    # Also check a connection the engine has never opened before.
    test_engine.dispose()
    assert foreign_keys_setting(test_engine) == 1


def test_trip_with_missing_user_is_rejected(test_engine: Engine) -> None:
    """Inserting a trip_plan row for a user that does not exist must fail."""
    upgrade_to_head()

    with test_engine.connect() as connection:
        with pytest.raises(IntegrityError):
            insert_trip(connection, user_id=999)


def test_trip_with_existing_user_is_accepted(test_engine: Engine) -> None:
    """The same insert works once the referenced user exists."""
    upgrade_to_head()

    with test_engine.begin() as connection:
        insert_user(connection, user_id=1)
        insert_trip(connection, user_id=1)


def test_batch_change_to_referenced_table_keeps_working(test_engine: Engine) -> None:
    """Alembic batch mode can rebuild a table that other tables point to.

    This is what a future migration changing user_account would do on SQLite.
    """
    upgrade_to_head()
    with test_engine.begin() as connection:
        insert_user(connection, user_id=1)
        insert_trip(connection, user_id=1)

    with test_engine.connect() as connection:
        with sqlite_foreign_keys_paused_for_migration(connection):
            operations = Operations(MigrationContext.configure(connection))
            with connection.begin():
                with operations.batch_alter_table("user_account") as batch:
                    batch.add_column(sa.Column("nickname", sa.String(), nullable=True))
                check_sqlite_foreign_keys(connection)

    columns = {column["name"] for column in sa.inspect(test_engine).get_columns("user_account")}
    assert "nickname" in columns
    assert foreign_keys_setting(test_engine) == 1


def test_broken_reference_during_migration_is_reported(test_engine: Engine) -> None:
    """A migration that leaves a trip without its user must still fail."""
    upgrade_to_head()

    with test_engine.connect() as connection:
        with sqlite_foreign_keys_paused_for_migration(connection):
            with pytest.raises(IntegrityError, match="trip_plan"):
                with connection.begin():
                    insert_trip(connection, user_id=999)
                    check_sqlite_foreign_keys(connection)

    with test_engine.connect() as connection:
        trip_count = connection.exec_driver_sql("SELECT COUNT(*) FROM trip_plan").scalar_one()
    assert trip_count == 0


def test_helper_does_nothing_for_postgresql() -> None:
    """PostgreSQL always checks foreign keys, so no listener is added."""
    # create_engine does not connect, so no PostgreSQL server is needed.
    engine = create_engine("postgresql://user:password@localhost:5432/unused")

    enable_sqlite_foreign_keys(engine)

    assert not sa.event.contains(engine, "connect", db._turn_on_sqlite_foreign_keys)
