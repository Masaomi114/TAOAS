"""HTTP endpoints for the journal module."""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlmodel import Session

from app.core.auth import get_current_user
from app.core.db import get_session
from app.journal import service
from app.journal.photos import InvalidPost
from app.journal.schemas import (
    EntryCreate,
    EntryRead,
    EntryUpdate,
    JournalCreate,
    JournalRead,
    PingResponse,
    ShareRead,
    ShareRequest,
)
from app.trips.schemas import TripRead
from app.trips.service import get_trip_for_user
from app.users.schemas import UserRead

router = APIRouter(prefix="/api/journal", tags=["journal"])

TRIP_NOT_FOUND = "Trip not found"
JOURNAL_NOT_FOUND = "Journal not found"
ENTRY_NOT_FOUND = "Entry not found"


def get_trip_or_404(session: Session, trip_id: int, user: UserRead) -> TripRead:
    """Return the user's trip, or stop the request with 404."""
    trip = get_trip_for_user(session, trip_id, user.id)
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    return trip


@router.get("/photos/{photo_id}", response_class=Response, responses={200: {"content": {"image/webp": {}}}})
def read_photo(
    photo_id: str,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> Response:
    """Serve private photo bytes to the trip owner."""
    photo = service.read_photo(session, current_user.id, photo_id)
    if photo is None:
        raise HTTPException(status_code=404, detail="Photo not found")
    return Response(
        photo.contents, media_type=photo.mime_type,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the journal router is available."""
    return service.get_ping()


@router.post("", response_model=JournalRead, status_code=status.HTTP_201_CREATED)
def create_journal(
    data: JournalCreate,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> JournalRead:
    """Create a journal for one of the current user's trips."""
    trip = get_trip_or_404(session, data.trip_id, current_user)
    try:
        return service.create_journal(session, current_user.id, trip, data)
    except service.JournalAlreadyExists:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Journal already exists for this trip",
        ) from None


@router.get("/trip/{trip_id}", response_model=JournalRead)
def get_journal_for_trip(
    trip_id: int,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> JournalRead:
    """Return the trip's journal and its entries."""
    trip = get_trip_or_404(session, trip_id, current_user)
    journal = service.get_journal_for_trip(session, current_user.id, trip)
    if journal is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=JOURNAL_NOT_FOUND)
    return journal


@router.post(
    "/{journal_id}/entries", response_model=EntryRead, status_code=status.HTTP_201_CREATED
)
def add_entry(
    journal_id: int,
    data: EntryCreate,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> EntryRead:
    """Add an entry to the end of a journal."""
    try:
        entry = service.add_entry(session, current_user.id, journal_id, data)
    except InvalidPost as exc:
        session.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from None
    if entry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=JOURNAL_NOT_FOUND)
    return entry


@router.delete("/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(
    entry_id: int,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> None:
    """Permanently remove one owned post, its photos, and any share link."""
    if not service.delete_entry(session, current_user.id, entry_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=ENTRY_NOT_FOUND)


@router.patch("/entries/{entry_id}", response_model=EntryRead)
def update_entry(
    entry_id: int,
    data: EntryUpdate,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> EntryRead:
    """Edit an entry, including is_shared and order."""
    try:
        entry = service.update_entry(session, current_user.id, entry_id, data)
    except InvalidPost as exc:
        session.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from None
    if entry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=ENTRY_NOT_FOUND)
    return entry


@router.post(
    "/{journal_id}/share", response_model=ShareRead, status_code=status.HTTP_201_CREATED
)
def share_entries(
    journal_id: int,
    data: ShareRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> ShareRead:
    """Share only the selected entries."""
    share = service.share_entries(session, current_user.id, journal_id, data.entry_ids)
    if share is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{JOURNAL_NOT_FOUND} or {ENTRY_NOT_FOUND.lower()}",
        )
    return share
