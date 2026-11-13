"""Target contract invariants that prevent misleading destination decisions."""

from copy import deepcopy
from typing import Any

import pytest
from pydantic import ValidationError

from app.destination.schemas import (
    AnalysisCreate,
    AnalysisSnapshot,
    AlternativeComparisonSnapshot,
    DestinationSummarySnapshot,
    DestinationWeatherDay,
    FactorCatalog,
    TripWeatherSnapshot,
)


STAMP = "2026-11-09T02:00:00Z"


def unavailable_day(day: str = "2026-12-20") -> dict[str, Any]:
    """A date outside the forecast horizon is present, without invented values."""
    return {
        "date": day,
        "condition": None,
        "condition_status": "unavailable",
        "temp_min_c": None,
        "temp_min_status": "unavailable",
        "temp_max_c": None,
        "temp_max_status": "unavailable",
        "precipitation_mm": None,
        "precipitation_status": "unavailable",
        "warnings": None,
        "warnings_status": "unavailable",
        "source": None,
        "retrieved_at": None,
        "is_estimate": True,
    }


def factor_result(
    name: str,
    weight: float,
    score: float | None = None,
    effective_weight: float = 0,
) -> dict[str, Any]:
    """Use different shapes for known zero scores and missing scores."""
    available = score is not None
    return {
        "name": name,
        "category": "natural" if name == "natural_attractions" else "news",
        "weight": weight,
        "effective_weight": effective_weight,
        "normalized_score": score,
        "status": "available" if available else "unavailable",
        "normalized_score_status": "available" if available else "unavailable",
        "source": "Reviewed catalog v1" if available else None,
        "retrieved_at": STAMP if available else None,
        "explanation": "Scored from cited data." if available else "Data unavailable.",
        "is_estimate": True,
    }


def snapshot_data() -> dict[str, Any]:
    """A complete saved analysis with no usable external data."""
    return {
        "analysis_id": 71,
        "trip_id": 12,
        "destination": "Penang",
        "input_snapshot": {
            "trip": {
                "id": 12,
                "origin": "Kuala Lumpur",
                "destination": "Penang",
                "start_date": "2026-12-20",
                "end_date": "2026-12-20",
                "travellers": 2,
                "budget": 1500,
                "currency": "MYR",
                "interests": ["nature"],
                "request_text": None,
                "timezone": "Asia/Kuala_Lumpur",
                "updated_at": STAMP,
            },
            "factors": [
                {"name": "natural_attractions", "weight": 0.6},
                {"name": "safety_news", "weight": 0.4},
            ],
        },
        "algorithm_version": "weighted-v1",
        "total_score": None,
        "total_score_status": "unavailable",
        "available_weight": 0,
        "factors": [
            factor_result("natural_attractions", 0.6),
            factor_result("safety_news", 0.4),
        ],
        "weather_summary": None,
        "weather_summary_status": "unavailable",
        "weather_days": [unavailable_day()],
        "weather_coverage": {
            "total_days": 1,
            "available_days": 0,
            "temperature_days": 0,
            "warning_days": 0,
            "ratio": 0,
        },
        "news": [],
        "news_status": "unavailable",
        "news_source": None,
        "news_retrieved_at": None,
        "source": "TAOAS weighted-v1",
        "is_estimate": True,
        "analyzed_at": STAMP,
    }


def comparison_data() -> dict[str, Any]:
    """One comparable improvement and one candidate lacking the common factor."""
    return {
        "analysis_id": 71,
        "comparison_id": 81,
        "compared_at": STAMP,
        "algorithm_version": "weighted-v1",
        "original_score": 0.8,
        "original_score_status": "available",
        "comparison_status": "available",
        "comparison_factors": [{"name": "natural_attractions", "weight": 1}],
        "coverage_weight": 0.6,
        "comparable_candidates": 1,
        "better_alternatives": [{
            "candidate_id": "my-langkawi",
            "destination": "Langkawi",
            "total_score": 0.9,
            "reasons": ["Higher score on the common natural factor."],
            "factors": [factor_result("natural_attractions", 0.6, 0.9, 1)],
            "source": "TAOAS weighted-v1",
            "retrieved_at": STAMP,
            "is_estimate": True,
        }],
        "skipped_candidates": [{
            "candidate_id": "my-ipoh",
            "destination": "Ipoh",
            "reason": "Natural attraction data unavailable.",
            "missing_factors": ["natural_attractions"],
            "total_score": None,
            "total_score_status": "unavailable",
        }],
        "candidate_source": "Reviewed Malaysia catalog v1",
        "candidate_retrieved_at": STAMP,
        "warnings": ["Common data covers 60% of the requested factor weight."],
        "message": "Found 1 destination(s) that score higher.",
        "source": "TAOAS weighted-v1",
        "is_estimate": True,
    }


