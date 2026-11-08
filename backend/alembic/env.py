"""Use the application's database URL and registered SQLModel tables."""

from logging.config import fileConfig

from alembic import context
from sqlmodel import SQLModel

from app.core.config import settings
# Importing db also registers each module's models in SQLModel.metadata.
from app.core.db import (
    check_sqlite_foreign_keys,
    enable_sqlite_foreign_keys,
    engine,
    sqlite_foreign_keys_paused_for_migration,
)

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = SQLModel.metadata


def run_migrations_offline() -> None:
    """Generate SQL without connecting to the database."""
    context.configure(
        url=settings.database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Apply migrations using the same engine as the application.

    On SQLite, foreign keys are switched off only while the migrations run,
    then PRAGMA foreign_key_check runs before committing and fails if it finds
    any broken reference, and finally foreign keys are switched back on.
    This is SQLite's documented procedure for rebuilding tables. Batch mode
    rebuilds a table by copying it, dropping the old one, and renaming the
    copy. With foreign keys on, dropping a parent table fails, or worse, an
    ON DELETE CASCADE would delete all of its child rows.
    """
    # The app engine already does this; repeating it is harmless and makes the
    # rule visible here. New connections then always enforce foreign keys.
    enable_sqlite_foreign_keys(engine)
    with engine.connect() as connection:
        with sqlite_foreign_keys_paused_for_migration(connection):
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                compare_type=True,
                # SQLite needs batch mode for many ALTER TABLE operations.
                render_as_batch=connection.dialect.name == "sqlite",
            )
            with context.begin_transaction():
                context.run_migrations()
                # Stop before committing if a migration left a broken reference.
                check_sqlite_foreign_keys(connection)


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
