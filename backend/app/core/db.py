"""Database engine, session dependency, and optional table creation helper."""

from collections.abc import Generator, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory

from sqlalchemy import event
from sqlalchemy.engine import Connection, Engine, make_url
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, SQLModel, create_engine

from app.core.config import Settings, settings
from app.core.oracle import configure_oracle_input_sizes, initialize_oracle_client

# Infrastructure loads all table definitions so Alembic can see their metadata.
# Feature modules must never import each other's models.
from app.budget import models as budget_models  # noqa: F401
from app.datasources import models as datasource_models  # noqa: F401
from app.destination import models as destination_models  # noqa: F401
from app.itinerary import models as itinerary_models  # noqa: F401
from app.journal import models as journal_models  # noqa: F401
from app.trips import models as trip_models  # noqa: F401
from app.users import models as user_models  # noqa: F401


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


def make_database_engine(database_url: str, config: Settings = settings) -> Engine:
    """Build the same synchronous engine for the app, Alembic and Oracle tests.

    Client loading is delayed until do_connect, so offline SQL and SQLite tests
    do not need a Client. The hook runs before any Oracle connection is made.
    """
    url = make_url(database_url)
    options: dict[str, Any] = {"hide_parameters": True}
    if url.get_backend_name() == "sqlite":
        options["connect_args"] = {"check_same_thread": False}
    elif url.get_backend_name() == "oracle":
        if url.drivername != "oracle+oracledb":
            raise ValueError("Use the oracle+oracledb synchronous dialect")
        if (url.username or "").upper() in {"SYS", "SYSTEM"} or "mode" in url.query:
            raise ValueError("The application must use a dedicated non-administrator schema")
        options.update(enable_offset_fetch=False, max_identifier_length=30, pool_pre_ping=True)
    result = create_engine(url, **options)
    if url.get_backend_name() == "oracle":
        event.listen(result, "do_setinputsizes", configure_oracle_input_sizes)

        @event.listens_for(result, "do_connect")
        def prepare_oracle(dialect: Any, connection_record: Any, args: Any, params: Any) -> None:
            """Initialize Thick mode before the DBAPI opens its connection."""
            initialize_oracle_client(config)
    enable_sqlite_foreign_keys(result)
    return result


engine = make_database_engine(settings.database_url)


def get_session() -> Generator[Session, None, None]:
    """Give each request a session and close it when the request finishes."""
    with Session(engine) as session:
        yield session


def create_db_and_tables() -> None:
    """Create SQLite/PostgreSQL dev tables; require migrated Oracle schemas."""
    if engine.dialect.name == "oracle":
        # Oracle must never hide a missed migration by creating tables at startup.
        backend = Path(__file__).resolve().parents[2]
        config = Config(str(backend / "alembic.ini"))
        config.set_main_option("script_location", str(backend / "alembic"))
        heads = ScriptDirectory.from_config(config).get_heads()
        with engine.connect() as connection:
            current = MigrationContext.configure(connection).get_current_heads()
        if set(current) != set(heads):
            raise RuntimeError("Oracle schema is not at head; run python -m alembic upgrade head")
        return
    SQLModel.metadata.create_all(engine)
