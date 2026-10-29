"""Database engine, session dependency, and optional table creation helper."""

from collections.abc import Generator, Iterator
from contextlib import contextmanager
from typing import Any

from sqlalchemy import event
from sqlalchemy.engine import Connection, Engine, make_url
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, SQLModel, create_engine

from app.core.config import settings

# Infrastructure loads all table definitions so Alembic can see their metadata.
# Feature modules must never import each other's models.
from app.budget import models as budget_models  # noqa: F401
from app.datasources import models as datasource_models  # noqa: F401
from app.destination import models as destination_models  # noqa: F401
from app.itinerary import models as itinerary_models  # noqa: F401
from app.journal import models as journal_models  # noqa: F401
from app.trips import models as trip_models  # noqa: F401
from app.users import models as user_models  # noqa: F401

# SQLite needs this because FastAPI may handle a request across multiple threads.
# PostgreSQL does not accept this SQLite-specific connection option.
connect_args = {}
if make_url(settings.database_url).get_backend_name() == "sqlite":
    connect_args["check_same_thread"] = False



def _turn_on_sqlite_foreign_keys(dbapi_connection: Any, connection_record: Any) -> None:
    """Run PRAGMA foreign_keys=ON on a brand-new SQLite connection."""
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


def enable_sqlite_foreign_keys(engine: Engine) -> None:
    """Make SQLite check foreign keys on every connection this engine opens.

    SQLite ignores foreign keys unless each new connection runs
    "PRAGMA foreign_keys=ON". PostgreSQL always checks them, so for any other
    database this function does nothing. Calling it twice is harmless.
    Use it for every SQLite engine: the app, Alembic, and tests.
    """
    if engine.dialect.name != "sqlite":
        return
    if not event.contains(engine, "connect", _turn_on_sqlite_foreign_keys):
        event.listen(engine, "connect", _turn_on_sqlite_foreign_keys)


@contextmanager
def sqlite_foreign_keys_paused_for_migration(connection: Connection) -> Iterator[None]:
    """Let Alembic rebuild SQLite tables, then turn foreign keys back on.

    On SQLite, Alembic changes a table in "batch mode": it copies the table,
    drops the old one, and renames the copy. Dropping a table that other
    tables point to fails while foreign keys are on, even though the copy
    keeps every row. SQLite's documentation says to switch foreign keys off
    during such a rebuild and run check_sqlite_foreign_keys() before
    committing. This does nothing on PostgreSQL.
    """
    if connection.dialect.name != "sqlite":
        yield
        return
    # The PRAGMA is ignored inside a transaction, so finish the open one first.
    connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
    connection.commit()
    try:
        yield
    finally:
        connection.exec_driver_sql("PRAGMA foreign_keys=ON")
        connection.commit()


def check_sqlite_foreign_keys(connection: Connection) -> None:
    """Raise IntegrityError if any SQLite row points to a missing row.

    Call this at the end of a migration, before it is committed.
    This does nothing on PostgreSQL, which checks every statement itself.
    """
    if connection.dialect.name != "sqlite":
        return
    problems = connection.exec_driver_sql("PRAGMA foreign_key_check").fetchall()
    if problems:
        # Each row is (table, rowid, referenced table, foreign key index).
        details = ", ".join(f"{row[0]} row {row[1]} -> {row[2]}" for row in problems)
        raise IntegrityError(
            "PRAGMA foreign_key_check", None, Exception(f"Broken foreign keys: {details}")
        )


engine = create_engine(settings.database_url, connect_args=connect_args)
enable_sqlite_foreign_keys(engine)


def get_session() -> Generator[Session, None, None]:
    """Give each request a session and close it when the request finishes."""
    with Session(engine) as session:
        yield session


def create_db_and_tables() -> None:
    """Create registered tables for experiments; use Alembic for schema changes."""
    SQLModel.metadata.create_all(engine)
