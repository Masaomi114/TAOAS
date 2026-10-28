"""Business logic for the itinerary module.

No cross-module service functions are published yet. Document public functions
in the API contract before other modules use them.
"""

from app.itinerary.schemas import PingResponse


def get_ping() -> PingResponse:
    """Return this module's availability response."""
    return PingResponse()

