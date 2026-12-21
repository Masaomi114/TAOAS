"""Persistent journal books and their posts."""

from datetime import datetime, timezone

from sqlalchemy import Column, ForeignKey, LargeBinary
from sqlmodel import Field, SQLModel

from app.core.db_types import OracleText, PortableBoolean, PortableDateTime, PortableJSON, indexed_text, primary_key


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


class JournalPhoto(SQLModel, table=True):
    """One private, display-sized photo owned by a post."""

    __tablename__ = "journal_photo"

    id: str = Field(sa_column=Column(indexed_text(32), primary_key=True))
    entry_id: int = Field(foreign_key="journal_entry.id", ondelete="CASCADE", index=True)
    mime_type: str = Field(sa_column=Column(indexed_text(32), nullable=False))
    contents: bytes = Field(sa_column=Column(LargeBinary(), nullable=False))


class JournalPostShare(SQLModel, table=True):
    """One active snapshot per post."""

    __tablename__ = "journal_post_share"

    code: str = Field(sa_column=Column(indexed_text(43), primary_key=True))
    entry_id: int = Field(foreign_key="journal_entry.id", ondelete="CASCADE", unique=True)
    text: str = Field(sa_column=Column(OracleText(), nullable=False))
    place_name: str | None = Field(default=None, sa_column=Column(OracleText(), nullable=True))


class JournalSharedPhoto(SQLModel, table=True):
    """A photo copy that belongs only to this snapshot."""

    __tablename__ = "journal_shared_photo"

    share_code: str = Field(
        sa_column=Column(indexed_text(43), ForeignKey("journal_post_share.code", ondelete="CASCADE"), primary_key=True),
    )
    position: int = Field(primary_key=True)
    mime_type: str = Field(sa_column=Column(indexed_text(32), nullable=False))
    contents: bytes = Field(sa_column=Column(LargeBinary(), nullable=False))


class JournalMoment(SQLModel, table=True):
    """Presence of this row opts a post into the signed-in feed."""

    __tablename__ = "journal_moment"

    entry_id: int = Field(foreign_key="journal_entry.id", primary_key=True, ondelete="CASCADE")
    author_name: str = Field(sa_column=Column(OracleText(), nullable=False))
    published_at: datetime = Field(default_factory=utc_now, sa_column=Column(PortableDateTime(), nullable=False))


class JournalLike(SQLModel, table=True):
    """One reaction per account, removed when a moment is withdrawn."""

    __tablename__ = "journal_like"

    entry_id: int = Field(foreign_key="journal_moment.entry_id", primary_key=True, ondelete="CASCADE")
    user_id: int = Field(foreign_key="user_account.id", primary_key=True, ondelete="CASCADE")


class JournalPublicMoment(SQLModel, table=True):
    """Only explicitly public posts have a row. Seed metadata is local to the demo."""

    __tablename__ = "journal_public_moment"

    entry_id: int = Field(foreign_key="journal_moment.entry_id", primary_key=True, ondelete="CASCADE")
    sample_topic: str | None = Field(default=None, sa_column=Column(OracleText()))
    photo_credit: str | None = Field(default=None, sa_column=Column(OracleText()))
    source_url: str | None = Field(default=None, sa_column=Column(OracleText()))


class JournalComment(SQLModel, table=True):
    """Responses disappear when the post is withdrawn."""

    __tablename__ = "journal_comment"

    id: int | None = Field(default=None, sa_column=primary_key("journal_comment_seq"))
    entry_id: int = Field(foreign_key="journal_moment.entry_id", index=True, ondelete="CASCADE")
    user_id: int = Field(foreign_key="user_account.id", ondelete="CASCADE")
    author_name: str = Field(sa_column=Column(OracleText(), nullable=False))
    text: str = Field(sa_column=Column(OracleText(), nullable=False))
    created_at: datetime = Field(default_factory=utc_now, sa_column=Column(PortableDateTime(), nullable=False))


class JournalAlbum(SQLModel, table=True):
    """One independently revocable album per journal."""

    __tablename__ = "journal_album"

    code: str = Field(sa_column=Column(indexed_text(43), primary_key=True))
    journal_id: int = Field(foreign_key="journal_book.id", unique=True, ondelete="CASCADE")
    title: str = Field(sa_column=Column(OracleText(), nullable=False))


class JournalAlbumPost(SQLModel, table=True):
    """Only the public fields of the selected post survive in the snapshot."""

    __tablename__ = "journal_album_post"

    entry_id: int = Field(foreign_key="journal_entry.id", primary_key=True, ondelete="CASCADE")
    code: str = Field(sa_column=Column(indexed_text(43), ForeignKey("journal_album.code", ondelete="CASCADE"), nullable=False, index=True))
    position: int
    day: str = Field(sa_column=Column(indexed_text(10), nullable=False))
    place: str | None = Field(default=None, sa_column=Column(OracleText()))
    text: str = Field(sa_column=Column(OracleText(), nullable=False))


class JournalAlbumPhoto(SQLModel, table=True):
    """Independent copies prevent old links from exposing edited photos."""

    __tablename__ = "journal_album_photo"

    entry_id: int = Field(foreign_key="journal_album_post.entry_id", primary_key=True, ondelete="CASCADE")
    position: int = Field(primary_key=True)
    mime_type: str = Field(sa_column=Column(indexed_text(32), nullable=False))
    contents: bytes = Field(sa_column=Column(LargeBinary(), nullable=False))
