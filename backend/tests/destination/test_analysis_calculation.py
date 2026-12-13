"""Tests for the destination v1 weighted score calculation."""

import pytest

from app.destination.schemas import AnalysisFactorWeight
from app.destination.service import calculate_analysis_score


def test_calculates_available_weight_and_renormalizes_available_factors() -> None:
    """Unavailable scores do not count against the result or its denominator."""
    result = calculate_analysis_score(
        [
            AnalysisFactorWeight(name="nature", weight=0.6),
            AnalysisFactorWeight(name="news", weight=0.4),
        ],
        [0.9, None],
    )

    assert result.available_weight == pytest.approx(0.6)
    assert result.effective_weights == pytest.approx([1.0, 0.0])
    assert result.total_score == 0.9
    assert result.total_score_status == "available"


def test_zero_score_is_available_and_zero_weight_data_does_not_affect_score() -> None:
    """A real zero score remains available; available zero-weight data is ignored."""
    result = calculate_analysis_score(
        [
            AnalysisFactorWeight(name="nature", weight=0.0),
            AnalysisFactorWeight(name="weather", weight=1.0),
        ],
        [1.0, 0.0],
    )

    assert result.available_weight == 1.0
    assert result.effective_weights == pytest.approx([0.0, 1.0])
    assert result.total_score == 0.0
    assert result.total_score_status == "available"


def test_all_unavailable_factors_return_null_score_and_zero_coverage() -> None:
    """No available positive-weight factor yields an unavailable total."""
    result = calculate_analysis_score(
        [AnalysisFactorWeight(name="nature", weight=1.0)], [None]
    )

    assert result.available_weight == 0.0
    assert result.effective_weights == [0.0]
    assert result.total_score is None
    assert result.total_score_status == "unavailable"


def test_rejects_score_count_that_does_not_match_factor_count() -> None:
    """Every input factor must have exactly one calculated score."""
    with pytest.raises(ValueError, match="exactly one score"):
        calculate_analysis_score(
            [AnalysisFactorWeight(name="nature", weight=1.0)], []
        )
