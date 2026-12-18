"""Member feed. Only an explicit publication exposes an entry or its photos."""

from sqlalchemy import func, update
from sqlmodel import Session, select

from app.journal.models import JournalComment, JournalPublicMoment, JournalEntry, JournalLike, JournalMoment, JournalPhoto
from app.journal.photos import InvalidPost, PHOTO_PATH
from app.journal.schemas import LikeRead, MomentPage, MomentRead
from app.users.service import get_user

PAGE_SIZE = 24


def set_visibility(session: Session, entry_id: int, user_id: int, visible: bool, public: bool | None = None) -> None:
    """Run inside the owner's entry write transaction."""
    if public and not visible:
        raise InvalidPost("Choose Travel Moments before publishing to guests.")
    moment = session.get(JournalMoment, entry_id)
    if visible and moment is None:
        author = get_user(session, user_id)
        if author is None:
            raise InvalidPost("Account unavailable.")
        session.add(JournalMoment(entry_id=entry_id, author_name=author.name))
    elif not visible and moment is not None:
        session.delete(moment)
    if visible and public is not None:
        session.flush()
        current = session.get(JournalPublicMoment, entry_id)
        if public and current is None:
            session.add(JournalPublicMoment(entry_id=entry_id))
        elif not public and current is not None:
            session.delete(current)


def feed(session: Session, user_id: int | None, page: int) -> MomentPage:
    """Page by publication time. Exclude notes, link codes and private photo paths."""
    query = (
        select(JournalMoment, JournalPublicMoment, JournalEntry.text, JournalEntry.place_name, JournalEntry.photo_paths)
        .select_from(JournalMoment)
        .outerjoin(JournalPublicMoment, JournalPublicMoment.entry_id == JournalMoment.entry_id)
        .join(JournalEntry, JournalEntry.id == JournalMoment.entry_id)
    )
    if user_id is None:
        query = query.where(JournalPublicMoment.entry_id.is_not(None))
    rows = session.exec(
        query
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
    comments = dict(session.exec(
        select(JournalComment.entry_id, func.count(JournalComment.id))
        .where(JournalComment.entry_id.in_(ids)).group_by(JournalComment.entry_id)
    ).all())
    items = []
    for moment, public, text, place, paths in visible:
        photos = [
            f"/api/journal/moments/{moment.entry_id}/photos/{match[1]}"
            for path in paths if (match := PHOTO_PATH.fullmatch(path))
        ]
        items.append(MomentRead(
            entry_id=moment.entry_id, author_name=moment.author_name, published_at=moment.published_at,
            place_name=place, text=text, photo_paths=photos,
            public_moment=public is not None, comment_count=comments.get(moment.entry_id, 0),
            sample_topic=public.sample_topic if public else None,
            photo_credit=public.photo_credit if public else None,
            source_url=public.source_url if public else None,
            liked=moment.entry_id in mine, like_count=counts.get(moment.entry_id, 0),
        ))
    return MomentPage(items=items, has_more=len(rows) > PAGE_SIZE)


def photo(session: Session, entry_id: int, photo_id: str, guest: bool) -> JournalPhoto | None:
    """Recheck visibility and photo ownership on every image request."""
    audience = JournalPublicMoment if guest else JournalMoment
    return session.exec(
        select(JournalPhoto).join(audience, audience.entry_id == JournalPhoto.entry_id)
        .where(JournalPhoto.entry_id == entry_id, JournalPhoto.id == photo_id)
    ).one_or_none()


def lock_moment(session: Session, entry_id: int) -> bool:
    """Serialize interactions with withdrawal of the post."""
    result = session.execute(
        update(JournalMoment).where(JournalMoment.entry_id == entry_id).values(entry_id=entry_id)
    )
    return bool(result.rowcount)


def set_like(session: Session, entry_id: int, user_id: int, liked: bool) -> LikeRead | None:
    """Serialize changes on the moment so retries cannot duplicate a like."""
    if not lock_moment(session, entry_id):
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
