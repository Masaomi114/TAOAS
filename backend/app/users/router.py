"""HTTP endpoints for the users module."""

from fastapi import APIRouter, Depends

from app.core.auth import get_current_user
from app.users.schemas import UserRead

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("/me", response_model=UserRead)
def read_current_user(current_user: UserRead = Depends(get_current_user)) -> UserRead:
    """Return the authenticated account's public details."""
    return current_user
