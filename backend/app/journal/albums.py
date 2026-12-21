"""Snapshot the owner's chosen posts and render a public, script-free album."""

from datetime import timedelta, timezone
from html import escape
from secrets import token_urlsafe

from sqlmodel import Session, select

from app.journal.models import (
    JournalAlbum, JournalAlbumPhoto, JournalAlbumPost, JournalBook, JournalEntry, JournalPhoto,
)
from app.journal.photos import PHOTO_PATH
from app.journal.schemas import AlbumRequest
from app.journal.service import _entries, _lock_book, _owned_book


class AlbumChanged(Exception):
    """The selection or active link changed after preview."""


def owner_album(
    session: Session, user_id: int, journal_id: int, *, lock: bool = False,
) -> tuple[JournalBook, JournalAlbum | None] | None:
    """Authorize access and serialize snapshot changes with journal edits."""
    book = _owned_book(session, user_id, journal_id)
    if book is None:
        return None
    if lock:
        _lock_book(session, journal_id)
    album = session.exec(select(JournalAlbum).where(JournalAlbum.journal_id == journal_id)).one_or_none()
    return book, album


def copy_photos(session: Session, entry: JournalEntry) -> None:
    """Copy only managed photos belonging to this entry."""
    for index, path in enumerate(entry.photo_paths, 1):
        match = PHOTO_PATH.fullmatch(path)
        if not match:
            continue
        photo = session.get(JournalPhoto, match[1])
        if photo is None or photo.entry_id != entry.id:
            raise AlbumChanged
        session.add(JournalAlbumPhoto(
            entry_id=entry.id, position=index, mime_type=photo.mime_type, contents=photo.contents,
        ))
        session.flush()


def create_album(session: Session, book: JournalBook, request: AlbumRequest) -> str:
    """Validate every selection before writing the album in one transaction."""
    versions = {item.entry_id: item.updated_at for item in request.posts}
    entries = [entry for entry in _entries(session, book.id) if entry.id in versions]
    if len(entries) != len(request.posts):
        raise AlbumChanged
    code = token_urlsafe(32)
    session.add(JournalAlbum(code=code, journal_id=book.id, title=book.title))
    session.flush()
    entries.sort(key=lambda entry: (entry.created_at, entry.id))
    for position, entry in enumerate(entries, 1):
        version = versions[entry.id]
        if version.tzinfo is None:
            version = version.replace(tzinfo=timezone.utc)
        if entry.updated_at.replace(tzinfo=timezone.utc) != version:
            raise AlbumChanged
        day = (entry.created_at + timedelta(hours=8)).date().isoformat()
        session.add(JournalAlbumPost(
            entry_id=entry.id, code=code, position=position, day=day,
            place=entry.place_name, text=entry.text,
        ))
        session.flush()
        copy_photos(session, entry)
    session.commit()
    return code


def render_album(session: Session, code: str) -> str | None:
    """Group snapshots by Malaysia posting date without loading image bytes."""
    album = session.get(JournalAlbum, code)
    if album is None:
        return None
    posts = session.exec(select(JournalAlbumPost).where(
        JournalAlbumPost.code == code,
    ).order_by(JournalAlbumPost.position)).all()
    if not posts:
        return None
    images: dict[int, list[int]] = {}
    for entry_id, position in session.exec(
        select(JournalAlbumPhoto.entry_id, JournalAlbumPhoto.position)
        .join(JournalAlbumPost).where(JournalAlbumPost.code == code).order_by(JournalAlbumPhoto.position)
    ):
        images.setdefault(entry_id, []).append(position)
    sections = []
    last_day = None
    for post in posts:
        if last_day != post.day:
            sections.append(f'<h2>{escape(post.day)}</h2>')
            last_day = post.day
        pictures = []
        for index in images.get(post.entry_id, []):
            url = f"/api/journal/albums/{album.code}/photos/{post.position}/{index}"
            pictures.append(f'<a href="{url}"><img loading="lazy" alt="Travel photo {index}" src="{url}"></a>')
        sections.append(
            f'<article><h3>{escape(post.place or "Travel post")}</h3>'
            f'<div>{"".join(pictures)}</div><p>{escape(post.text)}</p></article>'
        )
    title = escape(album.title)
    count = "1 post" if len(posts) == 1 else f"{len(posts)} posts"
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · TAOAS</title><style>
:root{{font:16px/1.6 system-ui,sans-serif;background:#faf6f0;color:#29211c;--paper:white;--accent:#825421}}
body{{margin:0}} main{{max-width:740px;margin:auto;padding:clamp(16px,4vw,48px);overflow-wrap:anywhere}}
header,h2{{color:var(--accent);font-size:.9rem;letter-spacing:.08em;font-weight:650}}
h1{{font: bold clamp(2rem,6vw,3.4rem)/1.15 Georgia,serif;margin:.4em 0}}
h2{{margin:2.3rem 0 1rem;border-bottom:1px solid;padding-bottom:.5rem}}
article{{background:var(--paper);margin-bottom:1rem;padding:1.25rem;border-radius:20px}}
h3{{margin:0 0 .7rem}} p{{white-space:pre-wrap;margin:.8rem 0 0}}
div{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr));gap:8px}}
img{{display:block;width:100%;height:100%;max-height:65vh;object-fit:cover;border-radius:12px}}
a:only-child img{{object-fit:contain}}
@media(prefers-color-scheme:dark){{:root{{background:#191613;color:#f9efe5;--paper:#28231f;--accent:#edbb84}}}}
</style></head><body><main><header>TAOAS · TRAVEL ALBUM</header><h1>{title}</h1>
{count} · Posted dates (MYT){"".join(sections)}</main></body></html>"""
