"""Read and write journals through their owning trip."""

from uuid import uuid4

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.itinerary.service import resolve_item_reference
from app.journal.models import (
    JournalAlbum, JournalAlbumPost, JournalBook, JournalEntry, JournalMoment,
    JournalPhoto, JournalPostShare, JournalPublicMoment, utc_now,
)
from app.journal.moments import set_visibility
from app.journal.photos import InvalidPost, PHOTO_PATH, replace_photos
from app.journal.schemas import (
    EntryCreate,
    EntryRead,
    EntryUpdate,
    ItemLinkStatus,
    JournalCreate,
    JournalRead,
    PingResponse,
    ShareRead,
)
from app.trips.schemas import TripRead
from app.trips.service import get_trip_for_user


class JournalAlreadyExists(Exception):
    """The trip already has a journal."""


def get_ping() -> PingResponse:
    """Confirm the journal service is available."""
    return PingResponse()


def _resolve_item_status(
    session: Session, trip: TripRead, item_id: int | None
) -> ItemLinkStatus:
    """Resolve one itinerary_item_id within the authorized trip without crashing on legacy <=0 IDs."""
    if item_id is None:
        return "unlinked"
    if item_id <= 0:
        return "missing"
    return resolve_item_reference(session, trip, item_id).status


def _resolve_entry_statuses(
    session: Session, trip: TripRead, entries: list[JournalEntry]
) -> dict[int | None, ItemLinkStatus]:
    """Deduplicate itinerary item resolution across all entries returned in one request."""
    unique_ids = {entry.itinerary_item_id for entry in entries}
    return {item_id: _resolve_item_status(session, trip, item_id) for item_id in unique_ids}


def _entry_read(
    entry: JournalEntry,
    *,
    in_moments: bool = False,
    public_moment: bool = False,
    share_link_active: bool = False,
    itinerary_item_status: ItemLinkStatus | None = None,
) -> EntryRead:
    return EntryRead(
        entry_id=entry.id,
        in_moments=in_moments,
        public_moment=public_moment,
        journal_id=entry.journal_id,
        text=entry.text,
        notes=entry.notes,
        place_name=entry.place_name,
        itinerary_item_id=entry.itinerary_item_id,
        itinerary_item_status=itinerary_item_status,
        photo_paths=entry.photo_paths,
        is_shared=entry.is_shared,
        share_link_active=share_link_active,
        order=entry.position,
        created_at=entry.created_at,
        updated_at=entry.updated_at,
    )


def _entries(session: Session, journal_id: int) -> list[JournalEntry]:
    query = select(JournalEntry).where(JournalEntry.journal_id == journal_id)
    return list(session.exec(query.order_by(JournalEntry.position, JournalEntry.id)).all())


def _book_for_trip(session: Session, trip_id: int) -> JournalBook | None:
    return session.exec(select(JournalBook).where(JournalBook.trip_id == trip_id)).one_or_none()


def _owned_book_and_trip(
    session: Session, user_id: int, journal_id: int
) -> tuple[JournalBook, TripRead] | None:
    book = session.get(JournalBook, journal_id)
    if book is None:
        return None
    trip = get_trip_for_user(session, book.trip_id, user_id)
    if trip is None:
        return None
    return book, trip


def _owned_book(session: Session, user_id: int, journal_id: int) -> JournalBook | None:
    owned = _owned_book_and_trip(session, user_id, journal_id)
    return owned[0] if owned is not None else None


def _lock_book(session: Session, journal_id: int) -> None:
    # A write locks the book for concurrent appends/reordering, including on SQLite.
    session.execute(update(JournalBook).where(JournalBook.id == journal_id).values(id=journal_id))


def create_journal(session: Session, user_id: int, trip: TripRead, data: JournalCreate) -> JournalRead:
    """Create a journal for a trip authorized by the router."""
    book = JournalBook(trip_id=trip.id, title=data.title)
    session.add(book)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        if _book_for_trip(session, trip.id) is not None:
            raise JournalAlreadyExists from None
        raise
    session.refresh(book)
    return JournalRead(journal_id=book.id, trip_id=trip.id, title=book.title, entries=[], created_at=book.created_at)


