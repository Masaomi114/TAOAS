"""Database tables owned by the trips module.

Table names start with "trip_". Never import another feature module's models
or query its tables; the owner is linked to user_account by table name only.
"""

from datetime import date, datetime, timezone

from sqlalchemy import JSON, Column
from sqlmodel import Field, SQLModel


def utc_now() -> datetime:
    """Return the current UTC time for created_at and updated_at."""
    return datetime.now(timezone.utc)


class Trip(SQLModel, table=True):
    """Store one planned trip; the shared source of trip data for all modules."""

    __tablename__ = "trip_plan"

    id: int | None = Field(default=None, primary_key=True)
    # Referenced by table name so this module never imports users.models.
    user_id: int = Field(foreign_key="user_account.id", index=True)
    origin: str
    destination: str
    start_date: date
    end_date: date
    travellers: int = 1
    budget: float
    currency: str = "MYR"
    # A list of strings such as ["nature", "local markets"], stored as JSON.
    interests: list[str] = Field(
        default_factory=list, sa_column=Column(JSON, nullable=False)
    )
    request_text: str | None = None
    created_at: datetime = Field(default_factory=utc_now)
    updated_at: datetime = Field(default_factory=utc_now)
