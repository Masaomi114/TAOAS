"""Public request/response contracts for the destination API.

These schemas are the contract with the frontend and the itinerary module.
Changing or removing a field is a breaking change and needs team approval;
adding an optional field is allowed (see AGENTS.md rule 4).
"""

from datetime import datetime
from typing import Literal, Self

from pydantic import BaseModel, Field, model_validator
from sqlmodel import SQLModel

# Allowed difference between the sum of the weights and 1.
WEIGHT_SUM_TOLERANCE = 0.01

FactorCategory = Literal["natural", "cultural", "weather", "news", "other"]
DataStatus = Literal["available", "unavailable"]

# Example objects reused in the OpenAPI documentation below.
SUGGESTED_FACTOR_EXAMPLE = {
    "name": "natural_attractions",
    "category": "natural",
    "suggested_weight": 0.4,
    "matched_keywords": ["nature", "hiking"],
}
FACTOR_RESULT_EXAMPLES = [
    {
        "name": "natural_attractions",
        "weight": 0.6,
        "normalized_score": 0.82,
        "status": "available",
        "source": "OpenStreetMap",
        "retrieved_at": "2026-10-29T08:00:00Z",
        "explanation": "Many parks and hiking trails within 20 km.",
    },
    {
        "name": "safety_news",
        "weight": 0.4,
        "normalized_score": None,
        "status": "unavailable",
        "source": None,
        "retrieved_at": None,
        "explanation": "No news source could be reached.",
    },
]
WEATHER_EXAMPLE = {
    "condition": "Partly cloudy",
    "temperature_c": 31.0,
    "warnings": ["Thunderstorms possible in the afternoon"],
    "source": "MET Malaysia",
    "retrieved_at": "2026-10-29T08:00:00Z",
}
NEWS_EXAMPLE = {
    "title": "Penang Hill funicular reopens after maintenance",
    "source": "The Star",
    "published_at": "2026-10-27T10:30:00Z",
    "relevance": 0.8,
    "verified": True,
}
ALTERNATIVE_EXAMPLE = {
    "destination": "Langkawi",
    "total_score": 0.81,
    "reasons": ["More nature attractions", "Less rain expected"],
}


class PingResponse(SQLModel):
    """Describe the module's ping response."""

    module: Literal["destination"] = "destination"
    status: Literal["ok"] = "ok"


# ---------- POST /suggest-weights ----------


class SuggestWeightsRequest(BaseModel):
    """The user's free-text travel request to turn into factor weights."""

    request_text: str = Field(
        min_length=1,
        description="What the traveller wants, in their own words.",
        examples=["I love nature and hiking, and I want to avoid heavy rain."],
    )


class SuggestedFactor(BaseModel):
    """One factor the user may want to score destinations on."""

    name: str = Field(
        description="Factor name; send it back unchanged to /analyze.",
        examples=["natural_attractions"],
    )
    category: FactorCategory = Field(
        description="Which kind of data the factor is based on.",
        examples=["natural"],
    )
    suggested_weight: float = Field(
        ge=0,
        le=1,
        description="Suggested weight between 0 and 1. All weights sum to 1. "
        "This is only a suggestion; the user may change it.",
        examples=[0.4],
    )
    matched_keywords: list[str] = Field(
        description="Words from request_text that led to this suggestion; "
        "may be empty.",
        examples=[["nature", "hiking"]],
    )


class SuggestWeightsResponse(BaseModel):
    """Suggested factors whose weights sum to 1."""

    factors: list[SuggestedFactor] = Field(
        description="Suggested factors; suggested_weight values sum to 1.",
        examples=[[SUGGESTED_FACTOR_EXAMPLE]],
    )


# ---------- POST /analyze ----------


class FactorWeight(BaseModel):
    """A factor the user wants to use, with the weight they chose."""

    name: str = Field(
        min_length=1,
        description="Factor name, usually taken from /suggest-weights.",
        examples=["natural_attractions"],
    )
    weight: float = Field(
        ge=0,
        le=1,
        description="Weight between 0 and 1. All weights must sum to 1 "
        "(tolerance 0.01).",
        examples=[0.4],
    )


class AnalyzeRequest(BaseModel):
    """Score the trip's destination using the chosen factor weights."""

    trip_id: int = Field(description="ID of the trip to analyse.", examples=[1])
    factors: list[FactorWeight] = Field(
        min_length=1,
        description="Factors and weights; weights must not be negative and "
        "must sum to 1 (tolerance 0.01), otherwise the API returns 422.",
        examples=[
            [
                {"name": "natural_attractions", "weight": 0.6},
                {"name": "safety_news", "weight": 0.4},
            ]
        ],
    )

    @model_validator(mode="after")
    def check_weights_sum_to_one(self) -> Self:
        """Reject weights that do not add up to 1."""
        total = sum(factor.weight for factor in self.factors)
        if abs(total - 1) > WEIGHT_SUM_TOLERANCE:
            raise ValueError(f"factor weights must sum to 1, got {total:.2f}")
        return self


