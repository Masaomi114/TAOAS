"""The demo data script (scripts/seed_demo.py), run against the temporary test database."""

from datetime import date, timedelta

import pytest
from sqlalchemy.engine import Engine
from sqlmodel import Session, select

from app.trips.schemas import TripCreate
from app.trips.service import create_trip, get_trip_for_user, list_trips
from app.users.models import User  # test setup only
from scripts import seed_demo

TODAY = date(2026, 11, 2)
# Open-Meteo forecasts reach 14 days ahead (today plus 13 more days).
FORECAST_HORIZON_DAYS = 14


def seed(engine: Engine, reset: bool = False) -> seed_demo.SeedSummary:
    """Create the tables like the app does, then seed with a fixed "today"."""
    seed_demo.db.create_db_and_tables()
    with Session(engine) as session:
        return seed_demo.seed_demo_trips(session, reset=reset, today=TODAY)


def test_creates_the_shared_demo_scenario_and_two_smaller_trips(test_engine: Engine) -> None:
    """Penang (George Town) to Langkawi in 3 days, for 3 days, plus Ipoh and Melaka."""
    summary = seed(test_engine)
    assert len(summary.created) == 3
    assert summary.updated == []

    main_trip = summary.trips[0]
    assert (main_trip.origin, main_trip.destination) == ("George Town", "Langkawi")
    assert main_trip.start_date == TODAY + timedelta(days=3)
    assert main_trip.end_date == TODAY + timedelta(days=5)  # 3 days, both ends counted
    assert main_trip.travellers == 2
    assert main_trip.budget == 1500.0
    assert main_trip.currency == "MYR"
    assert main_trip.interests == ["nature", "local food", "culture"]
    assert main_trip.user_id == seed_demo.TEST_USER_ID

    destinations = [trip.destination for trip in summary.trips]
    assert destinations == ["Langkawi", "Ipoh", "Melaka"]


def test_every_trip_is_inside_the_weather_forecast_horizon(test_engine: Engine) -> None:
    """Weather stays available: no trip starts today or ends after the horizon."""
    for trip in seed(test_engine).trips:
        assert trip.start_date > TODAY
        assert trip.end_date < TODAY + timedelta(days=FORECAST_HORIZON_DAYS)


def test_running_twice_creates_no_duplicates(test_engine: Engine) -> None:
    """The second run refreshes the same three trips instead of adding new ones."""
    first = seed(test_engine)
    second = seed(test_engine)

    assert second.created == []
    assert sorted(trip.id for trip in second.updated) == sorted(trip.id for trip in first.created)
    with Session(test_engine) as session:
        assert len(list_trips(session, seed_demo.TEST_USER_ID)) == 3


def test_a_later_run_moves_the_dates_to_the_new_today(test_engine: Engine) -> None:
    """Running it again on the demo day keeps the weather inside the horizon."""
    seed(test_engine)
    later = TODAY + timedelta(days=10)
    with Session(test_engine) as session:
        summary = seed_demo.seed_demo_trips(session, today=later)
    assert summary.trips[0].start_date == later + timedelta(days=3)


def test_reset_deletes_the_test_users_other_trips(test_engine: Engine) -> None:
    """--reset removes every trip of the test user, then adds the demo trips."""
    seed(test_engine)
    with Session(test_engine) as session:
        create_trip(
            session,
            seed_demo.TEST_USER_ID,
            TripCreate(
                origin="Kuala Lumpur",
                destination="Singapore",
                start_date=TODAY,
                end_date=TODAY,
                budget=100,
            ),
        )

    summary = seed(test_engine, reset=True)
    assert summary.deleted == 4
    assert len(summary.created) == 3
    with Session(test_engine) as session:
        destinations = sorted(trip.destination for trip in list_trips(session, seed_demo.TEST_USER_ID))
    assert destinations == ["Ipoh", "Langkawi", "Melaka"]


def test_main_prints_a_summary_and_keeps_other_users_trips(
    other_users_trip_id: int, test_engine: Engine, capsys: pytest.CaptureFixture[str]
) -> None:
    """python -m scripts.seed_demo --reset only touches the test user's trips."""
    assert seed_demo.main(["--reset"]) == 0

    output = capsys.readouterr().out
    assert "Created 3 trip(s)" in output
    assert "George Town -> Langkawi" in output
    assert "Added 20 preset Travel Moments post(s) (20 present)." in output
    with Session(test_engine) as session:
        other = session.exec(select(User).where(User.email == "other@example.com")).one()
        assert get_trip_for_user(session, other_users_trip_id, user_id=other.id) is not None

    assert seed_demo.main([]) == 0
    second_output = capsys.readouterr().out
    assert "Created 0 trip(s), refreshed 3" in second_output
    assert "Preset Travel Moments posts: 20 already present." in second_output
