"""Public request/response contracts for the trips API."""

from typing import Literal

from sqlmodel import SQLModel


class PingResponse(SQLModel):
    """Describe the module's ping response."""

    module: Literal["trips"] = "trips"
    status: Literal["ok"] = "ok"

