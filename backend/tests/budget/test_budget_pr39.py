"""Regression cases for the PR 39 budget review."""

from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.budget import service
from app.budget.schemas import ItineraryExpenseInput


def test_history_survives_invalid_current_snapshot(client: TestClient, trip: dict[str, Any]) -> None:
    """Historical reads use ownership and the saved payload, even after a trip changes."""
    saved = client.post('/api/budget/v1/estimate', json={
        'trip_id': trip['id'], 'transport_mode': 'train', 'transport_price': 240,
        'accommodation_price_per_night': 180, 'rooms': 2,
    }).json()
    assert client.patch(f"/api/trips/{trip['id']}", json={
        'destination': 'Outside catalog', 'budget': 2000, 'currency': 'USD',
        'travellers': 3, 'start_date': '2026-12-02', 'end_date': '2026-12-06',
    }).status_code == 200
    base = f"/api/budget/v1/{trip['id']}"
    assert client.get(base).json() == saved
    assert client.get(base + '/estimates').json()['items'] == [saved]
    assert client.get(base + f"/estimates/{saved['estimate_id']}").json() == saved
    invalid = client.post('/api/budget/v1/estimate', json={'trip_id': trip['id'], 'transport_mode': 'train'})
    assert invalid.status_code == 422 and invalid.json()['detail'] == 'Destination is not supported'


def test_snapshot_validation_identifies_interest(
    client: TestClient, make_trip: Callable[..., dict[str, Any]], test_engine: Any
) -> None:
    """Runtime trip interests may contain blanks that the snapshot rejects."""
    trip = make_trip(interests=['中文', '😀', ''])
    response = client.post('/api/budget/v1/estimate', json={'trip_id': trip['id'], 'transport_mode': 'train'})
    assert response.status_code == 422
    assert any('interests' in error['loc'] for error in response.json()['detail'])
    valid = make_trip(interests=['中文', '😀'])
    saved = client.post('/api/budget/v1/estimate', json={
        'trip_id': valid['id'], 'transport_mode': 'train', 'transport_price': 240,
        'accommodation_price_per_night': 180, 'rooms': 2,
    })
    assert saved.status_code == 200
    test_engine.dispose()
    assert client.get(f"/api/budget/v1/{valid['id']}").json() == saved.json()


def test_currency_is_frozen_for_ledger_and_plan(client: TestClient, trip: dict[str, Any]) -> None:
    """Changing the trip currency never relabels existing records."""
    base = f"/api/budget/v1/{trip['id']}"
    plan = {'adults': 3, 'travel': {'total_budget': 200}, 'accommodation': {'total_budget': 300}, 'other': {'total_budget': 50}}
    assert client.post(base + '/plan', json=plan).json()['currency'] == 'MYR'
    entry = {'kind': 'expense', 'category': 'travel', 'amount': 100, 'description': 'Train'}
    old = client.post(base + '/expenses', json=entry).json()
    assert old['currency'] == 'MYR'
    assert client.patch(f"/api/trips/{trip['id']}", json={'currency': 'USD'}).status_code == 200
    new = client.post(base + '/expenses', json={**entry, 'amount': 10}).json()
    assert new['currency'] == 'USD'
    summary = client.get(base + '/summary').json()
    assert summary['total_expenses'] == 10
    assert summary['travel_remaining']['amount'] is None
    assert summary['excluded_entry_count'] == 1
    assert client.patch(base + f"/expenses/{old['expense_id']}", json={'amount': 80}).json()['currency'] == 'MYR'
    assert client.patch(f"/api/trips/{trip['id']}", json={'currency': 'MYR'}).status_code == 200
    summary = client.get(base + '/summary').json()
    assert summary['total_expenses'] == 80
    assert summary['travel_remaining']['amount'] == 120


