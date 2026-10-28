"""Create the FastAPI application and register each module's router."""

from typing import Literal

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.budget.router import router as budget_router
from app.destination.router import router as destination_router
from app.itinerary.router import router as itinerary_router
from app.journal.router import router as journal_router
from app.trips.router import router as trips_router

app = FastAPI(title="TAOAS API", version="0.1.0")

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


class HealthResponse(BaseModel):
    """Response contract for the application-level health check."""

    status: Literal["ok"] = "ok"


@app.get("/health", response_model=HealthResponse, tags=["health"])
def health() -> HealthResponse:
    """Confirm the server is running; this does not check external services."""
    return HealthResponse()
