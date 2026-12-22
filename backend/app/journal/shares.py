"""Single-post snapshots for revocable, read-only sharing."""

from html import escape
from secrets import token_urlsafe

from sqlmodel import Session, select

from app.journal.models import JournalEntry, JournalPhoto, JournalPostShare, JournalSharedPhoto
from app.journal.photos import PHOTO_PATH
from app.journal.service import owned_entry


def owner_share(
    session: Session, user_id: int, entry_id: int, *, lock: bool = False,
) -> tuple[JournalEntry, JournalPostShare | None] | None:
    """Locate a post and its current share after checking trip ownership."""
    entry = owned_entry(session, user_id, entry_id, lock=lock)
    if entry is None:
        return None
    share = session.exec(
        select(JournalPostShare).where(JournalPostShare.entry_id == entry_id)
    ).one_or_none()
    return entry, share


def create_share(session: Session, entry: JournalEntry) -> JournalPostShare:
    """Copy only the public fields and current image bytes into the snapshot."""
    share = JournalPostShare(
        code=token_urlsafe(32), entry_id=entry.id, text=entry.text, place_name=entry.place_name,
    )
    session.add(share)
    session.flush()
    for position, path in enumerate(entry.photo_paths, start=1):
        match = PHOTO_PATH.fullmatch(path)
        photo = session.get(JournalPhoto, match[1]) if match else None
        if photo is not None and photo.entry_id == entry.id:
            session.add(JournalSharedPhoto(
                share_code=share.code, position=position, mime_type=photo.mime_type,
                contents=photo.contents,
            ))
    session.commit()
    session.refresh(share)
    return share


def render_share(share: JournalPostShare, positions: list[int]) -> str:
    """Render an isolated, script-free document with escaped user content."""
    place = f"<p>{escape(share.place_name)}</p>" if share.place_name else ""
    body = f"<div class='caption'>{escape(share.text)}</div>" if share.text else ""
    pictures = "".join(
        f'<a href="{position_url(share.code, position)}"><img src="{position_url(share.code, position)}" alt="Travel photo {index}" loading="lazy"></a>'
        for index, position in enumerate(positions, start=1)
    )
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shared travel post · TAOAS</title>
<style>
:root{{color-scheme:light dark;font-family:system-ui,sans-serif;background:#f4f6fe;color:#191c20}}
body{{margin:0;padding:24px}} main{{max-width:720px;margin:12px auto;padding:24px;background:#fdfbff;border-radius:24px}}
h1{{font-size:1.6rem;margin:0 0 12px}} p{{color:#424750}} .caption{{white-space:pre-wrap;overflow-wrap:anywhere}}
.photos{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px}}
.photos:not(:empty){{margin-top:16px}} img{{display:block;width:100%;border-radius:16px}} a{{display:block}}
@media(prefers-color-scheme:dark){{:root{{background:#111318;color:#e2e2e9}} main{{background:#1a1d24}} p{{color:#c4c6d0}}}}
</style></head><body><main><h1>Shared travel post</h1>{place}{body}<div class="photos">{pictures}</div></main></body></html>"""


def position_url(code: str, position: int) -> str:
    """Construct a public photo URL scoped to its snapshot."""
    return f"/api/journal/shared/{code}/photos/{position}"
