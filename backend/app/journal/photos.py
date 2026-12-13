"""Validate images and keep them private to a journal post."""

from base64 import b64decode
from binascii import Error as Base64Error
from io import BytesIO
from zipfile import ZipFile
import re
from uuid import uuid4

from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.orm import defer
from sqlmodel import Session, select

from app.journal.models import JournalPhoto

PHOTO_PATH = re.compile(r"/api/journal/photos/([0-9a-f]{32})")
MAX_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 24_000_000
FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}


class InvalidPost(ValueError):
    """A post or its photos could not be saved."""


def decode_photo(source: str) -> tuple[str, bytes]:
    """Check the actual image and encode a display-sized copy without metadata."""
    header, _, encoded = source.partition(",")
    mime = header.removeprefix("data:").removesuffix(";base64")
    if mime not in FORMATS or header != f"data:{mime};base64":
        raise InvalidPost("Choose a JPEG, PNG or WebP photo.")
    if len(encoded) > 4 * ((MAX_BYTES + 2) // 3):
        raise InvalidPost("Each photo must be 5 MB or smaller.")
    try:
        raw = b64decode(encoded, validate=True)
        if len(raw) > MAX_BYTES:
            raise InvalidPost("Each photo must be 5 MB or smaller.")
        with Image.open(BytesIO(raw), formats=[FORMATS[mime]]) as image:
            if image.width * image.height > MAX_PIXELS:
                raise InvalidPost("Each photo must be 24 megapixels or smaller.")
            if getattr(image, "is_animated", False):
                raise InvalidPost("Choose a still photo.")
            image = ImageOps.exif_transpose(image)
            image.thumbnail((1920, 1920))
            output = BytesIO()
            mode = "RGBA" if "A" in image.getbands() or "transparency" in image.info else "RGB"
            converted = image.convert(mode)
            converted.info.clear()
            converted.save(output, format="WEBP", quality=88)
            return "image/webp", output.getvalue()
    except (Base64Error, UnidentifiedImageError, Image.DecompressionBombError, OSError) as exc:
        raise InvalidPost("One of the selected photos could not be opened.") from exc


def replace_photos(session: Session, entry_id: int, sources: list[str]) -> list[str]:
    """Keep the selected existing photos and store new ones in the same transaction."""
    query = select(JournalPhoto).where(JournalPhoto.entry_id == entry_id)
    query = query.options(defer(JournalPhoto.contents))
    existing = {
        f"/api/journal/photos/{photo.id}": photo
        for photo in session.exec(query)
    }
    paths = []
    for source in sources:
        if source in existing:
            if source in paths:
                raise InvalidPost("Remove the duplicate photo.")
            paths.append(source)
            continue
        mime, data = decode_photo(source)
        photo = JournalPhoto(id=uuid4().hex, entry_id=entry_id, mime_type=mime, contents=data)
        session.add(photo)
        paths.append(f"/api/journal/photos/{photo.id}")
    for path, photo in existing.items():
        if path not in paths:
            session.delete(photo)
    return paths


def photo_archive(session: Session, entry_id: int, paths: list[str]) -> bytes:
    """Package only this post's photos in their displayed order."""
    matches = (PHOTO_PATH.fullmatch(path) for path in paths)
    photo_ids = [match[1] for match in matches if match]
    query = select(JournalPhoto).where(
        JournalPhoto.entry_id == entry_id, JournalPhoto.id.in_(photo_ids)
    )
    photos = {photo.id: photo for photo in session.exec(query)}
    output = BytesIO()
    with ZipFile(output, "w") as archive:
        for index, photo_id in enumerate(photo_ids, start=1):
            if photo_id not in photos:
                raise InvalidPost("A photo is no longer available.")
            archive.writestr(f"taoas-post-{entry_id}-photo-{index:02}.webp", photos[photo_id].contents)
    return output.getvalue()
