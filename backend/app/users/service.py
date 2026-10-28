"""User operations published in contracts/users.md for shared infrastructure."""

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
