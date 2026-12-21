"""Public request/response contracts for the destination API.

These schemas are the contract with the frontend and the itinerary module.
Changing or removing a field is a breaking change and needs team approval;
adding an optional field is allowed (see AGENTS.md rule 4).
"""

from datetime import date, datetime
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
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



# ---------- POST /consult ----------


class DestinationConsultMessage(BaseModel):
    """One user or assistant message kept in the current browser session."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class DestinationTranslationRequest(BaseModel):
    """Text to translate for display without changing the original analysis input."""

    model_config = ConfigDict(extra="forbid")

    texts: list[str] = Field(min_length=1, max_length=50)
    language: Literal["en", "zh"]

    @field_validator("texts")
    @classmethod
    def validate_texts(cls, values: list[str]) -> list[str]:
        if any(len(value) > 4000 for value in values):
            raise ValueError("each text must be no longer than 4000 characters")
        return values


class DestinationTranslationResponse(BaseModel):
    """Translated display text in the same order as the request."""

    translations: list[str]

    @model_validator(mode="after")
    def validate_translations(self) -> Self:
        if any(len(value) > 4000 for value in self.translations):
            raise ValueError("each translation must be no longer than 4000 characters")
        return self


class DestinationConsultRequest(BaseModel):
    """The current conversation; it is processed without being stored."""

    model_config = ConfigDict(extra="forbid")

    messages: list[DestinationConsultMessage] = Field(min_length=1, max_length=30)
    mode: Literal["conversation", "planning"] = Field(
        default="planning",
        description="Free conversation answers one travel question; planning mode runs goal confirmation and suitability analysis.",
    )
    language: Literal["en", "zh"] | None = Field(
        default=None,
        description="Optional response language. If omitted, the latest user message determines it.",
    )
    nationality_country: str | None = Field(
        default=None,
        max_length=100,
        description="Traveller's nationality country, supplied by the planning form when known.",
    )
    selected_factors: list[Literal["weather", "safety_news"]] = Field(
        default_factory=lambda: ["weather", "safety_news"],
        description="Optional standalone factors to include in the final arithmetic mean.",
    )

    @model_validator(mode="after")
    def last_message_must_be_from_user(self) -> Self:
        """Only answer a new user turn, not a replay ending in an assistant turn."""
        if self.messages[-1].role != "user":
            raise ValueError("the last conversation message must be from the user")
        if len(self.selected_factors) != len(set(self.selected_factors)):
            raise ValueError("selected_factors cannot contain duplicates")
        return self


class DestinationTripInfoDraft(BaseModel):
    """Trip fields explicitly identified in the current conversation."""

    model_config = ConfigDict(extra="forbid")

    nationality_country: str | None = Field(default=None, max_length=100)
    origin: str | None = Field(default=None, max_length=200)
    destination: str | None = Field(default=None, max_length=200)
    start_date: date | None = None
    end_date: date | None = None
    travellers: int | None = Field(default=None, ge=1)
    budget: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    interests: list[str] = Field(default_factory=list, max_length=20)
    request_text: str | None = Field(default=None, max_length=2000)


class DestinationFactorWeights(BaseModel):
    """Locked natural and cultural weights used for every confirmed goal."""

    model_config = ConfigDict(extra="forbid")

    natural: float = Field(ge=0, le=1)
    cultural: float = Field(ge=0, le=1)

    @model_validator(mode="after")
    def check_weights_sum_to_one(self) -> Self:
        """Require one normalized pair of weights."""
        if abs(self.natural + self.cultural - 1) > 0.01:
            raise ValueError("natural and cultural weights must sum to 1")
        return self


class DestinationGoalEvaluation(BaseModel):
    """Model-provided evidence scores for one user goal."""

    model_config = ConfigDict(extra="forbid")

    goal: str = Field(min_length=1, max_length=500)
    status: Literal["scored", "unanalyzable", "unanalyzable_kept"]
    natural_score: float | None = Field(default=None, ge=0, le=100)
    cultural_score: float | None = Field(default=None, ge=0, le=100)
    factor_weights: DestinationFactorWeights | None = None
    explanation: str = Field(min_length=1, max_length=2000)

    @model_validator(mode="after")
    def check_scores_match_status(self) -> Self:
        """Unanalyzable goals must not carry invented numeric scores."""
        scores = (self.natural_score, self.cultural_score)
        if self.status == "scored":
            if any(score is None for score in scores):
                raise ValueError("scored goals require both natural and cultural scores")
            if self.factor_weights is None:
                raise ValueError("scored goals require their own natural/cultural weights")
        elif any(score is not None for score in scores) or self.factor_weights is not None:
            raise ValueError("unanalyzable goals cannot have scores or factor weights")
        return self


class DestinationGoalAnalysis(DestinationGoalEvaluation):
    """One goal's displayed score, calculated by the backend."""

    score: float | None = Field(default=None, ge=0, le=100)


