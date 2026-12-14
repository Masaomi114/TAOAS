"""Persistent journal books and their posts."""

from datetime import datetime, timezone

from sqlalchemy import Column
from sqlmodel import Field, SQLModel

from app.core.db_types import OracleText, PortableBoolean, PortableDateTime, PortableJSON, primary_key


def utc_now() -> datetime:
    """Return the timestamp used for journal writes."""
    return datetime.now(timezone.utc)


class JournalBook(SQLModel, table=True):
    """One journal for each trip."""

    __tablename__ = "journal_book"

    id: int | None = Field(default=None, sa_column=primary_key("journal_book_seq"))
    trip_id: int = Field(foreign_key="trip_plan.id", unique=True, ondelete="CASCADE")
    title: str = Field(sa_column=Column(OracleText(), nullable=False))
    created_at: datetime = Field(default_factory=utc_now, sa_column=Column(PortableDateTime(), nullable=False))


class JournalEntry(SQLModel, table=True):
    """One independently editable post in a journal."""

    __tablename__ = "journal_entry"

    id: int | None = Field(default=None, sa_column=primary_key("journal_entry_seq"))
    journal_id: int = Field(foreign_key="journal_book.id", index=True, ondelete="CASCADE")
    text: str = Field(sa_column=Column(OracleText(), nullable=False))
    notes: str | None = Field(default=None, sa_column=Column(OracleText(), nullable=True))
    place_name: str | None = Field(default=None, sa_column=Column(OracleText(), nullable=True))
    itinerary_item_id: int | None = None
    photo_paths: list[str] = Field(default_factory=list, sa_column=Column(PortableJSON(), nullable=False))
    is_shared: bool = Field(default=False, sa_column=Column(PortableBoolean(), nullable=False))
    position: int
    created_at: datetime = Field(default_factory=utc_now, sa_column=Column(PortableDateTime(), nullable=False))
    updated_at: datetime = Field(default_factory=utc_now, sa_column=Column(PortableDateTime(), nullable=False))
