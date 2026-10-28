"""HTTP endpoints for the budget module."""

from fastapi import APIRouter

from app.budget.schemas import PingResponse
from app.budget.service import get_ping

router = APIRouter(prefix="/api/budget", tags=["budget"])


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the budget router is available."""
    return get_ping()

