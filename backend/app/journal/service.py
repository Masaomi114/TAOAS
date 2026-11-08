"""Business logic for the journal module.

Functions marked "# STUB: replace with real implementation" do not use the
database. They return example data with FIXED ids (see contracts/journal.md):
the example journal has journal_id 1 with entries 1, 2 and 3, and a newly
added entry always gets entry_id 4. Nothing is saved between requests.

Each function already receives the database session and the user ID so the
real implementation can save data and check ownership without changing the
router.
"""

from datetime import datetime, timezone

from sqlmodel import Session

from app.journal.schemas import (
    EntryCreate,
    EntryRead,
    EntryUpdate,
    JournalCreate,
    JournalRead,
    PingResponse,
    ShareRead,
)
from app.trips.schemas import TripRead

# Fixed example ids used by the stub.
STUB_JOURNAL_ID = 1
STUB_NEW_ENTRY_ID = 4
STUB_SHARE_ID = "share-example-1"


def utc_now() -> datetime:
    """Return the current UTC time."""
    return datetime.now(timezone.utc)


def get_ping() -> PingResponse:
    """Return this module's availability response."""
    return PingResponse()


def _example_entries(destination: str) -> list[EntryRead]:
    """Return the three example entries of the example journal.

    # STUB: replace with real implementation
    """
    now = utc_now()
    texts = [
        (f"Arrived in {destination} and checked in.", None, None, []),
        (
            f"Walked through the old town of {destination}.",
            "Wear comfortable shoes.",
            1,
            ["photos/example/old-town.jpg"],
        ),
        ("Tried the local night market.", "Bring cash.", 5, []),
    ]
    entries = []
    for index, (text, notes, item_id, photos) in enumerate(texts, start=1):
        entries.append(
            EntryRead(
                entry_id=index,
                journal_id=STUB_JOURNAL_ID,
                text=text,
                notes=notes,
                itinerary_item_id=item_id,
                photo_paths=photos,
                is_shared=False,
                order=index,
                created_at=now,
                updated_at=now,
            )
        )
    return entries


def create_journal(
    session: Session, user_id: int, trip: TripRead, data: JournalCreate
) -> JournalRead:
    """Create an empty journal for a trip.

    # STUB: replace with real implementation
    Always returns journal_id 1 and saves nothing.
    """
    return JournalRead(
        journal_id=STUB_JOURNAL_ID,
        trip_id=trip.id,
        title=data.title,
        entries=[],
        created_at=utc_now(),
    )


def get_journal_for_trip(
    session: Session, user_id: int, trip: TripRead
) -> JournalRead | None:
    """Return the trip's journal with its entries, or None if it has none.

    # STUB: replace with real implementation
    Always returns the example journal (journal_id 1, entries 1-3).
    """
    return JournalRead(
        journal_id=STUB_JOURNAL_ID,
        trip_id=trip.id,
        title=f"My trip to {trip.destination}",
        entries=_example_entries(trip.destination),
        created_at=utc_now(),
    )


def _new_entry(journal_id: int, data: EntryCreate) -> EntryRead:
    """Build the entry the stub returns for a newly added entry (ID 4).

    # STUB: replace with real implementation
    """
    now = utc_now()
    return EntryRead(
        entry_id=STUB_NEW_ENTRY_ID,
        journal_id=journal_id,
        text=data.text,
        notes=data.notes,
        itinerary_item_id=data.itinerary_item_id,
        photo_paths=data.photo_paths,
        is_shared=False,
        order=STUB_NEW_ENTRY_ID,
        created_at=now,
        updated_at=now,
    )


def add_entry(
    session: Session, user_id: int, journal_id: int, data: EntryCreate
) -> EntryRead | None:
    """Add an entry at the end of a journal.

    Returns None when the journal does not exist or is not the user's.
    # STUB: replace with real implementation
    Only journal_id 1 exists; the new entry always gets entry_id 4.
    """
    if journal_id != STUB_JOURNAL_ID:
        return None
    return _new_entry(journal_id, data)


def _find_example_entry(entry_id: int) -> EntryRead | None:
    """Return the example entry with this ID, including the "new" entry 4.

    # STUB: replace with real implementation
    """
    entries = _example_entries("your destination")
    entries.append(_new_entry(STUB_JOURNAL_ID, EntryCreate(text="A new journal entry.")))
    return next((entry for entry in entries if entry.entry_id == entry_id), None)


def update_entry(
    session: Session, user_id: int, entry_id: int, data: EntryUpdate
) -> EntryRead | None:
    """Change the fields sent in data.

    Returns None when the entry does not exist or is not the user's.
    # STUB: replace with real implementation
    Only entries 1-4 exist; changes are not saved.
    """
    entry = _find_example_entry(entry_id)
    if entry is None:
        return None
    changes = data.model_dump(exclude_unset=True)
    updated = entry.model_copy(update=changes)
    updated.updated_at = utc_now()
    return updated


def share_entries(
    session: Session, user_id: int, journal_id: int, entry_ids: list[int]
) -> ShareRead | None:
    """Share only the selected entries and mark them as shared.

    Returns None when the journal or any selected entry is not found.
    # STUB: replace with real implementation
    Uses the example journal (entries 1-3) and always returns share-example-1.
    """
    if journal_id != STUB_JOURNAL_ID:
        return None
    entries_by_id = {entry.entry_id: entry for entry in _example_entries("your destination")}
    if any(entry_id not in entries_by_id for entry_id in entry_ids):
        return None

    selected = []
    for entry_id in dict.fromkeys(entry_ids):  # keeps order, drops duplicates
        selected.append(entries_by_id[entry_id].model_copy(update={"is_shared": True}))
    return ShareRead(share_id=STUB_SHARE_ID, entries=selected, created_at=utc_now())
