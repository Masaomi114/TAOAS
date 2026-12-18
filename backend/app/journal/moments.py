"""Member feed. Only an explicit publication exposes an entry or its photos."""

from sqlalchemy import func, update
from sqlmodel import Session, select

from app.journal.models import JournalEntry, JournalLike, JournalMoment, JournalPhoto
from app.journal.photos import InvalidPost, PHOTO_PATH
from app.journal.schemas import LikeRead, MomentPage, MomentRead
from app.users.service import get_user

PAGE_SIZE = 12


def set_visibility(session: Session, entry_id: int, user_id: int, visible: bool) -> None:
    """Run inside the owner's entry write transaction."""
    moment = session.get(JournalMoment, entry_id)
    if visible and moment is None:
        author = get_user(session, user_id)
        if author is None:
            raise InvalidPost("Account unavailable.")
        session.add(JournalMoment(entry_id=entry_id, author_name=author.name))
    elif not visible and moment is not None:
        session.delete(moment)


def feed(session: Session, user_id: int, page: int) -> MomentPage:
    """Page by publication time. Exclude notes, link codes and private photo paths."""
    rows = session.exec(
        select(JournalMoment, JournalEntry.text, JournalEntry.place_name, JournalEntry.photo_paths)
        .join(JournalEntry, JournalEntry.id == JournalMoment.entry_id)
        .order_by(JournalMoment.published_at.desc(), JournalMoment.entry_id.desc())
        .offset((page - 1) * PAGE_SIZE).limit(PAGE_SIZE + 1)
    ).all()
    visible = rows[:PAGE_SIZE]
    ids = [row[0].entry_id for row in visible]
    counts = dict(session.exec(
        select(JournalLike.entry_id, func.count(JournalLike.user_id))
        .where(JournalLike.entry_id.in_(ids)).group_by(JournalLike.entry_id)
    ).all())
    mine = set(session.exec(
        select(JournalLike.entry_id).where(JournalLike.entry_id.in_(ids), JournalLike.user_id == user_id)
    ))
    items = []
    for moment, text, place, paths in visible:
        photos = [
            f"/api/journal/moments/{moment.entry_id}/photos/{match[1]}"
            for path in paths if (match := PHOTO_PATH.fullmatch(path))
        ]
        items.append(MomentRead(
            entry_id=moment.entry_id, author_name=moment.author_name, published_at=moment.published_at,
            place_name=place, text=text, photo_paths=photos,
            liked=moment.entry_id in mine, like_count=counts.get(moment.entry_id, 0),
        ))
    return MomentPage(items=items, has_more=len(rows) > PAGE_SIZE)


def photo(session: Session, entry_id: int, photo_id: str) -> JournalPhoto | None:
    """Recheck visibility and photo ownership on every image request."""
    return session.exec(
        select(JournalPhoto).join(JournalMoment, JournalMoment.entry_id == JournalPhoto.entry_id)
        .where(JournalPhoto.entry_id == entry_id, JournalPhoto.id == photo_id)
    ).one_or_none()


def set_like(session: Session, entry_id: int, user_id: int, liked: bool) -> LikeRead | None:
    """Serialize changes on the moment so retries cannot duplicate a like."""
    result = session.execute(
        update(JournalMoment).where(JournalMoment.entry_id == entry_id).values(entry_id=entry_id)
    )
    if not result.rowcount:
        return None
    existing = session.get(JournalLike, (entry_id, user_id))
    if liked and existing is None:
        session.add(JournalLike(entry_id=entry_id, user_id=user_id))
    elif not liked and existing is not None:
        session.delete(existing)
    session.flush()
    count = session.exec(select(func.count()).select_from(JournalLike).where(JournalLike.entry_id == entry_id)).one()
    session.commit()
    return LikeRead(liked=liked, like_count=count)
