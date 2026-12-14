"""Public user contracts; password hashes must never appear here."""

from datetime import datetime

from pydantic import Field
from sqlmodel import SQLModel


class UserRead(SQLModel):
    """Account details safe to return to API clients and other modules."""

    id: int
    name: str
    email: str
    created_at: datetime


class LoginRequest(SQLModel):
    """Email and password sent by the sign-in page."""

    email: str = Field(min_length=1, max_length=254, examples=["test@taoas.local"])
    password: str = Field(min_length=1, max_length=128)
