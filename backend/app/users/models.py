"""Database tables owned by the users module."""

from datetime import datetime, timezone

from sqlalchemy import Column
from sqlmodel import Field, SQLModel

from app.core.db_types import OracleText, PortableDateTime, indexed_text, primary_key


def utc_now() -> datetime:
    """Return the current UTC time for newly created accounts."""
    return datetime.now(timezone.utc)


class User(SQLModel, table=True):
    """Store an account, including an optional future login password hash."""

    __tablename__ = "user_account"

    id: int | None = Field(default=None, sa_column=primary_key("user_account_seq", start=2))
    name: str = Field(sa_column=Column(OracleText(), nullable=False))
    email: str = Field(sa_column=Column(indexed_text(1000), unique=True, nullable=False))
    password_hash: str | None = Field(default=None, sa_column=Column(OracleText(), nullable=True))
    created_at: datetime = Field(default_factory=utc_now, sa_column=Column(PortableDateTime(), nullable=False))
