"""Public user contracts; password hashes must never appear here."""

from datetime import datetime

from sqlmodel import SQLModel


class UserRead(SQLModel):
    """Account details safe to return to API clients and other modules."""

    id: int
    name: str
    email: str
    created_at: datetime
