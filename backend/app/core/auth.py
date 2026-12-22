"""Authentication dependencies shared by protected endpoints.

Users sign in with POST /api/users/login, which sets an HttpOnly cookie
(see app/users/security.py). Every protected endpoint uses
Depends(get_current_user) and so only ever sees the signed-in user's ID;
modules use that ID to return only that user's own data.
"""

from fastapi import Cookie, Depends, HTTPException, status
from sqlmodel import Session

from app.core.config import settings
from app.core.db import get_session
from app.users.schemas import UserRead
from app.users.security import SESSION_COOKIE_NAME, read_session_token
from app.users.service import get_user


def optional_user(
    session: Session = Depends(get_session),
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
) -> UserRead | None:
    """Return the account when a valid session is present."""
    user_id = read_session_token(session_token)
    return get_user(session, user_id) if user_id is not None else None


def get_current_user(user: UserRead | None = Depends(optional_user)) -> UserRead:
    """Return the signed-in user, or reject the request with 401."""
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not signed in",
        )
    return user


def admin_emails() -> set[str]:
    """Emails allowed to change shared settings, from ADMIN_EMAILS."""
    return {
        email.strip().casefold() for email in settings.admin_emails.split(",") if email.strip()
    }


def require_admin(current_user: UserRead = Depends(get_current_user)) -> UserRead:
    """Return the signed-in user if they may change shared settings (the integration lead).

    Only accounts listed in ADMIN_EMAILS are admins; everyone else gets 403.
    """
    if current_user.email.casefold() not in admin_emails():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the integration lead can change data sources.",
        )
    return current_user
