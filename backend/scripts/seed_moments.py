"""Install the optional Malaysia Travel Moments collection in a demo database."""

import base64
import json
import secrets
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from sqlmodel import Session, select

from app.core import db
from app.journal.models import JournalComment, JournalLike, JournalMoment, JournalPublicMoment
from app.journal.schemas import EntryCreate, JournalCreate
from app.journal.service import add_entry, create_journal
from app.trips.schemas import TripCreate
from app.trips.service import create_trip
from app.users.service import ensure_test_user, get_user, register_user

DATA = Path(__file__).with_name("moments_data")


def create_author(session: Session, name: str) -> tuple[int, int]:
    """Create a fictional author with no shared password or access to real trips."""
    user = register_user(session, f"{name.lower()}@samples.invalid", secrets.token_urlsafe(32))
    today = date.today()
    trip = create_trip(session, user.id, TripCreate(
        origin="Penang", destination="Kuala Lumpur", start_date=today,
        end_date=today + timedelta(days=3), travellers=2, budget=1500,
    ))
    book = create_journal(session, user.id, trip, JournalCreate(trip_id=trip.id, title="Malaysia"))
    return user.id, book.journal_id


def install(session: Session) -> int:
    """Return zero on a repeat run. Never attach sample activity to existing posts."""
    if session.exec(select(JournalPublicMoment.entry_id).where(
        JournalPublicMoment.sample_topic.is_not(None)
    )).first() is not None:
        return 0

    stories = json.loads((DATA / "stories.json").read_text(encoding="utf-8"))
    if get_user(session, 1) is None:
        ensure_test_user(session)
    authors = dict.fromkeys(story["author"] for story in stories)
    books = {name: create_author(session, name) for name in authors}
    now = datetime.now(timezone.utc)
    for index, story in enumerate(stories):
        name = story["author"]
        user_id, book_id = books[name]
        image = base64.b64encode((DATA / story["image"]).read_bytes()).decode("ascii")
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
    return len(stories)


def run() -> int:
    """Keep service-level commits inside a single transaction for the entire import."""
    db.create_db_and_tables()
    with db.engine.begin() as connection:
        with Session(bind=connection, join_transaction_mode="rollback_only") as session:
            return install(session)


if __name__ == "__main__":
    count = run()
    print(f"Added {count} sample stories." if count else "Samples already present. No changes.")
