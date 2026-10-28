"""Database engine, session dependency, and optional table creation helper."""

from collections.abc import Generator

from sqlalchemy.engine import make_url
from sqlmodel import Session, SQLModel, create_engine

from app.core.config import settings

# Infrastructure loads all table definitions so Alembic can see their metadata.
# Feature modules must never import each other's models.
from app.budget import models as budget_models  # noqa: F401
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

engine = create_engine(settings.database_url, connect_args=connect_args)


def get_session() -> Generator[Session, None, None]:
    """Give each request a session and close it when the request finishes."""
    with Session(engine) as session:
        yield session


def create_db_and_tables() -> None:
    """Create registered tables for experiments; use Alembic for schema changes."""
    SQLModel.metadata.create_all(engine)
