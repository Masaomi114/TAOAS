"""Install the preset Malaysia Travel Moments collection idempotently."""

import base64
import json
import secrets
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import func
from sqlmodel import Session, select

from app.core import db
from app.journal.models import JournalComment, JournalLike, JournalMoment, JournalPublicMoment
from app.journal.schemas import EntryCreate, JournalCreate
from app.journal.service import add_entry, create_journal
from app.trips.schemas import TripCreate
from app.trips.service import create_trip
from app.users.service import (
    EmailAlreadyRegisteredError,
    ensure_builtin_accounts,
    register_user,
)


def get_moments_data_dir() -> Path:
    """Return the bundled or source folder containing stories.json and photos."""
    bundle = getattr(sys, "_MEIPASS", None)
    if bundle:
        bundled = Path(bundle) / "scripts" / "moments_data"
        if bundled.is_dir():
            return bundled
    return Path(__file__).with_name("moments_data")


DATA = get_moments_data_dir()


def count_samples(session: Session) -> int:
    """Return the exact number of preset sample stories currently in the database."""
    total = session.exec(
        select(func.count())
        .select_from(JournalPublicMoment)
        .where(JournalPublicMoment.sample_topic.is_not(None))
    ).one()
    return int(total)


def register_sample_author(session: Session, name: str) -> int:
    """Register an isolated fictional author, picking a fresh address on collision.

    If a real user already registered `<name>@samples.invalid`, generate a new
    unique `@samples.invalid` address instead so the existing account is never
    reused or modified.
    """
    prefix = name.lower()
    candidate = f"{prefix}@samples.invalid"
    while True:
        try:
            user = register_user(session, candidate, secrets.token_urlsafe(32))
            return user.id
        except EmailAlreadyRegisteredError:
            candidate = f"{prefix}-{secrets.token_hex(4)}@samples.invalid"


def create_author(session: Session, name: str) -> tuple[int, int]:
    """Create a fictional author with no shared password or access to real trips."""
    user_id = register_sample_author(session, name)
    today = date.today()
    trip = create_trip(session, user_id, TripCreate(
        origin="Penang", destination="Kuala Lumpur", start_date=today,
        end_date=today + timedelta(days=3), travellers=2, budget=1500,
    ))
    book = create_journal(session, user_id, trip, JournalCreate(trip_id=trip.id, title="Malaysia"))
    return user_id, book.journal_id


def install_with_status(session: Session) -> tuple[int, int]:
    """Install preset stories when none exist and return `(added_count, present_count)`."""
    existing = count_samples(session)
    if existing > 0:
        return 0, existing

    data_dir = get_moments_data_dir()
    stories = json.loads((data_dir / "stories.json").read_text(encoding="utf-8"))
    ensure_builtin_accounts(session)
    authors = dict.fromkeys(story["author"] for story in stories)
    books = {name: create_author(session, name) for name in authors}
    now = datetime.now(timezone.utc)
    for index, story in enumerate(stories):
        name = story["author"]
        user_id, book_id = books[name]
        image = base64.b64encode((data_dir / story["image"]).read_bytes()).decode("ascii")
        entry = add_entry(session, user_id, book_id, EntryCreate(
            place_name=story["place"], text=story["title"] + "\n" + story["body"],
            photos=["data:image/jpeg;base64," + image], in_moments=True, public_moment=True,
        ))
        if entry is None:
            raise RuntimeError("Could not create a sample entry.")
        public = session.get(JournalPublicMoment, entry.entry_id)
        moment = session.get(JournalMoment, entry.entry_id)
        if public is None or moment is None:
            raise RuntimeError("Could not publish a sample entry.")
        public.sample_topic = story["topic"]
        public.photo_credit = f"{story['credit']} · {story['license']} · resized to WebP"
        public.source_url = story["source"]
        moment.author_name = name
        moment.published_at = now - timedelta(minutes=15 + index * 81)
        for liker in story["likes"]:
            session.add(JournalLike(entry_id=entry.entry_id, user_id=books[liker][0]))
        if comment := story.get("comment"):
            author = comment["author"]
            session.add(JournalComment(
                entry_id=entry.entry_id, user_id=books[author][0],
                author_name=author, text=comment["text"],
            ))
    session.commit()
    return len(stories), count_samples(session)


def install(session: Session) -> int:
    """Return zero on a repeat run. Never attach sample activity to existing posts."""
    added, _ = install_with_status(session)
    return added


def run_with_status() -> tuple[int, int]:
    """Keep service-level commits inside one transaction and return `(added, present)`."""
    db.create_db_and_tables()
    with db.engine.begin() as connection:
        with Session(bind=connection, join_transaction_mode="rollback_only") as session:
            return install_with_status(session)


def run() -> int:
    """Keep service-level commits inside a single transaction for the entire import."""
    added, _ = run_with_status()
    return added


def format_status(added: int, present: int) -> str:
    """Format an accurate summary of added or existing sample stories."""
    if added:
        return f"Added {added} sample stories ({present} present)."
    noun = "story" if present == 1 else "stories"
    return f"{present} sample {noun} already present. No changes."


def main() -> int:
    """Command-line entry point for `python -m scripts.seed_moments`."""
    added, present = run_with_status()
    print(format_status(added, present))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