def get_journal_for_trip(session: Session, user_id: int, trip: TripRead) -> JournalRead | None:
    """Return an authorized trip's journal without creating one on read."""
    book = _book_for_trip(session, trip.id)
    if book is None:
        return None
    published = set(session.exec(
        select(JournalMoment.entry_id)
        .join(JournalEntry, JournalEntry.id == JournalMoment.entry_id)
        .where(JournalEntry.journal_id == book.id)
    ))
    public = set(session.exec(
        select(JournalPublicMoment.entry_id).where(JournalPublicMoment.entry_id.in_(published))
    ))
    active_shares = set(session.exec(
        select(JournalPostShare.entry_id)
        .join(JournalEntry, JournalEntry.id == JournalPostShare.entry_id)
        .where(JournalEntry.journal_id == book.id)
    ))
    entries = _entries(session, book.id)
    statuses = _resolve_entry_statuses(session, trip, entries)
    return JournalRead(
        journal_id=book.id, trip_id=trip.id, title=book.title,
        entries=[
            _entry_read(
                entry,
                in_moments=entry.id in published,
                public_moment=entry.id in public,
                share_link_active=entry.id in active_shares,
                itinerary_item_status=statuses[entry.itinerary_item_id],
            )
            for entry in entries
        ],
        created_at=book.created_at,
    )


def add_entry(session: Session, user_id: int, journal_id: int, data: EntryCreate) -> EntryRead | None:
    """Append a post to the owner's journal."""
    owned = _owned_book_and_trip(session, user_id, journal_id)
    if owned is None:
        return None
    _, trip = owned
    _lock_book(session, journal_id)
    status = _resolve_item_status(session, trip, data.itinerary_item_id)
    if data.verify_itinerary_item and data.itinerary_item_id is not None and status == "missing":
        raise InvalidPost("Selected itinerary stop does not belong to this trip.")
    entry = JournalEntry(
        journal_id=journal_id,
        position=len(_entries(session, journal_id)) + 1,
        **data.model_dump(exclude={"photos", "verify_itinerary_item", "in_moments", "public_moment"}),
    )
    if not entry.text.strip() and not data.photos:
        raise InvalidPost("Write something or add a photo.")
    session.add(entry)
    if data.photos is not None:
        session.flush()
        entry.photo_paths = replace_photos(session, entry.id, data.photos)
    elif any(PHOTO_PATH.fullmatch(path) for path in entry.photo_paths):
        raise InvalidPost("Use the photos field to attach managed photos.")
    session.flush()
    if data.in_moments or data.public_moment:
        set_visibility(session, entry.id, user_id, data.in_moments, data.public_moment)
    session.commit()
    session.refresh(entry)
    return _entry_read(
        entry, in_moments=data.in_moments, public_moment=data.public_moment,
        itinerary_item_status=status,
    )


def owned_entry(
    session: Session, user_id: int, entry_id: int, *, lock: bool = False,
) -> JournalEntry | None:
    """Authorize a post and optionally serialize a write with other journal writes."""
    entry = session.get(JournalEntry, entry_id)
    if entry is None or _owned_book(session, user_id, entry.journal_id) is None:
        return None
    if not lock:
        return entry
    journal_id, created_at = entry.journal_id, entry.created_at
    _lock_book(session, journal_id)
    current = session.get(JournalEntry, entry_id, populate_existing=True)
    if current is None or current.journal_id != journal_id or current.created_at != created_at:
        return None
    return current


