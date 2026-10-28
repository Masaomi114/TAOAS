"""Public request/response contracts for the journal API."""

from typing import Literal

from sqlmodel import SQLModel


class PingResponse(SQLModel):
    """Describe the module's ping response."""

    module: Literal["journal"] = "journal"
    status: Literal["ok"] = "ok"

