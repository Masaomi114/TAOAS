"""Contract tests for /api/budget.

These tests check the API contract and the required arithmetic, not the
example prices, so they must keep passing after the stub logic in
app/budget/service.py is replaced.
"""

from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.budget.schemas import BudgetEstimate
from tests.contract_helpers import assert_matches_schema


def check_arithmetic(estimate: BudgetEstimate, trip: dict[str, Any]) -> None:
    """Totals, difference and over_budget follow the documented formulas."""
    assert estimate.trip_id == trip["id"]
    assert estimate.currency == trip["currency"]
    assert estimate.budget == trip["budget"]
    assert estimate.total == pytest.approx(
        estimate.transport.amount + estimate.accommodation.amount, abs=0.01
    )
    assert estimate.difference == pytest.approx(estimate.budget - estimate.total, abs=0.01)
    assert estimate.over_budget == (estimate.total > estimate.budget)
    if estimate.accommodation.location is None:
        assert estimate.accommodation.location_status == "unavailable"
    for cost in (estimate.transport, estimate.accommodation):
        assert cost.source
        assert cost.is_estimate == (cost.source != "user_input")


def post_estimate(client: TestClient, **body: Any) -> BudgetEstimate:
    """Call POST /estimate and validate the response against the schema."""
    response = client.post("/api/budget/estimate", json=body)
    assert response.status_code == 200, response.text
    return assert_matches_schema(response.json(), BudgetEstimate)


def test_estimate_with_default_prices(client: TestClient, trip: dict[str, Any]) -> None:
    """Without user prices, both costs are estimates and the sums are correct."""
    estimate = post_estimate(client, trip_id=trip["id"])

    check_arithmetic(estimate, trip)
    assert estimate.accommodation.nights == 4  # 2026-12-01 to 2026-12-05
    assert estimate.transport.is_estimate is True
    assert estimate.accommodation.is_estimate is True


def test_estimate_with_user_prices(client: TestClient, trip: dict[str, Any]) -> None:
    """User-entered prices are used exactly and marked as user_input."""
    estimate = post_estimate(
        client,
        trip_id=trip["id"],
        transport_mode="train",
        accommodation_price_per_night=180,
        transport_price=240,
    )

    check_arithmetic(estimate, trip)
    assert estimate.transport.amount == 240
    assert estimate.transport.is_estimate is False
    assert estimate.transport.source == "user_input"
    assert estimate.accommodation.nights == 4
    assert estimate.accommodation.amount == 720  # 180 x 4 nights
    assert estimate.accommodation.is_estimate is False
    assert estimate.accommodation.source == "user_input"
    assert estimate.total == 960
    assert estimate.difference == 540  # budget 1500 - 960
    assert estimate.over_budget is False


def test_estimate_over_budget(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """A total above the budget gives a negative difference and over_budget true."""
    trip = make_trip(budget=500, currency="SGD")

    estimate = post_estimate(
        client, trip_id=trip["id"], accommodation_price_per_night=100, transport_price=200
    )

    check_arithmetic(estimate, trip)
    assert estimate.currency == "SGD"
    assert estimate.total == 600
    assert estimate.difference == -100
    assert estimate.over_budget is True


def test_same_day_trip_has_zero_nights(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """A trip that starts and ends on the same day needs no accommodation."""
    trip = make_trip(start_date="2026-12-01", end_date="2026-12-01")

    estimate = post_estimate(client, trip_id=trip["id"], accommodation_price_per_night=200)

    assert estimate.accommodation.nights == 0
    assert estimate.accommodation.amount == 0


@pytest.mark.parametrize(
    "overrides",
    [
        {"transport_price": -1},
        {"accommodation_price_per_night": -50},
        {"transport_mode": "rocket"},
    ],
)
def test_estimate_rejects_invalid_input(
    client: TestClient, trip: dict[str, Any], overrides: dict[str, Any]
) -> None:
    """Negative prices and unknown transport modes return 422."""
    response = client.post("/api/budget/estimate", json={"trip_id": trip["id"], **overrides})
    assert response.status_code == 422


def test_get_latest_estimate(client: TestClient, trip: dict[str, Any]) -> None:
    """GET /{trip_id} returns an estimate with the same schema and arithmetic."""
    response = client.get(f"/api/budget/{trip['id']}")

    assert response.status_code == 200
    estimate = assert_matches_schema(response.json(), BudgetEstimate)
    check_arithmetic(estimate, trip)


# ----- 404 and 401 -----


def trip_requests(trip_id: int) -> list[tuple[str, str, dict[str, Any] | None]]:
    """Every endpoint that takes a trip_id, as (method, url, json body)."""
    return [
        ("POST", "/api/budget/estimate", {"trip_id": trip_id}),
        ("GET", f"/api/budget/{trip_id}", None),
    ]


def test_missing_trip_returns_404(client: TestClient) -> None:
    """An unknown trip returns 404 "Trip not found"."""
    for method, url, body in trip_requests(999999):
        response = client.request(method, url, json=body)
        assert response.status_code == 404, url
        assert response.json() == {"detail": "Trip not found"}


def test_other_users_trip_returns_404(
    client: TestClient, other_users_trip_id: int
) -> None:
    """Another user's trip behaves as if it does not exist."""
    for method, url, body in trip_requests(other_users_trip_id):
        assert client.request(method, url, json=body).status_code == 404, url


def test_endpoints_require_login(client: TestClient, logged_out: None) -> None:
    """Without login every endpoint except ping returns 401."""
    for method, url, body in trip_requests(1):
        assert client.request(method, url, json=body).status_code == 401, url
    assert client.get("/api/budget/ping").status_code == 200