class DestinationFactorEvaluation(BaseModel):
    """A selected standalone weather or current-affairs score."""

    model_config = ConfigDict(extra="forbid")

    name: Literal["weather", "safety_news"]
    status: Literal["available", "unavailable"]
    score: float | None = Field(default=None, ge=0, le=100)
    explanation: str = Field(min_length=1, max_length=2000)
    source: str | None = Field(default=None, max_length=200)
    retrieved_at: datetime | None = None
    is_estimate: bool = False

    @model_validator(mode="after")
    def check_score_matches_status(self) -> Self:
        """Unavailable data must not be represented as a low or high score."""
        if (self.status == "available") != (self.score is not None):
            raise ValueError("factor score must be present only when available")
        return self


class DestinationConsultModelOutput(BaseModel):
    """Validated language-model content before server-side score calculation."""

    model_config = ConfigDict(extra="forbid")

    reply: str = Field(min_length=1, max_length=8000)
    trip_info: DestinationTripInfoDraft
    goal_status: Literal["not_applicable", "needs_clarification", "ready_for_confirmation", "confirmed"] = "not_applicable"
    goals: list[str] = Field(default_factory=list, max_length=20)
    analysis_status: Literal["not_started", "needs_goal_disposition", "complete"] = "not_started"
    goal_analyses: list[DestinationGoalEvaluation] = Field(default_factory=list, max_length=20)
    factor_analyses: list[DestinationFactorEvaluation] = Field(default_factory=list, max_length=2)


class DestinationConsultResponse(BaseModel):
    """A reply, parsed goal confirmation state, and an unpersisted trip draft."""

    model_config = ConfigDict(extra="forbid")

    reply: str = Field(min_length=1, max_length=8000)
    trip_info: DestinationTripInfoDraft
    goal_status: Literal["not_applicable", "needs_clarification", "ready_for_confirmation", "confirmed"] = Field(
        default="not_applicable",
        description="Whether natural-language trip goals need clarification or user confirmation.",
    )
    goals: list[str] = Field(
        default_factory=list,
        max_length=20,
        description="Separate user-stated goals; these are not scored before confirmation.",
    )
    analysis_status: Literal["not_started", "needs_goal_disposition", "complete"] = "not_started"
    goal_analyses: list[DestinationGoalAnalysis] = Field(default_factory=list, max_length=20)
    factor_analyses: list[DestinationFactorEvaluation] = Field(default_factory=list, max_length=2)
    overall_score: float | None = Field(default=None, ge=0, le=100)


class DestinationScoreRecalculationRequest(BaseModel):
    """Recalculate a completed consultation after the user removes low goals."""

    model_config = ConfigDict(extra="forbid")

    goal_analyses: list[DestinationGoalAnalysis] = Field(min_length=1, max_length=20)
    factor_analyses: list[DestinationFactorEvaluation] = Field(default_factory=list, max_length=2)
    excluded_goals: list[str] = Field(min_length=1, max_length=20)

    @model_validator(mode="after")
    def validate_goal_selections(self) -> Self:
        """Require unique, known goals and only resolved analyses."""
        goals = [item.goal for item in self.goal_analyses]
        if len(goals) != len(set(goals)):
            raise ValueError("goal analyses cannot contain duplicates")
        if len(self.excluded_goals) != len(set(self.excluded_goals)):
            raise ValueError("excluded goals cannot contain duplicates")
        if not set(self.excluded_goals).issubset(goals):
            raise ValueError("excluded goals must match an analyzed goal")
        if any(item.status == "unanalyzable" for item in self.goal_analyses):
            raise ValueError("unresolved goals must be dispositioned before recalculation")
        return self


