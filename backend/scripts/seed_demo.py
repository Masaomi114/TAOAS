"""Create demo trips for the demo account test@taoas.local (ID 1).

Run from the backend/ folder:

    python -m scripts.seed_demo            # add the demo trips (safe to repeat)
    python -m scripts.seed_demo --reset    # delete the test user's trips first

The trips are saved with the trips module's service functions, the same ones
POST /api/trips uses, so this script never writes to a table directly.
This is integration-lead infrastructure, not a feature module, so it may use
create_trip, list_trips, update_trip, delete_trip (app.trips.service) and
ensure_test_user (app.users.service); contracts/trips.md and
contracts/users.md allow this for scripts in backend/scripts/.
Dates are counted from today, so every trip stays inside the 14-day weather
forecast horizon on the day of the demo.

Running it again does not create duplicates: a demo trip that already exists
(same origin, destination and request text) is updated to today's dates.
"""

import argparse
from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlmodel import Session

from app.core import db
from app.trips.schemas import TripCreate, TripRead, TripUpdate
from app.trips.service import create_trip, delete_trip, list_trips, update_trip
from app.users.service import ensure_test_user
from scripts import seed_moments

# The demo account created at startup by ensure_test_user().
TEST_USER_ID = 1


@dataclass(frozen=True)
class DemoTrip:
    """One demo trip; dates are given as days from today."""

    origin: str
    destination: str
    starts_in_days: int
    length_in_days: int
    travellers: int
    budget: float
    interests: list[str]
    request_text: str
    currency: str = "MYR"

    def to_create(self, today: date) -> TripCreate:
        """Build the request body POST /api/trips would receive."""
        start_date = today + timedelta(days=self.starts_in_days)
        end_date = start_date + timedelta(days=self.length_in_days - 1)
        return TripCreate(
            origin=self.origin,
            destination=self.destination,
            start_date=start_date,
            end_date=end_date,
            travellers=self.travellers,
            budget=self.budget,
            currency=self.currency,
            interests=list(self.interests),
            request_text=self.request_text,
        )


# The first trip is the shared demo scenario used by every module.
DEMO_TRIPS: list[DemoTrip] = [
    DemoTrip(
        origin="George Town",
        destination="Langkawi",
        starts_in_days=3,
        length_in_days=3,
        travellers=2,
        budget=1500.0,
        interests=["nature", "local food", "culture"],
        request_text=(
            "Demo: a relaxed 3-day island trip from Penang (George Town) to "
            "Langkawi for two, with nature, local food and culture."
        ),
    ),
    DemoTrip(
        origin="Kuala Lumpur",
        destination="Ipoh",
        starts_in_days=6,
        length_in_days=1,
        travellers=1,
        budget=200.0,
        interests=["local food", "culture"],
        request_text="Demo: a day trip to Ipoh for white coffee and the old town.",
    ),
    DemoTrip(
        origin="Kuala Lumpur",
        destination="Melaka",
        starts_in_days=9,
        length_in_days=2,
        travellers=2,
        budget=700.0,
        interests=["culture", "local food"],
        request_text="Demo: two days in Melaka for heritage streets and night market food.",
    ),
]


@dataclass
class SeedSummary:
    """What a seeding run did, for printing and for tests."""

    deleted: int = 0
    created: list[TripRead] = field(default_factory=list)
    updated: list[TripRead] = field(default_factory=list)
    moments_added: int = 0
    moments_present: int = 0

    @property
    def trips(self) -> list[TripRead]:
        """Every demo trip, created or updated, sorted by start date."""
        return sorted(self.created + self.updated, key=lambda trip: trip.start_date)


def find_existing_demo_trip(trips: list[TripRead], demo: DemoTrip) -> TripRead | None:
    """Return the user's trip that was created from this demo trip, if any."""
    for trip in trips:
        if (
            trip.origin == demo.origin
            and trip.destination == demo.destination
            and trip.request_text == demo.request_text
        ):
            return trip
    return None


def seed_demo_trips(session: Session, reset: bool = False, today: date | None = None) -> SeedSummary:
    """Create (or refresh) the demo trips for the test user.

    reset=True first deletes every trip of the test user.
    today can be set by tests; it defaults to the real date.
    """
    if today is None:
        today = date.today()
    ensure_test_user(session)
    summary = SeedSummary()

    if reset:
        for trip in list_trips(session, TEST_USER_ID):
            if delete_trip(session, trip.id, TEST_USER_ID):
                summary.deleted += 1

    existing_trips = list_trips(session, TEST_USER_ID)
    for demo in DEMO_TRIPS:
        data = demo.to_create(today)
        existing = find_existing_demo_trip(existing_trips, demo)
        if existing is None:
            summary.created.append(create_trip(session, TEST_USER_ID, data))
        else:
            changes = TripUpdate(**data.model_dump())
            updated = update_trip(session, existing.id, TEST_USER_ID, changes)
            if updated is not None:
                summary.updated.append(updated)
    return summary


def format_summary(summary: SeedSummary) -> str:
    """Turn a SeedSummary into the text printed at the end of a run."""
    lines = ["TAOAS demo data"]
    if summary.deleted:
        lines.append(f"  Deleted {summary.deleted} existing trip(s) of the test user (--reset).")
    lines.append(
        f"  Created {len(summary.created)} trip(s), "
        f"refreshed {len(summary.updated)} existing demo trip(s)."
    )
    for trip in summary.trips:
        lines.append(
            f"  - #{trip.id} {trip.origin} -> {trip.destination}: "
            f"{trip.start_date.isoformat()} to {trip.end_date.isoformat()}, "
            f"{trip.travellers} traveller(s), {trip.currency} {trip.budget:,.0f}"
        )
    if summary.moments_added:
        lines.append(
            f"  Added {summary.moments_added} preset Travel Moments post(s) "
            f"({summary.moments_present} present)."
        )
    else:
        lines.append(
            f"  Preset Travel Moments posts: {summary.moments_present} already present."
        )
    lines.append("Open the app and sign in as test@taoas.local to see them.")
    return "\n".join(lines)


def run(reset: bool = False) -> SeedSummary:
    """Seed the database the app is configured to use (DATABASE_URL)."""
    # Same startup helper as the app: Oracle checks Alembic head without creating tables.
    db.create_db_and_tables()
    with Session(db.engine) as session:
        summary = seed_demo_trips(session, reset=reset)
    summary.moments_added, summary.moments_present = seed_moments.run_with_status()
    return summary


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point: python -m scripts.seed_demo [--reset]."""
    parser = argparse.ArgumentParser(description="Create demo trips for the TAOAS test user.")
    parser.add_argument(
        "--reset",
        action="store_true",
        help="delete all of the test user's trips before adding the demo trips",
    )
    args = parser.parse_args(argv)
    summary = run(reset=args.reset)
    print(format_summary(summary))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