def test_stale_currency_and_itinerary_entries(client: TestClient, trip: dict[str, Any], test_engine: Any) -> None:
    """Stale forms cannot relabel entries; public itinerary writes use the current currency."""
    base = f"/api/budget/v1/{trip['id']}"
    assert client.patch(f"/api/trips/{trip['id']}", json={'currency': 'USD'}).status_code == 200
    entry = {'kind': 'income', 'category': 'other', 'amount': 40, 'description': 'Refund'}
    assert client.post(base + '/expenses', json={**entry, 'expected_currency': 'MYR'}).status_code == 409
    assert client.post(base + '/expenses', json={**entry, 'expected_currency': 'USD'}).status_code == 201
    plan = {'adults': 3, 'travel': {'total_budget': 200}, 'accommodation': {'per_person_budget': 1.005},
            'other': {'total_budget': 0}, 'expected_currency': 'MYR'}
    assert client.post(base + '/plan', json=plan).status_code == 409
    saved = client.post(base + '/plan', json={**plan, 'expected_currency': 'USD'}).json()
    assert saved['travel'] == {'total_budget': 200, 'per_person_budget': 66.67}
    assert saved['accommodation']['total_budget'] == 3.03
    with Session(test_engine) as session:
        row = service.record_itinerary_expense(session, trip['id'], 1, ItineraryExpenseInput(
            category='travel', amount=250, description='Taxi', expense_date=date(2026, 12, 2)))
        assert row.currency == 'USD'
    summary = client.get(base + '/summary').json()
    assert summary['total_income'] == 40
    assert summary['travel_remaining']['amount'] == -50
    assert client.delete(base + f'/expenses/{row.expense_id}').status_code == 204
    assert client.get(base + '/summary').json()['travel_remaining']['amount'] == 200
    assert client.patch(f"/api/trips/{trip['id']}", json={'currency': 'MYR'}).status_code == 200
    quote = client.post('/api/budget/v1/recommendations/transport',
                        json={'trip_id': trip['id'], 'methods': ['train']}).json()
    assert quote['budget'] is None and quote['budget_status'] == 'unavailable'
    assert client.get(base + '/summary').json()['total_income'] == 0


def test_currency_migration_preserves_unknown_legacy_data(client: TestClient, trip: dict[str, Any], test_engine: Any) -> None:
    """Upgrade and downgrade an isolated regression database without guessing old currencies."""
    base = f"/api/budget/v1/{trip['id']}"
    plan = {'adults': 2, 'travel': {'total_budget': 200}, 'accommodation': {'total_budget': 0},
            'other': {'total_budget': 0}}
    assert client.post(base + '/plan', json=plan).status_code == 200
    assert client.post(base + '/expenses', json={
        'kind': 'expense', 'category': 'travel', 'amount': 80, 'description': 'Train'}).status_code == 201
    config = Config(str(Path(__file__).resolve().parents[2] / 'alembic.ini'))
    command.stamp(config, '0009_budget_currency')
    command.downgrade(config, '0008_budget_estimates')
    command.upgrade(config, 'head')
    assert client.get(base + '/plan').json()['currency_status'] == 'unavailable'
    entry = client.get(base + '/expenses').json()[0]
    assert entry['amount'] == 80 and entry['currency'] is None and entry['currency_status'] == 'unavailable'
    summary = client.get(base + '/summary').json()
    assert summary['total_expenses'] == 0 and summary['excluded_entry_count'] == 1
    assert summary['travel_remaining']['amount'] is None
    command.downgrade(config, '0008_budget_estimates')
    command.upgrade(config, 'head')
    assert client.get(base + '/expenses').json()[0]['amount'] == 80