class DestinationScoreRecalculationResponse(BaseModel):
    """The recalculated consultation after the user removes low-scoring goals."""

    model_config = ConfigDict(extra="forbid")

    goals: list[str] = Field(max_length=20)
    goal_analyses: list[DestinationGoalAnalysis] = Field(max_length=20)
    factor_analyses: list[DestinationFactorEvaluation] = Field(max_length=2)
    excluded_goals: list[str] = Field(max_length=20)
    overall_score: float | None = Field(default=None, ge=0, le=100)


class DestinationAlternativePlanRequest(BaseModel):
    """Ask for complete, score-improving plans without changing user goals."""

    model_config = ConfigDict(extra="forbid")

    trip_info: DestinationTripInfoDraft
    goal_analyses: list[DestinationGoalAnalysis] = Field(min_length=1, max_length=20)
    factor_analyses: list[DestinationFactorEvaluation] = Field(default_factory=list, max_length=2)
    allow_destination_changes: bool = False
    focus_goals: list[str] = Field(default_factory=list, max_length=20)
    language: Literal["en", "zh"] | None = None

    @model_validator(mode="after")
    def validate_analysis(self) -> Self:
        goals = [item.goal for item in self.goal_analyses]
        if len(goals) != len(set(goals)):
            raise ValueError("goal analyses cannot contain duplicates")
        if any(item.status == "unanalyzable" for item in self.goal_analyses):
            raise ValueError("unanalyzable goals must be dispositioned before alternatives")
        if len(self.focus_goals) != len(set(self.focus_goals)) or not set(self.focus_goals).issubset(goals):
            raise ValueError("focus_goals must be unique analyzed goals")
        names = [item.name for item in self.factor_analyses]
        if len(names) != len(set(names)):
            raise ValueError("factor analyses cannot contain duplicates")
        return self


class ComparisonGoal(BaseModel):
    """Only component scores and evidence may vary between destinations."""

    model_config = ConfigDict(extra="forbid")
    natural: float = Field(ge=0, le=100)
    cultural: float = Field(ge=0, le=100)
    reason: str = Field(min_length=1, max_length=1000)


class CandidateEvaluation(BaseModel):
    """Untrusted model output keyed by original goal and factor names."""

    model_config = ConfigDict(extra="forbid")
    goals: dict[str, ComparisonGoal]
    factors: list[DestinationFactorEvaluation]


class ComparisonOutput(BaseModel):
    """A null candidate means the model could not evaluate it reliably."""

    model_config = ConfigDict(extra="forbid")
    candidates: dict[str, CandidateEvaluation | None]


class RankedDestination(BaseModel):
    """A strictly better alternative and the evidence behind the difference."""

    destination: str
    score: float = Field(ge=0, le=100)
    goals: list[DestinationGoalAnalysis]
    factors: list[DestinationFactorEvaluation]


class DestinationComparison(BaseModel):
    """A fixed-date comparison against the original consultation."""

    original_score: float | None
    original_score_status: DataStatus
    ranked: list[RankedDestination]
    compared_count: int
    skipped_count: int
    source: str
    retrieved_at: datetime
    is_estimate: bool


class DestinationAlternativeGoalScore(BaseModel):
    """A goal's original and proposed score, calculated by the backend."""

    goal: str
    original_score: float | None = Field(ge=0, le=100)
    proposed_score: float | None = Field(ge=0, le=100)
    change: float | None = None


class DestinationAlternativePlanDraft(BaseModel):
    """Untrusted model proposal; totals are deliberately absent."""

    model_config = ConfigDict(extra="forbid")

    destination: str = Field(min_length=1, max_length=200)
    focus_goal: str = Field(min_length=1, max_length=500)
    start_date: date | None = None
    end_date: date | None = None
    goal_analyses: list[DestinationGoalEvaluation] = Field(min_length=1, max_length=20)
    factor_analyses: list[DestinationFactorEvaluation] = Field(default_factory=list, max_length=2)
    changes: list[str] = Field(min_length=1, max_length=8)
    improvements: list[str] = Field(default_factory=list, max_length=8)
    tradeoffs: list[str] = Field(default_factory=list, max_length=8)


class DestinationAlternativePlanModelOutput(BaseModel):
    """Validated model candidates before server-side score calculation."""

    model_config = ConfigDict(extra="forbid")

    plans: list[DestinationAlternativePlanDraft] = Field(default_factory=list, max_length=40)


