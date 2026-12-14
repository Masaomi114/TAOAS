"""HTTP endpoints for the users module: sign in, sign out and the current account."""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlmodel import Session

from app.core.auth import get_current_user
from app.core.db import get_session
from app.users.schemas import LoginRequest, RegisterRequest, UserRead
from app.users.security import (
    SESSION_COOKIE_NAME,
    SESSION_MAX_AGE_SECONDS,
    create_session_token,
)
from app.users.service import EmailAlreadyRegisteredError, authenticate, register_user

router = APIRouter(prefix="/api/users", tags=["users"])

LOGIN_FAILED = "Incorrect email or password."


def set_login_cookie(response: Response, user: UserRead) -> None:
    """Sign the browser in as this user (HttpOnly cookie, 7 days)."""
    response.set_cookie(
        SESSION_COOKIE_NAME,
        create_session_token(user.id),
        max_age=SESSION_MAX_AGE_SECONDS,
        httponly=True,
        samesite="lax",
        path="/",
    )


@router.post("/login", response_model=UserRead)
def login(
    data: LoginRequest, response: Response, session: Session = Depends(get_session)
) -> UserRead:
    """Check email and password, then set the HttpOnly login cookie."""
    user = authenticate(session, data.email, data.password)
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=LOGIN_FAILED)
    set_login_cookie(response, user)
    return user


@router.post("/register", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def register(
    data: RegisterRequest, response: Response, session: Session = Depends(get_session)
) -> UserRead:
    """Create an account with the chosen password and sign it in.

    No email is sent: the address is only checked to look like an email (422).
    An email that already has an account gives 409.
    """
    try:
        user = register_user(session, data.email, data.password)
    except EmailAlreadyRegisteredError as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error))
    set_login_cookie(response, user)
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(response: Response) -> None:
    """Remove the login cookie. Works even when nobody is signed in."""
    response.delete_cookie(SESSION_COOKIE_NAME, path="/", httponly=True, samesite="lax")


@router.get("/me", response_model=UserRead)
def read_current_user(current_user: UserRead = Depends(get_current_user)) -> UserRead:
    """Return the signed-in account's public details."""
    return current_user
