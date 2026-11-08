"""Temporary authentication dependency shared by protected endpoints."""

from fastapi import Depends, HTTPException, status
from sqlmodel import Session

from app.core.config import settings
from app.core.db import get_session
from app.users.schemas import UserRead
from app.users.service import get_user


def get_current_user(session: Session = Depends(get_session)) -> UserRead:
    """Return the seeded development user, or reject unauthenticated requests.

    Keep this dependency and its UserRead contract when adding real login so
    endpoints using Depends(get_current_user) do not need to change.
    """
    if not settings.fake_auth:
        # TODO: Add real JWT authentication here later.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = get_user(session, user_id=1)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Development user is missing; restart with FAKE_AUTH=true",
        )
    return user


def require_admin(session: Session = Depends(get_session)) -> UserRead:
    """Return the current user if they may change shared settings (the integration lead).

    While FAKE_AUTH is true, the development user counts as admin. When it is
    false, every request gets 403, because there are no roles yet.
    """
    if not settings.fake_auth:
        # TODO: Real roles (e.g. an "admin" flag on the user) come with real
        # authentication. Until then nobody is admin when FAKE_AUTH is off.
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the integration lead can change data sources.",
        )
    return get_current_user(session)
