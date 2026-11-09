"""Validate the target budget contract without pretending to save estimates."""

from copy import deepcopy
from typing import Any

import pytest
from pydantic import ValidationError

from app.budget.schemas import (
    BudgetAccommodationSnapshot,
    BudgetEstimatePage,
    BudgetEstimateSnapshot,
    EstimateSnapshotRequest,
)


def snapshot_payload() -> dict[str, Any]:
    """Return a three-person trip whose user fare is already a round-trip total."""
    return {
        "estimate_id": 12,
        "trip_id": 7,
        "currency": "MYR",
        "budget": 2000,
        "transport": {
            "amount": 240,
            "amount_status": "available",
            "is_estimate": False,
            "source": "user_input",
            "retrieved_at": "2026-11-09T02:00:00Z",
            "details": "Whole-party return fare entered by the user.",
        },
        "accommodation": {
            "amount": 1440,
            "amount_status": "available",
            "nights": 4,
            "rooms": 2,
            "price_per_night": 180,
            "price_per_night_status": "available",
            "is_estimate": False,
            "source": "user_input",
            "retrieved_at": "2026-11-09T02:00:00Z",
            "location": None,
            "location_status": "unavailable",
        },
        "total": 1680,
        "total_status": "available",
        "difference": 320,
        "difference_status": "available",
        "over_budget": False,
        "over_budget_status": "available",
        "is_estimate": False,
        "estimated_at": "2026-11-09T02:00:00Z",
        "input_snapshot": {
            "trip": {
                "id": 7,
                "origin": "Kuala Lumpur",
                "destination": "Penang",
                "start_date": "2026-12-01",
                "end_date": "2026-12-05",
                "travellers": 3,
                "budget": 2000,
                "currency": "MYR",
                "interests": ["nature"],
                "request_text": None,
                "timezone": "Asia/Kuala_Lumpur",
                "updated_at": "2026-11-09T01:30:00Z",
            },
            "transport_mode": "bus",
            "transport_price": 240,
            "accommodation_price_per_night": 180,
            "rooms": 2,
        },
        "calculation_version": "budget-v1",
    }


def missing_fare_payload() -> dict[str, Any]:
    """Keep accommodation known while transport and every derived value are unknown."""
    payload = snapshot_payload()
    payload["input_snapshot"]["transport_price"] = None
    payload["transport"].update(
        amount=None,
        amount_status="unavailable",
        is_estimate=True,
        source=None,
        retrieved_at=None,
        details="No price provider is configured.",
    )
    payload["is_estimate"] = True
    for field_name in ("total", "difference", "over_budget"):
        payload[field_name] = None
        payload[f"{field_name}_status"] = "unavailable"
    return payload


def test_two_rooms_and_whole_party_fare_are_not_multiplied_by_travellers() -> None:
    """Room count and traveller count have separate meanings in the contract."""
    estimate = BudgetEstimateSnapshot.model_validate(snapshot_payload())
    assert estimate.input_snapshot.trip.travellers == 3
    assert estimate.transport.amount == 240
    assert estimate.accommodation.amount == 180 * 2 * 4
    assert estimate.total == 1680


def test_unknown_fare_keeps_all_budget_comparisons_unknown() -> None:
    """Known accommodation is not a complete trip total or proof of affordability."""
    estimate = BudgetEstimateSnapshot.model_validate(missing_fare_payload())
    assert estimate.accommodation.amount == 1440
    assert estimate.total is None
    assert estimate.difference is None
    assert estimate.over_budget is None


@pytest.mark.parametrize("field_name,value", [("total", 1440), ("difference", 560), ("over_budget", False)])
def test_unknown_fare_rejects_invented_derived_values(field_name: str, value: object) -> None:
    """Even consistent available flags cannot authorize a partial total."""
    payload = missing_fare_payload()
    payload[field_name] = value
    payload[f"{field_name}_status"] = "available"
    with pytest.raises(ValidationError):
        BudgetEstimateSnapshot.model_validate(payload)