def test_all_missing_analysis_remains_unknown() -> None:
    """No external data is a null score, never a convenient numeric zero."""
    result = AnalysisSnapshot.model_validate(snapshot_data())
    assert result.total_score is None
    assert result.available_weight == 0
    assert result.weather_days[0].date.isoformat() == "2026-12-20"
    data = snapshot_data()
    data["total_score"] = 0
    with pytest.raises(ValidationError):
        AnalysisSnapshot.model_validate(data)


def test_real_zero_score_is_available_and_missing_factor_does_not_penalize_it() -> None:
    """A measured zero is valid evidence and keeps its available status."""
    data = snapshot_data()
    data["factors"][0] = factor_result("natural_attractions", 0.6, 0, 1)
    data.update(total_score=0, total_score_status="available", available_weight=0.6)
    result = AnalysisSnapshot.model_validate(data)
    assert result.total_score == 0
    assert result.total_score_status == "available"


def test_available_data_with_zero_user_weight_does_not_create_total_score() -> None:
    """Data from a factor the user weighted zero does not create a ranking."""
    data = snapshot_data()
    data["input_snapshot"]["factors"][0]["weight"] = 0
    data["input_snapshot"]["factors"][1]["weight"] = 1
    data["factors"] = [
        factor_result("natural_attractions", 0, 0.9, 0),
        factor_result("safety_news", 1),
    ]
    assert AnalysisSnapshot.model_validate(data).total_score is None


@pytest.mark.parametrize("weight", [float("nan"), float("inf"), -float("inf")])
def test_nonfinite_input_weights_are_rejected(weight: float) -> None:
    """NaN must not evade the sum-to-one check."""
    with pytest.raises(ValidationError):
        AnalysisCreate(trip_id=12, factors=[{"name": "weather", "weight": weight}])


def test_duplicate_factors_are_rejected_and_decimal_tolerance_is_inclusive() -> None:
    """A duplicated factor cannot be silently double-counted."""
    with pytest.raises(ValidationError):
        AnalysisCreate(trip_id=12, factors=[
            {"name": "weather", "weight": 0.5},
            {"name": "weather", "weight": 0.5},
        ])
    assert AnalysisCreate(trip_id=12, factors=[
        {"name": "weather", "weight": 0.51},
        {"name": "cultural_sites", "weight": 0.5},
    ])


@pytest.mark.parametrize("stamp", ["2026-11-09T02:00:00", "2026-11-09T10:00:00+08:00"])
def test_snapshot_timestamps_require_explicit_utc(stamp: str) -> None:
    """Host timezone and destination local dates must not affect snapshot instants."""
    data = snapshot_data()
    data["analyzed_at"] = stamp
    with pytest.raises(ValidationError):
        AnalysisSnapshot.model_validate(data)


def test_partial_weather_requires_its_own_status_and_provenance() -> None:
    """One temperature does not make a missing rain indicator available."""
    day = unavailable_day()
    day.update(temp_max_c=31, temp_max_status="available")
    with pytest.raises(ValidationError):
        DestinationWeatherDay.model_validate(day)
    day.update(source="Forecast provider", retrieved_at=STAMP)
    result = DestinationWeatherDay.model_validate(day)
    assert result.precipitation_mm is None
    assert result.precipitation_status == "unavailable"
    day["precipitation_status"] = "available"
    with pytest.raises(ValidationError):
        DestinationWeatherDay.model_validate(day)


def test_daily_weather_cannot_omit_unavailable_trip_dates() -> None:
    """Long-range dates stay explicit even if every day is unavailable."""
    data = {
        "trip_id": 12,
        "analysis_id": 71,
        "destination": "Penang",
        "start_date": "2026-12-20",
        "end_date": "2026-12-21",
        "days": [unavailable_day()],
        "coverage": {
            "total_days": 2, "available_days": 0, "temperature_days": 0,
            "warning_days": 0, "ratio": 0,
        },
        "analyzed_at": STAMP,
    }
    with pytest.raises(ValidationError):
        TripWeatherSnapshot.model_validate(data)
    data["days"].append(unavailable_day("2026-12-21"))
    assert len(TripWeatherSnapshot.model_validate(data).days) == 2


def test_successful_empty_news_query_is_distinct_from_a_failed_query() -> None:
    """Zero articles can be known; provider failure cannot mean the place is safe."""
    data = snapshot_data()
    data.update(news_status="available", news_source="News provider", news_retrieved_at=STAMP)
    assert AnalysisSnapshot.model_validate(data).news == []
    data["news_source"] = None
    with pytest.raises(ValidationError):
        AnalysisSnapshot.model_validate(data)


