"""Public request/response contracts for the destination API."""

from typing import Literal

from sqlmodel import SQLModel


class PingResponse(SQLModel):
    """Describe the module's ping response."""

    module: Literal["destination"] = "destination"
    status: Literal["ok"] = "ok"