@pytest.mark.parametrize(
    "section,field_name,value",
    [
        (None, "total", 1681),
        (None, "difference", 319),
        (None, "over_budget", True),
        (None, "budget", 2001),
        (None, "currency", "SGD"),
        ("accommodation", "amount", 720),
        ("accommodation", "nights", 3),
        ("accommodation", "rooms", 3),
        ("transport", "amount", 1440),
    ],
)
def test_rejects_arithmetic_and_snapshot_disagreement(
    section: str | None, field_name: str, value: object
) -> None:
    """A DTO cannot relabel an old estimate using current inputs or doubled fares."""
    payload = snapshot_payload()
    target = payload if section is None else payload[section]
    target[field_name] = value
    with pytest.raises(ValidationError):
        BudgetEstimateSnapshot.model_validate(payload)


def test_user_prices_round_half_up_before_arithmetic() -> None:
    """The response checks the same decimal rounding boundary as the target contract."""
    payload = snapshot_payload()
    payload["input_snapshot"]["transport_price"] = 1.005
    payload["transport"]["amount"] = 1.01
    payload["input_snapshot"]["accommodation_price_per_night"] = 2.675
    payload["accommodation"]["price_per_night"] = 2.68
    payload["accommodation"]["amount"] = 21.44
    payload.update(total=22.45, difference=1977.55)
    estimate = BudgetEstimateSnapshot.model_validate(payload)
    assert estimate.total == 22.45
    payload["transport"]["amount"] = 1.0
    with pytest.raises(ValidationError):
        BudgetEstimateSnapshot.model_validate(payload)


@pytest.mark.parametrize("budget,difference,over_budget", [(1680, 0, False), (500, -1180, True)])
def test_budget_comparison_handles_equality_and_negative_difference(
    budget: float, difference: float, over_budget: bool
) -> None:
    """An exact budget match is not an overrun; an overrun has negative difference."""
    payload = snapshot_payload()
    payload.update(budget=budget, difference=difference, over_budget=over_budget)
    payload["input_snapshot"]["trip"]["budget"] = budget
    assert BudgetEstimateSnapshot.model_validate(payload).over_budget is over_budget


def test_same_day_accommodation_is_known_zero_without_a_hotel_quote() -> None:
    """Zero needed nights are different from an unavailable external hotel price."""
    accommodation = snapshot_payload()["accommodation"]
    accommodation.update(
        amount=0,
        nights=0,
        price_per_night=None,
        price_per_night_status="unavailable",
        source="trip_dates",
        is_estimate=False,
    )
    assert BudgetAccommodationSnapshot.model_validate(accommodation).amount == 0
    accommodation.update(amount=None, amount_status="unavailable")
    with pytest.raises(ValidationError):
        BudgetAccommodationSnapshot.model_validate(accommodation)


def test_same_day_dates_do_not_establish_a_nightly_room_price() -> None:
    """A zero-night calculation cannot invent an available price from the dates."""
    payload = snapshot_payload()
    payload["input_snapshot"]["trip"]["end_date"] = "2026-12-01"
    payload["input_snapshot"]["accommodation_price_per_night"] = None
    payload["accommodation"].update(
        amount=0,
        nights=0,
        source="trip_dates",
        is_estimate=False,
    )
    payload.update(total=240, difference=1760)
    with pytest.raises(ValidationError, match="not a nightly room price"):
        BudgetEstimateSnapshot.model_validate(payload)


def test_same_day_trip_can_keep_an_explicit_user_nightly_price() -> None:
    """The missing-price rule must not erase a real price the user entered."""
    payload = snapshot_payload()
    payload["input_snapshot"]["trip"]["end_date"] = "2026-12-01"
    payload["accommodation"].update(amount=0, nights=0)
    payload.update(total=240, difference=1760)
    estimate = BudgetEstimateSnapshot.model_validate(payload)
    assert estimate.accommodation.price_per_night == 180
    assert estimate.accommodation.source == "user_input"


