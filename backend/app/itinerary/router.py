"""HTTP endpoints for the itinerary module."""

from fastapi import APIRouter

from app.itinerary.schemas import PingResponse
from app.itinerary.service import get_ping

router = APIRouter(prefix="/api/itinerary", tags=["itinerary"])


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the itinerary router is available."""
    return get_ping()

