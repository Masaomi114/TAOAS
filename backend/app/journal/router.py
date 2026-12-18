"""HTTP endpoints for the journal module."""

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response, status
from fastapi.responses import HTMLResponse
from sqlmodel import Session, select

from app.core.auth import get_current_user, optional_user
from app.core.db import get_session
from app.journal import albums, captions, moments, service, shares
from app.journal.models import JournalAlbumPhoto, JournalAlbumPost, JournalComment, JournalMoment, JournalPostShare, JournalSharedPhoto
from app.journal.photos import InvalidPost, photo_archive
from app.journal.schemas import (
    AlbumRequest,
    CaptionRead,
    CommentCreate,
    CommentRead,
    CaptionRequest,
    EntryCreate,
    EntryRead,
    EntryUpdate,
    JournalCreate,
    JournalRead,
    LikeRead,
    LikeRequest,
    MomentPage,
    PingResponse,
    PostShareLink,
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


@router.get(
    "/entries/{entry_id}/photos.zip",
    response_class=Response,
    responses={200: {"content": {"application/zip": {}}}},
)
def download_post_photos(
    entry_id: int,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> Response:
    """Download a ZIP of an owned post's photos."""
    entry = service.owned_entry(session, current_user.id, entry_id)
    if entry is None:
        raise HTTPException(status_code=404, detail=ENTRY_NOT_FOUND)
    try:
        archive = photo_archive(session, entry_id, entry.photo_paths)
    except InvalidPost:
        raise HTTPException(status_code=404, detail="A photo is no longer available.") from None
    return Response(
        archive,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="taoas-post-{entry_id}-photos.zip"',
            "Cache-Control": "private, no-store",
        },
    )


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the journal router is available."""
    return service.get_ping()


@router.post("/trip/{trip_id}/caption", response_model=CaptionRead)
def create_caption(
    trip_id: int,
    data: CaptionRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> CaptionRead:
    """Generate an unsaved draft for an owned trip."""
    get_trip_or_404(session, trip_id, current_user)
    session.rollback()
    try:
        return CaptionRead(caption=captions.generate_caption(data.place, data.details))
    except captions.CaptionUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from None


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


@router.get("/entries/{entry_id}/share-link", response_model=PostShareLink)
def get_post_share(
    entry_id: int, response: Response,
    session: Session = Depends(get_session), user: UserRead = Depends(get_current_user),
) -> PostShareLink:
    result = shares.owner_share(session, user.id, entry_id)
    if result is None:
        raise HTTPException(status_code=404, detail=ENTRY_NOT_FOUND)
    _, share = result
    response.headers["Cache-Control"] = "private, no-store"
    return PostShareLink(url=f"/api/journal/shared/{share.code}" if share else None)


@router.post("/entries/{entry_id}/share-link", response_model=PostShareLink)
def create_post_share(
    entry_id: int, response: Response,
    session: Session = Depends(get_session), user: UserRead = Depends(get_current_user),
) -> PostShareLink:
    result = shares.owner_share(session, user.id, entry_id, lock=True)
    if result is None:
        raise HTTPException(status_code=404, detail=ENTRY_NOT_FOUND)
    entry, share = result
    if share is None:
        share = shares.create_share(session, entry)
    response.headers["Cache-Control"] = "private, no-store"
    return PostShareLink(url=f"/api/journal/shared/{share.code}")


@router.delete("/entries/{entry_id}/share-link", status_code=204)
def revoke_post_share(
    entry_id: int, session: Session = Depends(get_session),
    user: UserRead = Depends(get_current_user),
) -> None:
    result = shares.owner_share(session, user.id, entry_id, lock=True)
    if result is None:
        raise HTTPException(status_code=404, detail=ENTRY_NOT_FOUND)
    _, share = result
    if share is not None:
        session.delete(share)
        session.commit()


PUBLIC_SHARE_HEADERS = {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
}


def share_not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="Share not found", headers=PUBLIC_SHARE_HEADERS)


@router.get("/shared/{code}", response_class=HTMLResponse)
def public_post_share(
    code: str = Path(pattern=r"^[A-Za-z0-9_-]{43}$"), session: Session = Depends(get_session),
) -> HTMLResponse:
    share = session.get(JournalPostShare, code)
    if share is None:
        raise share_not_found()
    positions = list(session.exec(
        select(JournalSharedPhoto.position)
        .where(JournalSharedPhoto.share_code == code)
        .order_by(JournalSharedPhoto.position)
    ))
    return HTMLResponse(shares.render_share(share, positions), headers=PUBLIC_SHARE_HEADERS)


@router.get("/shared/{code}/photos/{position}", response_class=Response,
            responses={200: {"content": {"image/webp": {}}}})
def public_post_photo(
    position: int, code: str = Path(pattern=r"^[A-Za-z0-9_-]{43}$"),
    session: Session = Depends(get_session),
) -> Response:
    photo = session.get(JournalSharedPhoto, (code, position))
    if photo is None:
        raise share_not_found()
    return Response(photo.contents, media_type=photo.mime_type, headers=PUBLIC_SHARE_HEADERS)


@router.get("/moments", response_model=MomentPage)
def list_moments(
    response: Response, page: int = Query(1, ge=1, le=1000000),
    session: Session = Depends(get_session), user: UserRead | None = Depends(optional_user),
) -> MomentPage:
    """List posts available to this viewer, newest first."""
    response.headers["Cache-Control"] = "private, no-store"
    return moments.feed(session, user.id if user else None, page)


@router.get("/moments/{entry_id}/photos/{photo_id}", response_class=Response,
            responses={200: {"content": {"image/webp": {}}}})
def moment_photo(
    entry_id: int, photo_id: str = Path(pattern=r"^[0-9a-f]{32}$"),
    session: Session = Depends(get_session), user: UserRead | None = Depends(optional_user),
) -> Response:
    """Serve a member photo only while the post is visible."""
    photo = moments.photo(session, entry_id, photo_id, guest=user is None)
    if photo is None:
        raise HTTPException(status_code=404, detail="Photo not found")
    return Response(photo.contents, media_type=photo.mime_type, headers={
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    })


@router.patch("/moments/{entry_id}/like", response_model=LikeRead)
def like_moment(
    entry_id: int, data: LikeRequest,
    session: Session = Depends(get_session), user: UserRead = Depends(get_current_user),
) -> LikeRead:
    """Set the signed-in member's like on a visible post."""
    result = moments.set_like(session, entry_id, user.id, data.liked)
    if result is None:
        raise HTTPException(status_code=404, detail=ENTRY_NOT_FOUND)
    return result


@router.get("/moments/{entry_id}/comments", response_model=list[CommentRead])
def list_comments(
    entry_id: int, response: Response,
    session: Session = Depends(get_session), user: UserRead = Depends(get_current_user),
) -> list[CommentRead]:
    """Only members may read the conversation."""
    if session.get(JournalMoment, entry_id) is None:
        raise HTTPException(status_code=404, detail=ENTRY_NOT_FOUND)
    response.headers["Cache-Control"] = "private, no-store"
    rows = session.exec(select(JournalComment).where(
        JournalComment.entry_id == entry_id,
    ).order_by(JournalComment.id.desc()))
    return [CommentRead.model_validate(row, from_attributes=True) for row in rows]


@router.post("/moments/{entry_id}/comments", status_code=201, response_model=CommentRead)
def add_comment(
    entry_id: int, data: CommentCreate,
    session: Session = Depends(get_session), user: UserRead = Depends(get_current_user),
) -> CommentRead:
    """The server supplies the display name and account ID."""
    if not moments.lock_moment(session, entry_id):
        raise HTTPException(status_code=404, detail=ENTRY_NOT_FOUND)
    comment = JournalComment(entry_id=entry_id, user_id=user.id, author_name=user.name, text=data.text)
    session.add(comment)
    session.flush()
    result = CommentRead.model_validate(comment, from_attributes=True)
    session.commit()
    return result


@router.get("/{journal_id}/album-link")
def get_album_link(
    journal_id: int, response: Response,
    session: Session = Depends(get_session), user: UserRead = Depends(get_current_user),
) -> PostShareLink:
    """Look up the owner's active album."""
    result = albums.owner_album(session, user.id, journal_id)
    if result is None:
        raise HTTPException(404, JOURNAL_NOT_FOUND)
    _, album = result
    response.headers["Cache-Control"] = "private, no-store"
    return PostShareLink(url=f"/api/journal/albums/{album.code}" if album else None)


@router.post("/{journal_id}/album-link")
def create_album_link(
    journal_id: int, data: AlbumRequest, response: Response,
    session: Session = Depends(get_session), user: UserRead = Depends(get_current_user),
) -> PostShareLink:
    """Publish only the versions previewed by this owner."""
    result = albums.owner_album(session, user.id, journal_id, lock=True)
    if result is None:
        raise HTTPException(404, JOURNAL_NOT_FOUND)
    book, album = result
    if album:
        raise HTTPException(409, "A trip link already exists. Reload to manage it.")
    try:
        code = albums.create_album(session, book, data)
    except albums.AlbumChanged as exc:
        session.rollback()
        raise HTTPException(409, "Posts changed. Reload and preview the trip again.") from exc
    response.headers["Cache-Control"] = "private, no-store"
    return PostShareLink(url=f"/api/journal/albums/{code}")


@router.delete("/{journal_id}/album-link", status_code=204)
def revoke_album_link(
    journal_id: int,
    session: Session = Depends(get_session), user: UserRead = Depends(get_current_user),
) -> None:
    """Remove this album without changing any individual link."""
    result = albums.owner_album(session, user.id, journal_id, lock=True)
    if result is None:
        raise HTTPException(404, JOURNAL_NOT_FOUND)
    _, album = result
    if album:
        session.delete(album)
        session.commit()


@router.get("/albums/{code}", response_class=HTMLResponse)
def public_album(code: str, session: Session = Depends(get_session)) -> HTMLResponse:
    page = albums.render_album(session, code)
    if page is None:
        raise share_not_found()
    return HTMLResponse(page, headers=PUBLIC_SHARE_HEADERS)


@router.get("/albums/{code}/photos/{post}/{position}", response_class=Response)
def public_album_photo(
    code: str, post: int, position: int, session: Session = Depends(get_session),
) -> Response:
    photo = session.exec(
        select(JournalAlbumPhoto).join(JournalAlbumPost).where(
            JournalAlbumPost.code == code, JournalAlbumPost.position == post,
            JournalAlbumPhoto.position == position,
        )
    ).one_or_none()
    if photo is None:
        raise share_not_found()
    return Response(photo.contents, media_type=photo.mime_type, headers=PUBLIC_SHARE_HEADERS)
