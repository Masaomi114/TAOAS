"""Business logic for the destination module.

The router looks up the trip with app.trips.service.get_trip_for_user and
passes it in. Functions also receive the database session so the real
implementation can store results; the stubs never use it.

Functions marked "# STUB: replace with real implementation" return realistic
example data. Replace their bodies with real logic, but keep their names,
parameters, and return types so the router and contract tests keep working.

Public function for other modules (documented in contracts/destination.md):
get_destination_summary().
"""

from datetime import datetime, timezone

from sqlmodel import Session

from app.destination.schemas import (
    AlternativeDestination,
    AlternativesResponse,
    AnalyzeRequest,
    AnalyzeResponse,
    DataStatus,
    DestinationSummary,
    FactorResult,
    FactorWeight,
    NewsItem,
    PingResponse,
    SuggestedFactor,
    SuggestWeightsResponse,
    WeatherSummary,
)
from app.trips.schemas import TripRead

NO_BETTER_ALTERNATIVE_MESSAGE = "No better alternative found"

# Example source name, so nobody mistakes stub data for real data.
STUB_SOURCE = "Example data (stub)"

# Example factors offered by /suggest-weights: name, category, and keywords
# that make the factor more important.
EXAMPLE_FACTORS: list[tuple[str, str, list[str]]] = [
    ("natural_attractions", "natural", ["nature", "hiking", "beach", "park", "island"]),
    ("cultural_sites", "cultural", ["culture", "history", "museum", "temple", "food"]),
    ("weather", "weather", ["weather", "rain", "sunny", "hot", "cool"]),
    ("safety_news", "news", ["safe", "safety", "news", "crowd"]),
]

# Example scores per factor name. None means "no data source yet".
EXAMPLE_SCORES: dict[str, float | None] = {
    "natural_attractions": 0.82,
    "cultural_sites": 0.74,
    "weather": 0.65,
    "safety_news": None,
}


def utc_now() -> datetime:
    """Return the current UTC time."""
    return datetime.now(timezone.utc)


def status_of(value: object) -> DataStatus:
    """Return "unavailable" for a missing (None) value, otherwise "available"."""
    return "unavailable" if value is None else "available"


def get_ping() -> PingResponse:
    """Return this module's availability response."""
    return PingResponse()


def suggest_weights(request_text: str) -> SuggestWeightsResponse:
    """Suggest factors and weights that sum to 1 from the user's request.

    # STUB: replace with real implementation
    The stub counts simple keyword matches; each factor gets weight
    proportional to 1 + its number of matches.
    """
    words = request_text.lower()
    matches: list[list[str]] = []
    for _name, _category, keywords in EXAMPLE_FACTORS:
        matches.append([keyword for keyword in keywords if keyword in words])

    raw_weights = [1 + len(found) for found in matches]
    total = sum(raw_weights)
    weights = [round(raw / total, 2) for raw in raw_weights]
    # Rounding can leave a tiny remainder; add it to the last factor so the
    # weights sum to exactly 1.
    weights[-1] = round(1 - sum(weights[:-1]), 2)

    factors = []
    for (name, category, _keywords), weight, found in zip(
        EXAMPLE_FACTORS, weights, matches
    ):
        factors.append(
            SuggestedFactor(
                name=name,
                category=category,
                suggested_weight=weight,
                matched_keywords=found,
            )
        )
    return SuggestWeightsResponse(factors=factors)


def calculate_total_score(factors: list[FactorResult]) -> float | None:
    """Combine factor scores, ignoring factors without data.

    Missing data is never treated as good or bad (AGENTS.md rule 5): the
    weights of the available factors are re-scaled so they sum to 1.
    Returns None when no factor has data.
    """
    available = [factor for factor in factors if factor.normalized_score is not None]
    available_weight = sum(factor.weight for factor in available)
    if not available or available_weight == 0:
        return None
    weighted_sum = sum(factor.weight * factor.normalized_score for factor in available)
    return round(weighted_sum / available_weight, 2)