class DestinationAlternativePlan(BaseModel):
    """A complete proposal with backend-calculated goal and overall scores."""

    destination: str
    focus_goal: str
    start_date: date | None
    end_date: date | None
    changes: list[str]
    improvements: list[str]
    tradeoffs: list[str]
    goal_score_changes: list[DestinationAlternativeGoalScore]
    goal_analyses: list[DestinationGoalAnalysis] = Field(max_length=20)
    factor_analyses: list[DestinationFactorEvaluation]
    overall_score: float | None = Field(ge=0, le=100)
    overall_score_change: float | None = None


class DestinationAlternativePlanResponse(BaseModel):
    """Better complete plans, or a prompt to widen the search."""

    original_score: float | None = Field(ge=0, le=100)
    plans: list[DestinationAlternativePlan] = Field(max_length=40)
    unresolved_low_score_goals: list[str] = Field(default_factory=list, max_length=20)
    destination_search_available: bool
    message: str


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


# v1 destination snapshot schemas.
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from math import isclose
from typing import Annotated

from pydantic import ConfigDict, FiniteFloat

from app.core.contract_types import PositiveId, UtcDatetime
from app.trips.schemas import TripInputSnapshot


DestinationScore = Annotated[FiniteFloat, Field(ge=0, le=1)]
DestinationText = Annotated[str, Field(min_length=1)]


class DestinationContractModel(BaseModel):
    """Reject misspelled fields in the independently exported target contract."""

    model_config = ConfigDict(extra="forbid")


class AnalysisFactorWeight(DestinationContractModel):
    """A named factor and its original finite input weight."""

    name: DestinationText
    weight: DestinationScore

    @model_validator(mode="after")
    def reject_blank_name(self) -> Self:
        """Whitespace alone does not identify a factor."""
        if not self.name.strip():
            raise ValueError("factor name must not be blank")
        return self


def validate_analysis_weights(factors: list[AnalysisFactorWeight]) -> None:
    """Reject duplicate names and check the decimal weight tolerance."""
    names = [factor.name for factor in factors]
    if len(set(names)) != len(names):
        raise ValueError("factor names must be unique")
    total = sum(Decimal(str(factor.weight)) for factor in factors)
    if abs(total - Decimal("1")) > Decimal("0.01"):
        raise ValueError("factor weights must sum to 1 within 0.01")


class AnalysisCreate(DestinationContractModel):
    """Create one immutable analysis using an authorized trip's current input."""

    trip_id: PositiveId
    factors: list[AnalysisFactorWeight] = Field(min_length=1)

    @model_validator(mode="after")
    def check_weights(self) -> Self:
        """A factor may be unknown, but it cannot be duplicated or nonfinite."""
        validate_analysis_weights(self.factors)
        return self


class AnalysisInputSnapshot(DestinationContractModel):
    """Copy the public trip and user weights needed to explain old results."""

    trip: TripInputSnapshot
    factors: list[AnalysisFactorWeight] = Field(min_length=1)

    @model_validator(mode="after")
    def check_weights(self) -> Self:
        """Saved input follows the same rules as the creation request."""
        validate_analysis_weights(self.factors)
        return self


class AnalysisFactorResult(DestinationContractModel):
    """A nullable factor score with explicit availability and provenance."""

    name: DestinationText
    category: FactorCategory
    weight: DestinationScore
    effective_weight: DestinationScore
    normalized_score: DestinationScore | None
    status: DataStatus
    normalized_score_status: DataStatus
    source: DestinationText | None
    retrieved_at: UtcDatetime | None
    explanation: DestinationText
    is_estimate: Literal[True] = True

    @model_validator(mode="after")
    def check_availability(self) -> Self:
        """Missing scores must not be represented as zero or cited as fetched."""
        if self.status != self.normalized_score_status:
            raise ValueError("factor status fields must agree")
        if self.status == "available":
            if self.normalized_score is None or self.source is None or self.retrieved_at is None:
                raise ValueError("available factors require a score, source and retrieved_at")
        else:
            if self.normalized_score is not None:
                raise ValueError("unavailable factor score must be null")
            if self.source is not None or self.retrieved_at is not None:
                raise ValueError("unavailable factors must not claim retrieved data")
            if self.effective_weight != 0:
                raise ValueError("unavailable factors must have zero effective weight")
        return self


