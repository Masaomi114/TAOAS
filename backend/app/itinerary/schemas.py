"""Public request/response contracts for the itinerary API."""

from typing import Literal

from sqlmodel import SQLModel


class PingResponse(SQLModel):
    """Describe the module's ping response."""

    module: Literal["itinerary"] = "itinerary"
    status: Literal["ok"] = "ok"