class FactorResult(BaseModel):
    """How the destination scored on one factor."""

    name: str = Field(description="Factor name.", examples=["natural_attractions"])
    weight: float = Field(
        description="The weight the user sent for this factor.", examples=[0.4]
    )
    normalized_score: float | None = Field(
        ge=0,
        le=1,
        description="Score between 0 (bad) and 1 (good); null when no data "
        "is available.",
        examples=[0.82, None],
    )
    status: DataStatus = Field(
        description='"unavailable" when the data could not be retrieved; '
        "normalized_score is then null.",
        examples=["available", "unavailable"],
    )
    source: str | None = Field(
        description="Where the data came from; null when unavailable.",
        examples=["OpenStreetMap", None],
    )
    retrieved_at: datetime | None = Field(
        description="When the data was retrieved; null when unavailable.",
        examples=["2026-10-29T08:00:00Z", None],
    )
    explanation: str = Field(
        description="Short human-readable reason for the score.",
        examples=["Many parks and hiking trails within 20 km."],
    )


class WeatherSummary(BaseModel):
    """Expected weather at the destination during the trip.

    When no forecast can be retrieved, the whole weather_summary is null and
    the sibling field weather_summary_status is "unavailable".
    """

    condition: str = Field(
        description="Short description of the weather.", examples=["Partly cloudy"]
    )
    temperature_c: float = Field(
        description="Average temperature in °C.", examples=[31.0]
    )
    warnings: list[str] = Field(
        description="Official weather warnings; empty when there are none.",
        examples=[["Thunderstorms possible in the afternoon"]],
    )
    source: str = Field(description="Weather data provider.", examples=["MET Malaysia"])
    retrieved_at: datetime = Field(
        description="When the forecast was retrieved.",
        examples=["2026-10-29T08:00:00Z"],
    )


class NewsItem(BaseModel):
    """A news article relevant to travelling to the destination."""

    title: str = Field(
        description="Article headline.",
        examples=["Penang Hill funicular reopens after maintenance"],
    )
    source: str = Field(description="Publisher of the article.", examples=["The Star"])
    published_at: datetime = Field(
        description="When the article was published.",
        examples=["2026-10-27T10:30:00Z"],
    )
    relevance: float = Field(
        ge=0,
        le=1,
        description="How relevant the article is to this trip, 0 to 1.",
        examples=[0.8],
    )
    verified: bool = Field(
        description="True if the source is a trusted, verified publisher.",
        examples=[True],
    )


class AnalyzeResponse(BaseModel):
    """Overall score for the trip's destination and the data behind it."""

    trip_id: int = Field(description="ID of the analysed trip.", examples=[1])
    destination: str = Field(
        description="Destination taken from the trip.", examples=["Penang"]
    )
    total_score: float | None = Field(
        ge=0,
        le=1,
        description="Weighted score between 0 and 1, calculated only from "
        "factors whose status is available (their weights are re-scaled to "
        "sum to 1). Null when no factor is available.",
        examples=[0.74],
    )
    factors: list[FactorResult] = Field(
        description="One result per requested factor, in request order.",
        examples=[FACTOR_RESULT_EXAMPLES],
    )
    weather_summary: WeatherSummary | None = Field(
        description="Expected weather; null when unavailable "
        "(see weather_summary_status).",
        examples=[WEATHER_EXAMPLE, None],
    )
    weather_summary_status: DataStatus = Field(
        description='"unavailable" when no forecast could be retrieved; '
        "weather_summary is then null.",
        examples=["available", "unavailable"],
    )
    news: list[NewsItem] = Field(
        description="Recent news about the destination; may be empty.",
        examples=[[NEWS_EXAMPLE]],
    )
    analyzed_at: datetime = Field(
        description="When the analysis was made.", examples=["2026-10-29T08:00:00Z"]
    )


# ---------- POST /alternatives ----------


class AlternativesRequest(BaseModel):
    """Ask for destinations that score better than the trip's destination."""

    trip_id: int = Field(description="ID of the trip.", examples=[1])


class AlternativeDestination(BaseModel):
    """A destination that scores higher than the trip's destination."""

    destination: str = Field(description="Destination name.", examples=["Langkawi"])
    total_score: float = Field(
        ge=0, le=1, description="Score between 0 and 1.", examples=[0.81]
    )
    reasons: list[str] = Field(
        description="Why this destination scores higher.",
        examples=[["More nature attractions", "Less rain expected"]],
    )


class AlternativesResponse(BaseModel):
    """Better destinations, best first."""

    original_score: float | None = Field(
        ge=0,
        le=1,
        description="Score of the trip's own destination; null when it "
        "could not be scored (the list is then empty).",
        examples=[0.68],
    )
    better_alternatives: list[AlternativeDestination] = Field(
        description="Only destinations with total_score higher than "
        "original_score, sorted by total_score from highest to lowest. "
        "Empty when none is better.",
        examples=[[ALTERNATIVE_EXAMPLE], []],
    )
    message: str = Field(
        description='Summary for the user; "No better alternative found" '
        "when the list is empty.",
        examples=["Found 2 destinations that score higher.", "No better alternative found"],
    )


# ---------- GET /{trip_id}/summary ----------


class DestinationSummary(BaseModel):
    """Short destination summary used by the itinerary module."""

    trip_id: int = Field(description="ID of the trip.", examples=[1])
    destination: str = Field(
        description="Destination taken from the trip.", examples=["Penang"]
    )
    interests: list[str] = Field(
        description="Interests taken from the trip.",
        examples=[["nature", "local markets"]],
    )
    weather_summary: WeatherSummary | None = Field(
        description="Expected weather; null when unavailable "
        "(see weather_summary_status).",
        examples=[WEATHER_EXAMPLE, None],
    )
    weather_summary_status: DataStatus = Field(
        description='"unavailable" when no forecast could be retrieved; '
        "weather_summary is then null.",
        examples=["available", "unavailable"],
    )
