"""User operations published in contracts/users.md for shared infrastructure."""

from sqlalchemy import text
from sqlmodel import Session, select

from app.users.dev_accounts import DEV_ACCOUNTS, DEV_PASSWORD, TEST_ACCOUNT
from app.users.models import User
from app.users.schemas import UserRead
from app.users.security import hash_password, verify_password

# Compared against when the email is unknown, so a wrong email takes as long
# as a wrong password and does not reveal which accounts exist.
_UNKNOWN_USER_HASH = hash_password("unknown-user")


def get_user(session: Session, user_id: int) -> UserRead | None:
    """Look up an account by ID without exposing its password hash."""
    user = session.get(User, user_id)
    if user is None:
        return None
    return UserRead.model_validate(user)


def normalize_email(email: str) -> str:
    """Emails are compared without case and surrounding spaces."""
    return email.strip().casefold()


def authenticate(session: Session, email: str, password: str) -> UserRead | None:
    """Return the account when email and password match, otherwise None."""
    user = session.exec(select(User).where(User.email == normalize_email(email))).first()
    if user is None:
        verify_password(password, _UNKNOWN_USER_HASH)
        return None
    if not verify_password(password, user.password_hash):
        return None
    return UserRead.model_validate(user)


def ensure_test_user(session: Session) -> None:
    """Create the fixed development account (ID 1) once, preserving existing data.

    An existing test account without a password gets the development password,
    so it can sign in.
    """
    user = session.get(User, 1)
    if user is not None:
        if user.name != TEST_ACCOUNT.name or user.email != TEST_ACCOUNT.email:
            raise ValueError("FAKE_AUTH requires user ID 1 to be the test account")
        if not user.password_hash:
            user.password_hash = hash_password(DEV_PASSWORD)
            session.add(user)
            session.commit()
        return

    session.add(
        User(
            id=1,
            name=TEST_ACCOUNT.name,
            email=TEST_ACCOUNT.email,
            password_hash=hash_password(DEV_PASSWORD),
        )
    )
    session.commit()
    sync_user_id_sequence(session)


def ensure_dev_accounts(session: Session) -> None:
    """Create every development account in dev_accounts.py that is missing.

    Used at startup only when FAKE_AUTH=true. Existing accounts keep their data;
    one without a password gets the development password.
    """
    ensure_test_user(session)
    for account in DEV_ACCOUNTS:
        if account == TEST_ACCOUNT:
            continue
        email = normalize_email(account.email)
        user = session.exec(select(User).where(User.email == email)).first()
        if user is None:
            session.add(
                User(name=account.name, email=email, password_hash=hash_password(DEV_PASSWORD))
            )
        elif not user.password_hash:
            user.password_hash = hash_password(DEV_PASSWORD)
            session.add(user)
    session.commit()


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
