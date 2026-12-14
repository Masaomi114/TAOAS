"""Public user contracts; password hashes must never appear here."""

from datetime import datetime
import re

from pydantic import Field, field_validator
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


# Something@something.something, without spaces. This is only a format check:
# no email is sent and the address is not verified.
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
INVALID_EMAIL_MESSAGE = "Enter an email address like name@example.com"


class RegisterRequest(SQLModel):
    """Email and the password the new user chooses on the sign-up page."""

    email: str = Field(min_length=1, max_length=254, examples=["jinleyan@student.usm.my"])
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def email_must_look_like_an_email(cls, value: str) -> str:
        """Only the format is checked; spaces around it are removed."""
        value = value.strip()
        if not EMAIL_PATTERN.fullmatch(value):
            raise ValueError(INVALID_EMAIL_MESSAGE)
        return value