def _score_factor(factor: FactorWeight, destination: str) -> FactorResult:
    """Return an example score for one factor.

    # STUB: replace with real implementation
    """
    score = EXAMPLE_SCORES.get(factor.name)
    if score is None:
        return FactorResult(
            name=factor.name,
            weight=factor.weight,
            normalized_score=None,
            status="unavailable",
            source=None,
            retrieved_at=None,
            explanation=f"No data source is connected for '{factor.name}' yet.",
        )
    return FactorResult(
        name=factor.name,
        weight=factor.weight,
        normalized_score=score,
        status="available",
        source=STUB_SOURCE,
        retrieved_at=utc_now(),
        explanation=f"Example score for {factor.name} in {destination}.",
    )


def _get_weather_summary(trip: TripRead) -> WeatherSummary | None:
    """Return example weather for the trip's destination.

    Returns None when no forecast can be retrieved.
    # STUB: replace with real implementation
    """
    return WeatherSummary(
        condition="Partly cloudy",
        temperature_c=31.0,
        warnings=["Thunderstorms possible in the afternoon"],
        source=STUB_SOURCE,
        retrieved_at=utc_now(),
    )


def _get_news(trip: TripRead) -> list[NewsItem]:
    """Return example news for the trip's destination.

    # STUB: replace with real implementation
    """
    return [
        NewsItem(
            title=f"Visitor numbers rise in {trip.destination} ahead of school holidays",
            source=STUB_SOURCE,
            published_at=datetime(2026, 10, 27, 10, 30, tzinfo=timezone.utc),
            relevance=0.7,
            verified=False,
        )
    ]


def analyze(session: Session, trip: TripRead, data: AnalyzeRequest) -> AnalyzeResponse:
    """Score the trip's destination with the user's factor weights.

    # STUB: replace with real implementation
    Factor scores, weather, and news are examples; the total score uses the
    real calculate_total_score() rule.
    """
    factors = [_score_factor(factor, trip.destination) for factor in data.factors]
    weather = _get_weather_summary(trip)
    return AnalyzeResponse(
        trip_id=trip.id,
        destination=trip.destination,
        total_score=calculate_total_score(factors),
        factors=factors,
        weather_summary=weather,
        weather_summary_status=status_of(weather),
        news=_get_news(trip),
        analyzed_at=utc_now(),
    )


def build_alternatives_response(
    original_score: float | None, candidates: list[AlternativeDestination]
) -> AlternativesResponse:
    """Keep only candidates that score higher than the original, best first."""
    if original_score is None:
        return AlternativesResponse(
            original_score=None,
            better_alternatives=[],
            message="The current destination could not be scored, "
            "so no alternatives can be compared.",
        )

    better = [c for c in candidates if c.total_score > original_score]
    better.sort(key=lambda candidate: candidate.total_score, reverse=True)
    if not better:
        message = NO_BETTER_ALTERNATIVE_MESSAGE
    else:
        message = f"Found {len(better)} destination(s) that score higher."
    return AlternativesResponse(
        original_score=original_score, better_alternatives=better, message=message
    )


def find_alternatives(session: Session, trip: TripRead) -> AlternativesResponse:
    """Suggest destinations that score higher than the trip's destination.

    # STUB: replace with real implementation
    The original score and candidates are examples; filtering and sorting
    use the real build_alternatives_response() rule.
    """
    candidates = [
        AlternativeDestination(
            destination="Ipoh",
            total_score=0.71,
            reasons=["Many heritage sites", "Lower accommodation prices"],
        ),
        AlternativeDestination(
            destination="Langkawi",
            total_score=0.81,
            reasons=["More nature attractions", "Less rain expected"],
        ),
        AlternativeDestination(
            destination="Melaka",
            total_score=0.55,
            reasons=["Rich cultural history"],
        ),
    ]
    candidates = [c for c in candidates if c.destination != trip.destination]
    return build_alternatives_response(0.68, candidates)


def get_destination_summary(session: Session, trip: TripRead) -> DestinationSummary:
    """Return the destination, interests, and weather for one trip.

    Other modules may call this function with a trip they already looked up
    through app.trips.service.get_trip_for_user().
    # STUB: replace with real implementation (the weather part)
    """
    weather = _get_weather_summary(trip)
    return DestinationSummary(
        trip_id=trip.id,
        destination=trip.destination,
        interests=trip.interests,
        weather_summary=weather,
        weather_summary_status=status_of(weather),
    )
