"""HTTP endpoints for the trips module."""

from fastapi import APIRouter

from app.trips.schemas import PingResponse
from app.trips.service import get_ping

router = APIRouter(prefix="/api/trips", tags=["trips"])


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the trips router is available."""
    return get_ping()

