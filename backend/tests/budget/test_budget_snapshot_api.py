"""HTTP and persistence behavior for the budget snapshot API."""

from collections.abc import Callable
from datetime import date, datetime, timezone
from typing import Any

from fastapi.testclient import TestClient
import pytest
from sqlmodel import Session

from app.budget import service
from app.budget.schemas import ItineraryExpenseInput
from app.integrations.budget_quotes import AccommodationQuote, TransportationQuote


def test_ledger_works_without_a_catalog_timezone(
    client: TestClient, make_trip: Callable[..., dict[str, Any]]
) -> None:
    """Manual budgets remain usable for destinations outside the timezone catalog."""
    trip = make_trip(destination="Uncatalogued destination")
    path = f"/api/budget/v1/{trip['id']}"
    plan = client.post(f"{path}/plan", json={
        "adults": 1,
        "travel": {"total_budget": 100},
        "accommodation": {"total_budget": 200},
        "other": {"total_budget": 50},
    })
    assert plan.status_code == 200, plan.text
    expense = client.post(f"{path}/expenses", json={
        "kind": "expense", "category": "travel", "amount": 25, "description": "Taxi",
    })
    assert expense.status_code == 201, expense.text
    assert client.get(f"{path}/summary").json()["travel_remaining"]["amount"] == 75


