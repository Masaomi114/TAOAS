"""Destination catalog rules owned by the destination analysis module."""

import pytest

from app.destination.destinations import UnsupportedDestinationError, validate_destination


@pytest.mark.parametrize(
    "destination",
    [
        "Kuala Lumpur", "Langkawi", "Penang", "Kuching", "Kota Kinabalu", "Johor",
        "Melaka", "Ipoh", "Cameron Highlands", "Miri", "Labuan", "Penang, Malaysia",
    ],
)
def test_supported_destination_names_are_case_insensitive(destination: str) -> None:
    """The destination module accepts its supported city and region names."""
    validate_destination(destination.swapcase())


def test_unsupported_destination_is_rejected_by_destination_logic() -> None:
    """Destination analysis owns the supported-place restriction."""
    with pytest.raises(UnsupportedDestinationError, match="currently supports"):
        validate_destination("Bangkok")


def test_catalog_factor_scores_come_from_the_attraction_catalog() -> None:
    """natural_attractions and cultural_sites count catalog places; no catalog means unavailable."""
    from app.destination import service
    from app.destination.schemas import FactorWeight

    natural = service._score_factor(FactorWeight(name="natural_attractions", weight=1), "Penang")
    assert natural.status == "available" and natural.normalized_score == 1.0
    assert "Example data" not in natural.source

    unknown = service._score_factor(FactorWeight(name="cultural_sites", weight=1), "Bangkok")
    assert unknown.status == "unavailable" and unknown.normalized_score is None
