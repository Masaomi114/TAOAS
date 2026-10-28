"""Public request/response contracts for the budget API."""

from typing import Literal

from sqlmodel import SQLModel


class PingResponse(SQLModel):
    """Describe the module's ping response."""

    module: Literal["budget"] = "budget"
    status: Literal["ok"] = "ok"

