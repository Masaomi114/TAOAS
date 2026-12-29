"""Travel times between attractions, through app.integrations only.

Two different numbers exist here, on purpose:

- planning_minutes(): a rough straight-line guess used only inside the
  scheduler to decide where activities fit. It is never shown to users.
- RouteLookup.travel(): the route provider's estimate (openrouteservice, or
  the mock provider), shown to users with its source and retrieval time.
  When the provider fails or does not support the travel mode the result is
  "unavailable"; it is never replaced by the straight-line guess.
"""

import math
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from app.integrations.base import ExternalServiceError
from app.integrations.routes import MOCK_SPEEDS_KMH, ROAD_FACTOR, RouteProvider, straight_line_km
from app.itinerary.schemas import AttractionSnapshot

# Planning gap used when the travel mode has no known average speed.
UNKNOWN_PLANNING_MINUTES = 30


@dataclass(frozen=True)
class TravelEstimate:
    """A provider's travel time between two attractions.

    minutes, source and retrieved_at are all None when status is "unavailable".
    """

    status: Literal["available", "unavailable"]
    minutes: int | None
    source: str | None
    retrieved_at: datetime | None


UNAVAILABLE = TravelEstimate(status="unavailable", minutes=None, source=None, retrieved_at=None)


def planning_minutes(start: AttractionSnapshot, end: AttractionSnapshot, mode: str) -> int:
    """A rough travel guess for scheduling only (straight line x road factor / speed)."""
    if start.attraction_id == end.attraction_id:
        return 0
    if start.lat is None or start.lng is None or end.lat is None or end.lng is None:
        return UNKNOWN_PLANNING_MINUTES
    speed = MOCK_SPEEDS_KMH.get(mode)
    if speed is None:
        return UNKNOWN_PLANNING_MINUTES
    distance_km = straight_line_km(start.lat, start.lng, end.lat, end.lng) * ROAD_FACTOR
    return math.ceil(distance_km / speed * 60)


class RouteLookup:
    """Ask the route provider for travel times, remembering each answer.

    One RouteLookup is used per request, so the same pair of attractions is
    never asked for twice in one request.
    """

    def __init__(self, provider: RouteProvider, mode: str) -> None:
        self.provider = provider
        self.mode = mode
        self._answers: dict[
            tuple[str, float | None, float | None, str, float | None, float | None],
            TravelEstimate,
        ] = {}

    def travel(self, start: AttractionSnapshot, end: AttractionSnapshot) -> TravelEstimate:
        """Return the provider's travel estimate from start to end."""
        if start.lat is None or start.lng is None or end.lat is None or end.lng is None:
            return UNAVAILABLE
        key = (
            start.attraction_id,
            start.lat,
            start.lng,
            end.attraction_id,
            end.lat,
            end.lng,
        )
        if key not in self._answers:
            self._answers[key] = self._ask_provider(start, end)
        return self._answers[key]

    def _ask_provider(self, start: AttractionSnapshot, end: AttractionSnapshot) -> TravelEstimate:
        """One provider request; any failure becomes "unavailable"."""
        if start.lat is None or start.lng is None or end.lat is None or end.lng is None:
            return UNAVAILABLE
        try:
            route = self.provider.get_route(start.lat, start.lng, end.lat, end.lng, self.mode)
        except ExternalServiceError:
            return UNAVAILABLE
        if route.route_status != "available" or route.duration_min is None:
            return UNAVAILABLE
        return TravelEstimate(
            status="available",
            minutes=math.ceil(route.duration_min),
            source=route.source,
            retrieved_at=route.retrieved_at,
        )
