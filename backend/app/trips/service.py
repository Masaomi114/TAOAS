"""Business logic for the trips module.

No cross-module service functions are published yet. Document public functions
in the API contract before other modules use them.
"""

from app.trips.schemas import PingResponse


def get_ping() -> PingResponse:
    """Return this module's availability response."""
    return PingResponse()

