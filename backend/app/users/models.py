"""Database tables owned by the users module."""

from datetime import datetime, timezone

from sqlmodel import Field, SQLModel


def utc_now() -> datetime:
    """Return the current UTC time for newly created accounts."""
    return datetime.now(timezone.utc)


class User(SQLModel, table=True):
    """Store an account, including an optional future login password hash."""

    __tablename__ = "user_account"

    id: int | None = Field(default=None, primary_key=True)
    name: str
    email: str = Field(unique=True)
    password_hash: str | None = None
    created_at: datetime = Field(default_factory=utc_now)
