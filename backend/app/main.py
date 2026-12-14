"""Create the FastAPI application and register each module's router."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlmodel import Session

from app import __version__
from app.budget.router import router as budget_router
from app.core import db
from app.core.config import settings
from app.core.frontend import mount_frontend
from app.datasources.router import router as datasources_router
from app.datasources.router import validation_error_handler
from app.destination.router import router as destination_router
from app.itinerary.router import router as itinerary_router
from app.journal.router import router as journal_router
from app.trips.router import router as trips_router
from app.users.router import router as users_router
from app.users.service import ensure_builtin_accounts


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Prepare the database and the team and demo accounts before accepting requests.

    SQLite/PostgreSQL tables are created if needed; Oracle must already be
    migrated to head. Missing team and demo accounts (app/users/builtin_accounts.py)
    are created on every start; existing accounts are never changed.
    """
    db.create_db_and_tables()
    with Session(db.engine) as session:
        ensure_builtin_accounts(session)
    yield


app = FastAPI(title="TAOAS API", version=__version__, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(trips_router)
app.include_router(destination_router)
app.include_router(budget_router)
app.include_router(itinerary_router)
app.include_router(journal_router)
app.include_router(users_router)
app.include_router(datasources_router)

# Keeps API keys out of 422 error messages on /api/datasources (see the handler).
app.add_exception_handler(RequestValidationError, validation_error_handler)


class HealthResponse(BaseModel):
    """Response contract for the application-level health check."""

    status: Literal["ok"] = "ok"
    # The backend release version, e.g. "0.1.0-ea" (see app/__init__.py).
    version: str = __version__


@app.get("/health", response_model=HealthResponse, tags=["health"])
def health() -> HealthResponse:
    """Confirm the server is running; this does not check external services."""
    return HealthResponse()


# Production mode only (the Windows app): serve the built frontend at "/".
# Registered last so /api, /docs and /health always win. In development
# FRONTEND_DIST_DIR is not set and nothing changes.
if settings.frontend_dist_dir:
    mount_frontend(app, settings.frontend_dist_dir)