class DestinationWeatherDay(DestinationContractModel):
    """One local calendar date, including dates beyond the forecast horizon."""

    date: date
    condition: DestinationText | None
    condition_status: DataStatus
    temp_min_c: FiniteFloat | None
    temp_min_status: DataStatus
    temp_max_c: FiniteFloat | None
    temp_max_status: DataStatus
    precipitation_mm: Annotated[FiniteFloat, Field(ge=0)] | None
    precipitation_status: DataStatus
    warnings: list[str] | None
    warnings_status: DataStatus
    source: DestinationText | None
    retrieved_at: UtcDatetime | None
    is_estimate: Literal[True] = True

    @model_validator(mode="after")
    def check_weather_values(self) -> Self:
        """Check each indicator independently rather than hiding partial data."""
        pairs = [
            (self.condition, self.condition_status),
            (self.temp_min_c, self.temp_min_status),
            (self.temp_max_c, self.temp_max_status),
            (self.precipitation_mm, self.precipitation_status),
            (self.warnings, self.warnings_status),
        ]
        for value, status in pairs:
            if (value is None) != (status == "unavailable"):
                raise ValueError("weather values must match their availability status")
        if self.temp_min_c is not None and self.temp_max_c is not None:
            if self.temp_min_c > self.temp_max_c:
                raise ValueError("minimum temperature must not exceed maximum temperature")
        if any(status == "available" for _, status in pairs):
            if self.source is None or self.retrieved_at is None:
                raise ValueError("available weather requires source and retrieved_at")
        if (self.source is None) != (self.retrieved_at is None):
            raise ValueError("weather provenance must contain both source and retrieved_at")
        return self


class WeatherCoverage(DestinationContractModel):
    """Show how much of the trip can actually be described by the forecast."""

    total_days: int = Field(ge=1)
    available_days: int = Field(ge=0)
    temperature_days: int = Field(ge=0)
    warning_days: int = Field(ge=0)
    ratio: DestinationScore

    @model_validator(mode="after")
    def check_counts(self) -> Self:
        """Reject a coverage percentage that overstates the available days."""
        if any(count > self.total_days for count in (
            self.available_days, self.temperature_days, self.warning_days
        )):
            raise ValueError("weather coverage counts must not exceed total_days")
        if self.temperature_days > self.available_days:
            raise ValueError("complete temperature days must be available days")
        if not isclose(self.ratio, self.available_days / self.total_days, abs_tol=1e-8):
            raise ValueError("weather coverage ratio must match available_days")
        return self


def validate_weather_days(
    days: list[DestinationWeatherDay],
    start_date: date,
    end_date: date,
    coverage: WeatherCoverage,
) -> None:
    """Require every trip date, including explicit unavailable dates."""
    expected_days = (end_date - start_date).days + 1
    if expected_days <= 0 or len(days) != expected_days:
        raise ValueError("weather must contain exactly one row per trip date")
    for index, day in enumerate(days):
        if day.date != start_date + timedelta(days=index):
            raise ValueError("weather dates must be consecutive and in trip order")
    available_days = sum(
        day.temp_min_c is not None or day.temp_max_c is not None for day in days
    )
    temperature_days = sum(
        day.temp_min_c is not None and day.temp_max_c is not None for day in days
    )
    warning_days = sum(day.warnings_status == "available" for day in days)
    if (
        coverage.total_days != expected_days
        or coverage.available_days != available_days
        or coverage.temperature_days != temperature_days
        or coverage.warning_days != warning_days
    ):
        raise ValueError("weather coverage counts must match the actual daily rows")


class DestinationWeatherSummary(DestinationContractModel):
    """A whole-trip forecast summary that discloses its actual coverage."""

    condition: DestinationText
    temperature_c: FiniteFloat
    warnings: list[str]
    source: DestinationText
    retrieved_at: UtcDatetime
    coverage: WeatherCoverage
    is_estimate: Literal[True] = True


class DestinationNewsItem(DestinationContractModel):
    """A published article; verified means publisher review, not fact checking."""

    title: DestinationText
    url: str | None
    source: DestinationText
    published_at: UtcDatetime
    retrieved_at: UtcDatetime
    relevance: DestinationScore
    verified: bool
    is_estimate: Literal[True] = True

    @model_validator(mode="after")
    def check_link(self) -> Self:
        """Only article web links may be exposed, never local file paths."""
        if self.url is not None and not self.url.startswith(("https://", "http://")):
            raise ValueError("news url must use http or https")
        return self