def test_candidates_cannot_gain_a_ranking_by_dropping_common_factors() -> None:
    """The candidate and original must have exactly the same positive-weight basis."""
    data = comparison_data()
    assert AlternativeComparisonSnapshot.model_validate(data).coverage_weight == 0.6
    missing = deepcopy(data)
    missing["better_alternatives"][0]["factors"][0] = factor_result("safety_news", 1, 0.9, 1)
    with pytest.raises(ValidationError):
        AlternativeComparisonSnapshot.model_validate(missing)
    unavailable = deepcopy(data)
    unavailable["better_alternatives"][0]["factors"][0] = factor_result("natural_attractions", 0.6)
    with pytest.raises(ValidationError):
        AlternativeComparisonSnapshot.model_validate(unavailable)


def test_equal_candidate_scores_are_not_claimed_as_better() -> None:
    """Equality after public rounding does not satisfy strictly-higher ranking."""
    data = comparison_data()
    data["better_alternatives"][0]["total_score"] = 0.8
    data["better_alternatives"][0]["factors"][0]["normalized_score"] = 0.8
    with pytest.raises(ValidationError):
        AlternativeComparisonSnapshot.model_validate(data)


def test_summary_cannot_attach_old_place_weather_to_current_trip() -> None:
    """A current destination label must not conceal a forecast for a changed trip."""
    data = {
        "trip_id": 12,
        "destination": "Kuching",
        "interests": ["nature"],
        "analysis_id": 71,
        "analyzed_at": STAMP,
        "is_stale": True,
        "weather_matches_current_trip": False,
        "weather_summary": None,
        "weather_summary_status": "unavailable",
        "weather_coverage": None,
    }
    assert DestinationSummarySnapshot.model_validate(data).is_stale
    data["weather_coverage"] = snapshot_data()["weather_coverage"]
    with pytest.raises(ValidationError):
        DestinationSummarySnapshot.model_validate(data)


def test_summary_requires_a_saved_analysis_but_can_have_unknown_weather() -> None:
    """An existing snapshot with missing weather differs from no saved analysis."""
    data = {
        "trip_id": 12,
        "destination": "Penang",
        "interests": ["nature"],
        "analysis_id": 71,
        "analyzed_at": STAMP,
        "is_stale": False,
        "weather_matches_current_trip": True,
        "weather_summary": None,
        "weather_summary_status": "unavailable",
        "weather_coverage": snapshot_data()["weather_coverage"],
    }
    assert DestinationSummarySnapshot.model_validate(data).weather_summary is None
    for field in ("analysis_id", "analyzed_at"):
        missing_identity = deepcopy(data)
        missing_identity[field] = None
        with pytest.raises(ValidationError):
            DestinationSummarySnapshot.model_validate(missing_identity)


def test_whole_trip_summary_uses_only_complete_temperature_days() -> None:
    """An unknown day cannot silently become a zero-temperature observation."""
    data = snapshot_data()
    data["input_snapshot"]["trip"]["end_date"] = "2026-12-21"
    known = unavailable_day()
    known.update(
        temp_min_c=24, temp_min_status="available", temp_max_c=32,
        temp_max_status="available", source="Forecast provider", retrieved_at=STAMP,
    )
    data["weather_days"] = [known, unavailable_day("2026-12-21")]
    data["weather_coverage"] = {
        "total_days": 2, "available_days": 1, "temperature_days": 1,
        "warning_days": 0, "ratio": 0.5,
    }
    data["weather_summary_status"] = "available"
    data["weather_summary"] = {
        "condition": "Only one day has temperature data.",
        "temperature_c": 28,
        "warnings": [],
        "source": "Forecast provider",
        "retrieved_at": STAMP,
        "coverage": data["weather_coverage"],
        "is_estimate": True,
    }
    assert AnalysisSnapshot.model_validate(data).weather_summary.temperature_c == 28
    data["weather_summary"]["temperature_c"] = 14
    with pytest.raises(ValidationError):
        AnalysisSnapshot.model_validate(data)


def test_catalog_cannot_duplicate_one_factor_as_two_choices() -> None:
    """The UI must not offer two catalog choices which double-count one factor."""
    entry = {
        "name": "weather", "category": "weather", "description": "Weather fit.",
        "default_weight": 0.5, "supported": True,
    }
    with pytest.raises(ValidationError):
        FactorCatalog(algorithm_version="weighted-v1", factors=[entry, entry])
