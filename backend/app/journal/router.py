"""HTTP endpoints for the journal module."""

from fastapi import APIRouter

from app.journal.schemas import PingResponse
from app.journal.service import get_ping

router = APIRouter(prefix="/api/journal", tags=["journal"])


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the journal router is available."""
    return get_ping()

