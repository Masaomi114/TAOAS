"""HTTP endpoints for the destination module."""

from fastapi import APIRouter

from app.destination.schemas import PingResponse
from app.destination.service import get_ping

router = APIRouter(prefix="/api/destination", tags=["destination"])


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the destination router is available."""
    return get_ping()