def post_snapshot(client: TestClient, trip_id: int, **values: Any) -> dict[str, Any]:
    """Create a stored estimate using the versioned target contract."""
    response = client.post(
        "/api/budget/v1/estimate",
        json={"trip_id": trip_id, "transport_mode": "train", **values},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_snapshot_preserves_unknown_quotes_and_user_inputs(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """No provider price becomes a fabricated value, while user inputs are calculated."""
    unavailable = post_snapshot(client, trip["id"])
    assert unavailable["transport"]["amount"] is None
    assert unavailable["transport"]["amount_status"] == "unavailable"
    assert unavailable["accommodation"]["amount"] is None
    assert unavailable["total"] is None
    assert unavailable["over_budget"] is None

    supplied = post_snapshot(
        client,
        trip["id"],
        transport_price=240,
        accommodation_price_per_night=180,
        rooms=2,
    )
    assert supplied["transport"]["amount"] == 240
    assert supplied["accommodation"]["amount"] == 1440
    assert supplied["total"] == 1680
    assert supplied["difference"] == -180
    assert supplied["over_budget"] is True


def test_snapshot_history_is_persisted_and_paginated(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Saved estimates are immutable, newest first, and use a stable cursor."""
    first = post_snapshot(client, trip["id"], transport_price=240)
    second = post_snapshot(client, trip["id"], transport_price=320)

    latest = client.get(f"/api/budget/v1/{trip['id']}")
    assert latest.status_code == 200
    assert latest.json() == second
    detail = client.get(f"/api/budget/v1/{trip['id']}/estimates/{first['estimate_id']}")
    assert detail.status_code == 200
    assert detail.json() == first

    page = client.get(f"/api/budget/v1/{trip['id']}/estimates?limit=1")
    assert page.status_code == 200
    assert page.json()["items"][0]["estimate_id"] == second["estimate_id"]
    assert page.json()["has_more"] is True
    next_page = client.get(
        f"/api/budget/v1/{trip['id']}/estimates?limit=1&cursor={page.json()['next_cursor']}"
    )
    assert next_page.status_code == 200
    assert next_page.json()["items"][0]["estimate_id"] == first["estimate_id"]


def test_snapshot_routes_keep_trip_and_estimate_authorization(
    client: TestClient,
    make_trip: Callable[..., dict[str, Any]],
) -> None:
    """An estimate ID cannot be used to inspect another trip's saved data."""
    source_trip = make_trip()
    other_trip = make_trip()
    estimate = post_snapshot(client, source_trip["id"], transport_price=10)
    response = client.get(
        f"/api/budget/v1/{other_trip['id']}/estimates/{estimate['estimate_id']}"
    )
    assert response.status_code == 404
    assert response.json() == {"detail": "Budget estimate not found"}


def test_recommendation_sections_are_independent_and_unavailable_without_providers(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Unconfigured fare and stay sources return no invented prices."""
    transport = client.post(
        "/api/budget/v1/recommendations/transport",
        json={"trip_id": trip["id"], "methods": ["flight", "train"]},
    )
    accommodation = client.post(
        "/api/budget/v1/recommendations/accommodation",
        json={"trip_id": trip["id"]},
    )

    assert transport.status_code == 200, transport.text
    assert transport.json()["status"] == "unavailable"
    assert transport.json()["items"] == []
    assert transport.json()["source"] == "unconfigured"
    assert accommodation.status_code == 200, accommodation.text
    assert accommodation.json()["status"] == "unavailable"
    assert accommodation.json()["items"] == []
    assert accommodation.json()["source"] == "unconfigured"


def test_itinerary_public_service_records_owned_trip_expense(
    client: TestClient, trip: dict[str, Any], test_engine: Any
) -> None:
    """Module 3 can add an expense without importing budget persistence models."""
    with Session(test_engine) as session:
        expense = service.record_itinerary_expense(
            session,
            trip_id=trip["id"],
            user_id=1,
            data=ItineraryExpenseInput(
                category="travel", amount=18, expense_date=date(2026, 12, 3),
                description="Local taxi", traveller_name="Adult 1"
            ),
        )

    assert expense.kind == "expense"
    assert expense.category == "travel"
    assert expense.description == "[Module 3] Local taxi"
    assert expense.traveller_name == "Adult 1"
    assert expense.expense_date == date(2026, 12, 3)


def test_itinerary_public_service_rejects_another_users_trip(
    client: TestClient, other_users_trip_id: int, test_engine: Any
) -> None:
    """The integration function validates ownership before writing a row."""
    with Session(test_engine) as session:
        try:
            service.record_itinerary_expense(
                session,
                trip_id=other_users_trip_id,
                user_id=1,
                data=ItineraryExpenseInput(category="other", amount=5, description="Ticket"),
            )
        except service.BudgetTripNotFoundError:
            pass
        else:
            raise AssertionError("cross-user itinerary expense should not be recorded")


def test_snapshot_latest_returns_404_before_first_save(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """GET never creates an estimate as a side effect."""
    response = client.get(f"/api/budget/v1/{trip['id']}")
    assert response.status_code == 404
    assert response.json() == {"detail": "Budget estimate not found"}
    history = client.get(f"/api/budget/v1/{trip['id']}/estimates")
    assert history.status_code == 200
    assert history.json() == {"items": [], "next_cursor": None, "has_more": False}


def test_category_budgets_exclude_minors_and_ledger_updates_summary(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Category totals use adults only and manual ledger edits update summaries."""
    response = client.post(
        f"/api/budget/v1/{trip['id']}/plan",
        json={
            "adults": 2,
            "minors": 1,
            "travel": {"per_person_budget": 100},
            "accommodation": {"total_budget": 600},
            "other": {"per_person_budget": 50},
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["travel"] == {"total_budget": 200, "per_person_budget": 100}
    assert response.json()["accommodation"] == {"total_budget": 600, "per_person_budget": 300}
    assert response.json()["other"] == {"total_budget": 100, "per_person_budget": 50}

    expense_response = client.post(
        f"/api/budget/v1/{trip['id']}/expenses",
        json={
            "kind": "expense",
            "category": "travel",
            "amount": 80,
            "description": "Train tickets",
            "traveller_name": "Adult 1",
        },
    )
    assert expense_response.status_code == 201, expense_response.text
    expense_id = expense_response.json()["expense_id"]
    client.post(
        f"/api/budget/v1/{trip['id']}/expenses",
        json={"kind": "expense", "category": "accommodation", "amount": 200, "description": "Hotel", "traveller_name": "Child"},
    )
    client.post(
        f"/api/budget/v1/{trip['id']}/expenses",
        json={"kind": "income", "category": "other", "amount": 25, "description": "Refund"},
    )
    summary = client.get(f"/api/budget/v1/{trip['id']}/summary").json()
    assert summary["total_income"] == 25
    assert summary["total_expenses"] == 280
    assert summary["travel_remaining"] == {"amount": 120, "amount_status": "available"}
    assert summary["accommodation_remaining"] == {"amount": 400, "amount_status": "available"}

    changed = client.patch(
        f"/api/budget/v1/{trip['id']}/expenses/{expense_id}", json={"amount": 120}
    )
    assert changed.status_code == 200
    assert changed.json()["amount"] == 120
    deleted = client.delete(f"/api/budget/v1/{trip['id']}/expenses/{expense_id}")
    assert deleted.status_code == 204


def test_ledger_expense_date_can_be_created_and_edited(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Ledger dates are supplied by users and remain editable."""
    created = client.post(
        f"/api/budget/v1/{trip['id']}/expenses",
        json={
            "kind": "expense",
            "category": "other",
            "amount": 20,
            "expense_date": "2026-12-02",
            "description": "Museum tickets",
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["expense_date"] == "2026-12-02"

    changed = client.patch(
        f"/api/budget/v1/{trip['id']}/expenses/{created.json()['expense_id']}",
        json={"expense_date": "2026-12-03"},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["expense_date"] == "2026-12-03"


def test_invalid_history_cursor_and_cross_trip_records_are_hidden(
    client: TestClient,
    make_trip: Callable[..., dict[str, Any]],
) -> None:
    """Malformed cursors are rejected and one trip cannot read another's expense."""
    first_trip = make_trip()
    second_trip = make_trip()
    invalid = client.get(f"/api/budget/v1/{first_trip['id']}/estimates?cursor=bad")
    assert invalid.status_code == 422

    row = client.post(
        f"/api/budget/v1/{first_trip['id']}/expenses",
        json={"kind": "expense", "category": "other", "amount": 10, "description": "Entry"},
    ).json()
    hidden = client.patch(
        f"/api/budget/v1/{second_trip['id']}/expenses/{row['expense_id']}",
        json={"amount": 0},
    )
    assert hidden.status_code == 404


@pytest.mark.parametrize(
    ("sort_by", "expected"),
    [
        ("price_asc", ["low", "high", "unknown"]),
        ("price_desc", ["high", "low", "unknown"]),
        ("departure_earliest", ["low", "high", "unknown"]),
        ("departure_latest", ["high", "low", "unknown"]),
        ("return_earliest", ["high", "low", "unknown"]),
        ("return_latest", ["low", "high", "unknown"]),
    ],
)
def test_transport_recommendations_support_requested_sort_orders(
    client: TestClient,
    trip: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
    sort_by: str,
    expected: list[str],
) -> None:
    """Sort fare options by price and outbound/return departure, keeping missing last."""
    quote_day = date.fromisoformat(trip["start_date"])
    quotes = [
        TransportationQuote(
            option_id="low",
            method="train",
            departure_date=quote_day,
            return_date=date.fromisoformat(trip["end_date"]),
            departure_location="Kuala Lumpur",
            arrival_location="Penang",
            departure_time=datetime(2026, 12, 1, 8, tzinfo=timezone.utc),
            arrival_time=datetime(2026, 12, 1, 12, tzinfo=timezone.utc),
            service_number="L",
            total_price=100,
            currency="MYR",
            source="test-provider",
            retrieved_at=datetime(2026, 11, 30, tzinfo=timezone.utc),
            booking_url=None,
            return_departure_time=datetime(2026, 12, 5, 18, tzinfo=timezone.utc),
        ),
        TransportationQuote(
            option_id="high",
            method="flight",
            departure_date=quote_day,
            return_date=date.fromisoformat(trip["end_date"]),
            departure_location="Kuala Lumpur",
            arrival_location="Penang",
            departure_time=datetime(2026, 12, 1, 10, tzinfo=timezone.utc),
            arrival_time=datetime(2026, 12, 1, 11, tzinfo=timezone.utc),
            service_number="H",
            total_price=300,
            currency="MYR",
            source="test-provider",
            retrieved_at=datetime(2026, 11, 30, tzinfo=timezone.utc),
            booking_url=None,
            return_departure_time=datetime(2026, 12, 5, 16, tzinfo=timezone.utc),
        ),
        TransportationQuote(
            option_id="unknown",
            method="train",
            departure_date=quote_day,
            return_date=date.fromisoformat(trip["end_date"]),
            departure_location="Kuala Lumpur",
            arrival_location="Penang",
            departure_time=None,
            arrival_time=None,
            service_number=None,
            total_price=None,
            currency=None,
            source="test-provider",
            retrieved_at=datetime(2026, 11, 30, tzinfo=timezone.utc),
            booking_url=None,
        ),
    ]

    class Provider:
        source = "test-provider"

        def search(self, **kwargs: Any) -> list[TransportationQuote]:
            return quotes

    monkeypatch.setattr(service, "get_transportation_quote_provider", lambda session: Provider())
    response = client.post(
        "/api/budget/v1/recommendations/transport",
        json={"trip_id": trip["id"], "methods": ["flight", "train"], "sort_by": sort_by},
    )

    assert response.status_code == 200, response.text
    assert [option["option_id"] for option in response.json()["items"]] == expected
    assert response.json()["items"][0]["return_departure_time_status"] in {
        "available", "unavailable"
    }


@pytest.mark.parametrize(
    ("sort_by", "expected"),
    [
        ("price_asc", ["budget", "premium"]),
        ("price_desc", ["premium", "budget"]),
        ("rating_highest", ["premium", "budget"]),
        ("rating_lowest", ["budget", "premium"]),
    ],
)
def test_accommodation_recommendations_support_price_and_rating_sort_orders(
    client: TestClient,
    trip: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
    sort_by: str,
    expected: list[str],
) -> None:
    """Hotel listings support ascending and descending price/rating sorts."""
    quotes = [
        AccommodationQuote(
            option_id="budget", name="Budget Stay", kind="homestay", location="Penang",
            price=80, price_currency="MYR", price_basis="per_stay", rating=3.5,
            source="test-provider", retrieved_at=datetime(2026, 11, 30, tzinfo=timezone.utc),
            booking_url=None,
        ),
        AccommodationQuote(
            option_id="premium", name="Premium Stay", kind="hotel", location="Penang",
            price=250, price_currency="MYR", price_basis="per_stay", rating=4.8,
            source="test-provider", retrieved_at=datetime(2026, 11, 30, tzinfo=timezone.utc),
            booking_url=None,
        ),
    ]

    class Provider:
        source = "test-provider"

        def search(self, **kwargs: Any) -> list[AccommodationQuote]:
            return quotes

    monkeypatch.setattr(service, "get_accommodation_quote_provider", lambda session: Provider())
    response = client.post(
        "/api/budget/v1/recommendations/accommodation",
        json={"trip_id": trip["id"], "sort_by": sort_by},
    )

    assert response.status_code == 200, response.text
    assert [option["option_id"] for option in response.json()["items"]] == expected
