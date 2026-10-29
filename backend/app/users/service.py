"""User operations published in contracts/users.md for shared infrastructure."""

from sqlalchemy import text
from sqlmodel import Session

from app.users.models import User
from app.users.schemas import UserRead


def get_user(session: Session, user_id: int) -> UserRead | None:
    """Look up an account by ID without exposing its password hash."""
    user = session.get(User, user_id)
    if user is None:
        return None
    return UserRead.model_validate(user)


def ensure_test_user(session: Session) -> None:
    """Create the fixed development account once, preserving existing data."""
    user = session.get(User, 1)
    if user is not None:
        if user.name != "Test User" or user.email != "test@taoas.local":
            raise ValueError("FAKE_AUTH requires user ID 1 to be the test account")
        return

    session.add(User(id=1, name="Test User", email="test@taoas.local"))
    session.commit()
    sync_user_id_sequence(session)


def sync_user_id_sequence(session: Session) -> None:
    """Move PostgreSQL's ID counter past rows inserted with an explicit ID.

    PostgreSQL does not advance its ID sequence when a row is inserted with
    id=1, so the next new account would also get ID 1 and fail. SQLite always
    picks the next free ID, so it needs nothing.
    """
    if session.get_bind().dialect.name != "postgresql":
        return
    session.connection().execute(
        text(
            "SELECT setval(pg_get_serial_sequence('user_account', 'id'), "
            "(SELECT MAX(id) FROM user_account))"
        )
    )
    session.commit()