@pytest.mark.parametrize("amount", [float("nan"), float("inf"), float("-inf"), -1])
def test_nonfinite_or_negative_prices_are_rejected(amount: float) -> None:
    """Both caller input and saved output must be real, nonnegative amounts."""
    with pytest.raises(ValidationError):
        EstimateSnapshotRequest(trip_id=7, transport_price=amount)
    payload = snapshot_payload()
    payload["transport"]["amount"] = amount
    with pytest.raises(ValidationError):
        BudgetEstimateSnapshot.model_validate(payload)


@pytest.mark.parametrize("metadata", [{"source": None}, {"retrieved_at": None}, {"source": " "}, {"is_estimate": True}])
def test_available_user_prices_require_consistent_provenance(metadata: dict[str, Any]) -> None:
    """A user price cannot become an estimate or lose its evidence timestamps."""
    payload = snapshot_payload()
    payload["transport"].update(metadata)
    with pytest.raises(ValidationError):
        BudgetEstimateSnapshot.model_validate(payload)


@pytest.mark.parametrize("field_name", ["source", "retrieved_at"])
def test_unavailable_metadata_keys_are_required_even_when_values_are_null(field_name: str) -> None:
    """Unknown evidence is an explicit null, never an omitted response field."""
    payload = missing_fare_payload()
    del payload["transport"][field_name]
    with pytest.raises(ValidationError):
        BudgetEstimateSnapshot.model_validate(payload)


@pytest.mark.parametrize(
    "metadata",
    [
        {"source": "Fare provider", "retrieved_at": None},
        {"source": None, "retrieved_at": "2026-11-09T02:00:00Z"},
    ],
)
def test_unknown_quotes_require_paired_metadata(metadata: dict[str, Any]) -> None:
    """Provenance keys are either both known or both explicitly null."""
    payload = missing_fare_payload()
    payload["transport"].update(metadata)
    with pytest.raises(ValidationError, match="both source and retrieved_at"):
        BudgetEstimateSnapshot.model_validate(payload)


@pytest.mark.parametrize("timestamp", ["2026-11-09T02:00:00", "2026-11-09T10:00:00+08:00"])
@pytest.mark.parametrize("section", ["estimated_at", "transport", "trip"])
def test_every_evidence_timestamp_must_be_utc_aware(timestamp: str, section: str) -> None:
    """Local travel timezone does not change the UTC timestamp contract."""
    payload = snapshot_payload()
    if section == "estimated_at":
        payload["estimated_at"] = timestamp
    elif section == "trip":
        payload["input_snapshot"]["trip"]["updated_at"] = timestamp
    else:
        payload["transport"]["retrieved_at"] = timestamp
    with pytest.raises(ValidationError):
        BudgetEstimateSnapshot.model_validate(payload)


def test_zero_input_is_preserved_and_bus_is_never_assumed() -> None:
    """An explicitly free fare is valid even without a mode; missing choice is not."""
    request = EstimateSnapshotRequest(trip_id=7, transport_price=0)
    assert request.transport_price == 0
    assert request.transport_mode is None
    assert request.rooms == 1
    with pytest.raises(ValidationError):
        EstimateSnapshotRequest(trip_id=7)
    with pytest.raises(ValidationError):
        EstimateSnapshotRequest(trip_id=7, transport_mode="bus", rooms=0)


def test_page_continuation_and_roundtrip_serialization() -> None:
    """Pagination flags cannot disagree, and the saved JSON remains valid."""
    estimate = BudgetEstimateSnapshot.model_validate(snapshot_payload())
    page = BudgetEstimatePage(items=[estimate], next_cursor=None, has_more=False)
    assert BudgetEstimatePage.model_validate_json(page.model_dump_json()) == page
    invalid_page = deepcopy(page.model_dump())
    invalid_page["has_more"] = True
    with pytest.raises(ValidationError):
        BudgetEstimatePage.model_validate(invalid_page)