def update_entry(session: Session, user_id: int, entry_id: int, data: EntryUpdate) -> EntryRead | None:
    """Update the supplied fields and move the post when order is supplied."""
    entry = owned_entry(session, user_id, entry_id, lock=True)
    if entry is None:
        return None
    owned = _owned_book_and_trip(session, user_id, entry.journal_id)
    if owned is None:
        return None
    _, trip = owned
    changes = data.model_dump(exclude_unset=True)
    verify_item = bool(changes.pop("verify_itinerary_item", False))
    target_item_id = changes.get("itinerary_item_id", entry.itinerary_item_id)
    target_status = _resolve_item_status(session, trip, target_item_id)
    if verify_item and target_item_id is not None and target_status == "missing":
        raise InvalidPost("Selected itinerary stop does not belong to this trip.")
    photos = changes.pop("photos", None)
    if photos is not None:
        changes["photo_paths"] = replace_photos(session, entry_id, photos)
    elif "photo_paths" in changes:
        if any(PHOTO_PATH.fullmatch(path) for path in changes["photo_paths"]):
            raise InvalidPost("Use the photos field to keep managed photos.")
        replace_photos(session, entry_id, [])
    if not changes.get("text", entry.text).strip() and not any(
        PHOTO_PATH.fullmatch(path) for path in changes.get("photo_paths", entry.photo_paths)
    ):
        raise InvalidPost("Write something or add a photo.")
    order = changes.pop("order", None)
    if order is not None:
        entries = [other for other in _entries(session, entry.journal_id) if other.id != entry_id]
        entries.insert(order - 1, entry)
        for position, item in enumerate(entries, start=1):
            item.position = position
    visibility = changes.pop("in_moments", None)
    public = changes.pop("public_moment", None)
    if visibility is not None or public is not None:
        visible = visibility if visibility is not None else session.get(JournalMoment, entry_id) is not None
        set_visibility(session, entry_id, user_id, visible, public)
    entry.sqlmodel_update(changes)
    entry.updated_at = utc_now()
    session.commit()
    session.refresh(entry)
    share = session.exec(
        select(JournalPostShare.entry_id).where(JournalPostShare.entry_id == entry_id)
    ).first()
    return _entry_read(
        entry,
        in_moments=session.get(JournalMoment, entry_id) is not None,
        public_moment=session.get(JournalPublicMoment, entry_id) is not None,
        share_link_active=share is not None,
        itinerary_item_status=target_status,
    )


def delete_entry(session: Session, user_id: int, entry_id: int) -> bool:
    """Delete a post and its dependent photos and shares, then close the order gap."""
    entry = owned_entry(session, user_id, entry_id, lock=True)
    if entry is None:
        return False
    journal_id = entry.journal_id
    selected = session.get(JournalAlbumPost, entry_id)
    code = selected.code if selected else None
    session.delete(entry)
    session.flush()
    if code and not session.exec(select(JournalAlbumPost.entry_id).where(JournalAlbumPost.code == code)).first():
        album = session.get(JournalAlbum, code)
        if album:
            session.delete(album)
    for position, remaining in enumerate(_entries(session, journal_id), start=1):
        remaining.position = position
    session.commit()
    return True


def read_photo(session: Session, user_id: int, photo_id: str) -> JournalPhoto | None:
    """Return photo bytes only to the owner of the post's trip."""
    entry_id = session.exec(
        select(JournalPhoto.entry_id).where(JournalPhoto.id == photo_id)
    ).one_or_none()
    entry = session.get(JournalEntry, entry_id) if entry_id is not None else None
    if entry is None or _owned_book(session, user_id, entry.journal_id) is None:
        return None
    return session.get(JournalPhoto, photo_id)


def share_entries(session: Session, user_id: int, journal_id: int, entry_ids: list[int]) -> ShareRead | None:
    """Preserve the existing owner-only preview of selected posts."""
    owned = _owned_book_and_trip(session, user_id, journal_id)
    if owned is None:
        return None
    _, trip = owned
    all_entries = _entries(session, journal_id)
    entries = {entry.id: entry for entry in all_entries}
    if any(entry_id not in entries for entry_id in entry_ids):
        return None
    chosen_entries = [entries[entry_id] for entry_id in dict.fromkeys(entry_ids)]
    statuses = _resolve_entry_statuses(session, trip, chosen_entries)
    selected = [
        _entry_read(
            entry,
            itinerary_item_status=statuses[entry.itinerary_item_id],
        ).model_copy(update={"is_shared": True})
        for entry in chosen_entries
    ]
    return ShareRead(share_id=str(uuid4()), entries=selected, created_at=utc_now())
