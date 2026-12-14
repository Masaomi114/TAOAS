"""Tests for the trips module's authorized input snapshot service."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlmodel import Session

from app.trips.schemas import TripInputSnapshot
from app.trips.service import (
    UnsupportedDestinationError,
    get_trip_snapshot_for_user,
)


def test_returns_public_snapshot_with_resolved_timezone(
    client: TestClient, test_engine: Engine, make_trip: Any
) -> None:
    """The owned trip is projected to the contract DTO without account fields."""
    trip = make_trip(destination="Kuching")
    with Session(test_engine) as session:
        snapshot = get_trip_snapshot_for_user(session, trip["id"], 1)

    assert isinstance(snapshot, TripInputSnapshot)
    assert snapshot.destination == "Kuching"
    assert snapshot.timezone == "Asia/Kuching"
    assert snapshot.updated_at.utcoffset().total_seconds() == 0
    assert not hasattr(snapshot, "user_id")


def test_missing_or_unowned_trip_returns_none(
    client: TestClient,
    test_engine: Engine,
    make_trip: Any,
    other_users_trip_id: int,
) -> None:
    """Missing and other-user trips share the same non-disclosing result."""
    own_trip = make_trip()
    with Session(test_engine) as session:
        assert get_trip_snapshot_for_user(session, 999999, 1) is None
        assert get_trip_snapshot_for_user(session, other_users_trip_id, 1) is None
        assert get_trip_snapshot_for_user(session, own_trip["id"], 999999) is None


def test_existing_trip_with_unsupported_destination_raises(
    client: TestClient, test_engine: Engine, make_trip: Any
) -> None:
    """An unsupported destination is not confused with a missing trip."""
    trip = make_trip(destination="Tokyo")
    with Session(test_engine) as session:
        with pytest.raises(UnsupportedDestinationError):
            get_trip_snapshot_for_user(session, trip["id"], 1)


def test_itinerary_catalog_destinations_get_a_snapshot(
    client: TestClient, test_engine: Engine, make_trip: Any
) -> None:
    """Destinations beyond the first six, such as Melaka and Miri, get a timezone."""
    melaka = make_trip(destination="Melaka, Malaysia")
    miri = make_trip(destination="Miri")
    with Session(test_engine) as session:
        assert get_trip_snapshot_for_user(session, melaka["id"], 1).timezone == "Asia/Kuala_Lumpur"
        assert get_trip_snapshot_for_user(session, miri["id"], 1).timezone == "Asia/Kuching"