def rounded_destination_score(value: float) -> float:
    """Round the public score once using a documented decimal half-up rule."""
    return float(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


class AnalysisSnapshot(DestinationContractModel):
    """Destination analysis with immutable inputs and data provenance."""

    analysis_id: PositiveId
    trip_id: PositiveId
    destination: DestinationText
    input_snapshot: AnalysisInputSnapshot
    algorithm_version: DestinationText
    total_score: DestinationScore | None
    total_score_status: DataStatus
    available_weight: DestinationScore
    factors: list[AnalysisFactorResult] = Field(min_length=1)
    weather_summary: DestinationWeatherSummary | None
    weather_summary_status: DataStatus
    weather_days: list[DestinationWeatherDay] = Field(min_length=1)
    weather_coverage: WeatherCoverage
    news: list[DestinationNewsItem]
    news_status: DataStatus
    news_source: DestinationText | None
    news_retrieved_at: UtcDatetime | None
    source: DestinationText
    is_estimate: Literal[True] = True
    analyzed_at: UtcDatetime

    @model_validator(mode="after")
    def check_snapshot(self) -> Self:
        """Cross-check input, available weights, nullable values and daily coverage."""
        trip = self.input_snapshot.trip
        if self.trip_id != trip.id or self.destination != trip.destination:
            raise ValueError("analysis must identify the snapshotted trip and destination")
        inputs = self.input_snapshot.factors
        if len(inputs) != len(self.factors):
            raise ValueError("analysis must return every input factor")
        for original, result in zip(inputs, self.factors):
            if original.name != result.name or original.weight != result.weight:
                raise ValueError("factor results must preserve input names, weights and order")
        total_weight = sum(factor.weight for factor in inputs)
        available_weight = sum(
            factor.weight for factor in self.factors if factor.status == "available"
        )
        if not isclose(self.available_weight, available_weight / total_weight, abs_tol=1e-8):
            raise ValueError("available_weight must match the available input weights")
        for factor in self.factors:
            expected = 0.0
            if available_weight > 0 and factor.status == "available":
                expected = factor.weight / available_weight
            if not isclose(factor.effective_weight, expected, abs_tol=1e-8):
                raise ValueError("effective weights must re-normalize only available factors")
        if available_weight == 0:
            if self.total_score is not None or self.total_score_status != "unavailable":
                raise ValueError("no positive-weight data means an unavailable total score")
        else:
            score = sum(
                factor.effective_weight * factor.normalized_score
                for factor in self.factors if factor.normalized_score is not None
            )
            if self.total_score_status != "available" or self.total_score is None:
                raise ValueError("positive-weight data requires an available total score")
            if not isclose(self.total_score, rounded_destination_score(score), abs_tol=1e-8):
                raise ValueError("total score must match the weighted factor scores")
        validate_weather_days(
            self.weather_days, trip.start_date, trip.end_date, self.weather_coverage
        )
        if (self.weather_summary is None) != (self.weather_summary_status == "unavailable"):
            raise ValueError("weather summary must match its availability status")
        if self.weather_summary is not None:
            if self.weather_summary.coverage != self.weather_coverage:
                raise ValueError("weather summary coverage must match the daily data")
            if self.weather_coverage.temperature_days == 0:
                raise ValueError("weather summary needs at least one complete temperature day")
            daily_temperatures = [
                (day.temp_min_c + day.temp_max_c) / 2
                for day in self.weather_days
                if day.temp_min_c is not None and day.temp_max_c is not None
            ]
            average_temperature = sum(daily_temperatures) / len(daily_temperatures)
            if not isclose(self.weather_summary.temperature_c, average_temperature, abs_tol=1e-6):
                raise ValueError("weather summary temperature must average complete daily values")
        elif self.weather_coverage.temperature_days > 0:
            raise ValueError("complete temperature days require a weather summary")
        if self.news_status == "available":
            if self.news_source is None or self.news_retrieved_at is None:
                raise ValueError("a successful news query requires provenance, even if empty")
        elif self.news or self.news_source is not None or self.news_retrieved_at is not None:
            raise ValueError("an unavailable news query must not claim retrieved articles")
        return self


class AnalysisListItem(DestinationContractModel):
    """Small history row without the user's original request text."""

    analysis_id: PositiveId
    trip_id: PositiveId
    destination: DestinationText
    analyzed_at: UtcDatetime
    algorithm_version: DestinationText
    total_score: DestinationScore | None
    total_score_status: DataStatus
    available_weight: DestinationScore

    @model_validator(mode="after")
    def check_score_status(self) -> Self:
        """History cannot present unavailable data as a zero score."""
        if (self.total_score is None) != (self.total_score_status == "unavailable"):
            raise ValueError("total score must match its availability status")
        if (self.available_weight == 0) != (self.total_score is None):
            raise ValueError("score availability must match positive-weight coverage")
        return self


class AnalysisPage(DestinationContractModel):
    """A stable cursor page of saved analyses, newest first."""

    items: list[AnalysisListItem]
    next_cursor: DestinationText | None
    has_more: bool

    @model_validator(mode="after")
    def check_cursor(self) -> Self:
        """A next cursor exists exactly when another page is available."""
        if self.has_more != (self.next_cursor is not None):
            raise ValueError("has_more must match next_cursor")
        return self


class TripWeatherSnapshot(DestinationContractModel):
    """Expose a saved analysis's complete date range to itinerary planning."""

    trip_id: PositiveId
    analysis_id: PositiveId
    destination: DestinationText
    start_date: date
    end_date: date
    days: list[DestinationWeatherDay] = Field(min_length=1)
    coverage: WeatherCoverage
    analyzed_at: UtcDatetime

    @model_validator(mode="after")
    def check_dates_and_coverage(self) -> Self:
        """Missing forecast dates stay explicit unavailable rows."""
        validate_weather_days(self.days, self.start_date, self.end_date, self.coverage)
        return self


class AlternativeComparisonRequest(DestinationContractModel):
    """Compare the Malaysia catalog against specified or latest saved input."""

    trip_id: PositiveId
    analysis_id: PositiveId | None = None
    limit: int = Field(default=3, ge=1, le=10)


class ComparedAlternative(DestinationContractModel):
    """A comparable candidate scored on exactly the original common factor set."""

    candidate_id: DestinationText
    destination: DestinationText
    total_score: DestinationScore
    reasons: list[str]
    factors: list[AnalysisFactorResult] = Field(min_length=1)
    source: DestinationText
    retrieved_at: UtcDatetime
    is_estimate: Literal[True] = True


class SkippedDestinationCandidate(DestinationContractModel):
    """A candidate without sufficient common data; it never becomes score zero."""

    candidate_id: DestinationText
    destination: DestinationText
    reason: DestinationText
    missing_factors: list[DestinationText] = Field(min_length=1)
    total_score: None
    total_score_status: Literal["unavailable"]


class AlternativeComparisonSnapshot(DestinationContractModel):
    """Saved comparison using a single common factor basis for every candidate."""

    analysis_id: PositiveId
    comparison_id: PositiveId
    compared_at: UtcDatetime
    algorithm_version: DestinationText
    original_score: DestinationScore | None
    original_score_status: DataStatus
    comparison_status: DataStatus
    comparison_factors: list[AnalysisFactorWeight]
    coverage_weight: DestinationScore
    comparable_candidates: int = Field(ge=0)
    better_alternatives: list[ComparedAlternative]
    skipped_candidates: list[SkippedDestinationCandidate]
    candidate_source: DestinationText
    candidate_retrieved_at: UtcDatetime
    warnings: list[str]
    message: DestinationText
    source: DestinationText
    is_estimate: Literal[True] = True

    @model_validator(mode="after")
    def check_comparability(self) -> Self:
        """Reject missing-factor advantages, mixed bases and unsubstantiated rankings."""
        if (self.original_score is None) != (self.original_score_status == "unavailable"):
            raise ValueError("original score must match its status")
        if self.comparison_status != (
            "available" if self.comparable_candidates > 0 else "unavailable"
        ):
            raise ValueError("comparison status must reflect comparable candidates")
        if self.comparable_candidates < len(self.better_alternatives):
            raise ValueError("better candidates cannot exceed comparable candidates")
        if self.original_score is None:
            if self.comparison_factors or self.coverage_weight != 0 or self.comparable_candidates:
                raise ValueError("an unavailable original cannot support a comparison")
        else:
            if not self.comparison_factors or self.coverage_weight <= 0:
                raise ValueError("an available original requires a positive common factor basis")
            validate_analysis_weights(self.comparison_factors)
            if any(factor.weight <= 0 for factor in self.comparison_factors):
                raise ValueError("common comparison factors must have positive weight")
            if not isclose(sum(f.weight for f in self.comparison_factors), 1, abs_tol=1e-8):
                raise ValueError("common comparison weights must sum to one")
        expected_names = [factor.name for factor in self.comparison_factors]
        expected_weights = [factor.weight for factor in self.comparison_factors]
        candidate_ids: list[str] = []
        for candidate in self.better_alternatives:
            candidate_ids.append(candidate.candidate_id)
            if self.original_score is None or candidate.total_score <= self.original_score:
                raise ValueError("returned candidates must score strictly higher than the original")
            if [factor.name for factor in candidate.factors] != expected_names:
                raise ValueError("all compared candidates must use exactly the common factor set")
            for factor, expected in zip(candidate.factors, expected_weights):
                if factor.status != "available":
                    raise ValueError("a candidate missing a common factor must be skipped")
                if not isclose(factor.effective_weight, expected, abs_tol=1e-8):
                    raise ValueError("candidate effective weights must match the common basis")
            score = sum(
                factor.effective_weight * factor.normalized_score
                for factor in candidate.factors if factor.normalized_score is not None
            )
            if not isclose(candidate.total_score, rounded_destination_score(score), abs_tol=1e-8):
                raise ValueError("candidate score must match the common weighted factors")
        if len(candidate_ids) != len(set(candidate_ids)):
            raise ValueError("candidate ids must be unique")
        skipped_ids = [candidate.candidate_id for candidate in self.skipped_candidates]
        if len(skipped_ids) != len(set(skipped_ids)) or set(candidate_ids) & set(skipped_ids):
            raise ValueError("a candidate cannot be both compared and skipped")
        for candidate in self.skipped_candidates:
            if not set(candidate.missing_factors) <= set(expected_names):
                raise ValueError("skipped missing factors must belong to the common basis")
        sorted_candidates = sorted(
            self.better_alternatives,
            key=lambda candidate: (-candidate.total_score, candidate.candidate_id),
        )
        if self.better_alternatives != sorted_candidates:
            raise ValueError("better alternatives must be sorted by score and stable id")
        return self


class AlternativeComparisonPage(DestinationContractModel):
    """A cursor page of saved comparisons belonging to one saved analysis."""

    items: list[AlternativeComparisonSnapshot]
    next_cursor: DestinationText | None
    has_more: bool

    @model_validator(mode="after")
    def check_cursor(self) -> Self:
        """Page metadata cannot disagree about whether another page exists."""
        if self.has_more != (self.next_cursor is not None):
            raise ValueError("has_more must match next_cursor")
        return self


class FactorDefinition(DestinationContractModel):
    """One documented scoring factor; catalog entries do not guarantee data."""

    name: DestinationText
    category: FactorCategory
    description: DestinationText
    default_weight: DestinationScore
    supported: bool


class FactorCatalog(DestinationContractModel):
    """The algorithm version and supported factors offered to the user."""

    algorithm_version: DestinationText
    factors: list[FactorDefinition] = Field(min_length=1)

    @model_validator(mode="after")
    def check_catalog(self) -> Self:
        """Catalog names are unique and default weights form a full choice."""
        names = [factor.name for factor in self.factors]
        if len(names) != len(set(names)):
            raise ValueError("catalog factor names must be unique")
        if not isclose(sum(f.default_weight for f in self.factors), 1, abs_tol=1e-8):
            raise ValueError("default factor weights must sum to one")
        return self


class DestinationSummarySnapshot(DestinationContractModel):
    """Current trip identity plus explicitly matching saved forecast information."""

    trip_id: PositiveId
    destination: DestinationText
    interests: list[str]
    analysis_id: PositiveId
    analyzed_at: UtcDatetime
    is_stale: bool
    weather_matches_current_trip: bool
    weather_summary: DestinationWeatherSummary | None
    weather_summary_status: DataStatus
    weather_coverage: WeatherCoverage | None

    @model_validator(mode="after")
    def check_summary_identity(self) -> Self:
        """Old destination weather must never be presented as the current place."""
        if (self.weather_summary is None) != (self.weather_summary_status == "unavailable"):
            raise ValueError("weather summary must match its availability status")
        if self.weather_matches_current_trip != (self.weather_coverage is not None):
            raise ValueError("weather coverage must identify matching current trip weather only")
        if self.weather_summary is not None:
            if not self.weather_matches_current_trip:
                raise ValueError("summary weather must belong to the current trip inputs")
            if self.weather_summary.coverage != self.weather_coverage:
                raise ValueError("summary weather coverage must match its source snapshot")
        return self