def test_estimate_snapshot_rejects_stale_currency_and_keeps_compatibility(
    client: TestClient,
    trip: dict[str, Any],
    make_trip: Callable[..., dict[str, Any]],
    other_users_trip_id: int,
) -> None:
    """Stale snapshot forms return 409 without overwriting MYR history as USD."""
    base = f"/api/budget/v1/{trip['id']}"
    initial_response = client.post('/api/budget/v1/estimate', json={
        'trip_id': trip['id'],
        'transport_mode': 'train',
        'transport_price': 240,
        'accommodation_price_per_night': 180,
        'rooms': 1,
    })
    assert initial_response.status_code == 200, initial_response.text
    snapshot_a = initial_response.json()
    snapshot_a_id = snapshot_a['estimate_id']
    assert snapshot_a['currency'] == 'MYR'
    assert snapshot_a['transport']['amount'] == 240
    assert snapshot_a['accommodation']['amount'] == 720
    assert snapshot_a['total'] == 960
    history_before = [item['estimate_id'] for item in client.get(base + '/estimates').json()['items']]
    assert history_before == [snapshot_a_id]

    assert client.patch(f"/api/trips/{trip['id']}", json={'currency': 'USD'}).status_code == 200

    stale = client.post('/api/budget/v1/estimate', json={
        'trip_id': trip['id'],
        'transport_mode': 'train',
        'transport_price': 240,
        'accommodation_price_per_night': 180,
        'rooms': 1,
        'expected_currency': 'MYR',
    })
    assert stale.status_code == 409, stale.text
    assert stale.json() == {'detail': 'Trip currency changed. Reload the trip before saving.'}

    assert client.get(base).json() == snapshot_a
    assert [item['estimate_id'] for item in client.get(base + '/estimates').json()['items']] == history_before

    updated_usd = client.post('/api/budget/v1/estimate', json={
        'trip_id': trip['id'],
        'transport_mode': 'train',
        'transport_price': 60,
        'accommodation_price_per_night': 40,
        'rooms': 1,
        'expected_currency': 'USD',
    })
    assert updated_usd.status_code == 200, updated_usd.text
    snapshot_b = updated_usd.json()
    assert snapshot_b['estimate_id'] != snapshot_a_id
    assert snapshot_b['currency'] == 'USD'
    assert snapshot_b['transport']['amount'] == 60
    assert snapshot_b['accommodation']['nights'] == 4
    assert snapshot_b['accommodation']['amount'] == 160
    assert snapshot_b['total'] == 220
    assert client.get(base + f'/estimates/{snapshot_a_id}').json() == snapshot_a

    # Matching currency, omitted expected_currency, and explicit null remain accepted.
    myr_trip = make_trip(currency='MYR')
    assert client.post('/api/budget/v1/estimate', json={
        'trip_id': myr_trip['id'], 'transport_mode': 'train', 'transport_price': 120, 'expected_currency': 'MYR',
    }).status_code == 200
    assert client.post('/api/budget/v1/estimate', json={
        'trip_id': trip['id'], 'transport_mode': 'train', 'transport_price': 55,
    }).status_code == 200
    assert client.post('/api/budget/v1/estimate', json={
        'trip_id': trip['id'], 'transport_mode': 'train', 'transport_price': 55, 'expected_currency': None,
    }).status_code == 200

    # Lowercase currency codes fail request validation with 422.
    invalid_code = client.post('/api/budget/v1/estimate', json={
        'trip_id': trip['id'], 'transport_mode': 'train', 'expected_currency': 'myr',
    })
    assert invalid_code.status_code == 422

    # Unsupported destination keeps returning 422 before currency comparison.
    unsupported = make_trip(destination='Outside catalog', currency='MYR')
    unsupported_res = client.post('/api/budget/v1/estimate', json={
        'trip_id': unsupported['id'], 'transport_mode': 'train', 'expected_currency': 'USD',
    })
    assert unsupported_res.status_code == 422
    assert unsupported_res.json()['detail'] == 'Destination is not supported'

    # Unowned trips return 404 without revealing their actual currency.
    unowned = client.post('/api/budget/v1/estimate', json={
        'trip_id': other_users_trip_id, 'transport_mode': 'train', 'expected_currency': 'USD',
    })
    assert unowned.status_code == 404
    assert unowned.json() == {'detail': 'Trip not found'}

    # Unauthenticated requests continue to return 401.
    client.cookies.clear()
    unauthenticated = client.post('/api/budget/v1/estimate', json={
        'trip_id': trip['id'], 'transport_mode': 'train', 'expected_currency': 'USD',
    })
    assert unauthenticated.status_code == 401
