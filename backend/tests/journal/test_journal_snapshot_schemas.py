"""Target v1 privacy, snapshot membership and partial-update boundaries."""

from copy import deepcopy
from typing import Any

import pytest
from pydantic import ValidationError

from app.journal.schemas import (
    EntrySnapshot,
    EntrySnapshotCreate,
    EntrySnapshotUpdate,
    JournalSharePage,
    JournalSnapshot,
    PhotoRead,
    PublicShareRead,
    ShareSnapshotRead,
    ShareSnapshotRequest,
)

UTC = "2026-12-06T09:00:00Z"
SHARE_ID = "shr_" + "a" * 32
PHOTO_ID = "pub_" + "b" * 32
SHARE_URL = "/api/journal/shares/" + "c" * 43
PHOTO_KEY = "journal/photos/" + "d" * 24 + ".jpg"


def owner_photo() -> dict[str, Any]:
    """Represent metadata available only after an owner upload."""
    return {
        "photo_id": 7,
        "entry_id": 21,
        "file_path": PHOTO_KEY,
        "caption": "Sunrise",
        "content_type": "image/jpeg",
        "size_bytes": 1024,
        "uploaded_at": UTC,
        "download_url": "/api/journal/photos/7",
    }


def owner_entry() -> dict[str, Any]:
    """Represent an owner entry whose private notes must never be public."""
    return {
        "entry_id": 21,
        "journal_id": 8,
        "text": "Sunrise over the strait.",
        "notes": "Private reservation details.",
        "itinerary_item_id": 42,
        "itinerary_item_status": "historical",
        "photo_paths": [PHOTO_KEY],
        "photos": [owner_photo()],
        "is_shared": False,
        "order": 1,
        "created_at": UTC,
        "updated_at": UTC,
    }


def public_share() -> dict[str, Any]:
    """Represent an explicit safe projection with share-scoped photo access."""
    return {
        "created_at": UTC,
        "entries": [
            {
                "text": "Sunrise over the strait.",
                "order": 1,
                "photos": [
                    {
                        "public_photo_id": PHOTO_ID,
                        "caption": "Sunrise",
                        "content_type": "image/jpeg",
                        "download_url": SHARE_URL + "/photos/" + PHOTO_ID,
                    }
                ],
            }
        ],
    }


def share_management() -> dict[str, Any]:
    """A creation response retains a revocation ID independently of its token."""
    return {
        "share_id": SHARE_ID,
        "journal_id": 8,
        "selected_entry_ids": [21, 23],
        "created_at": UTC,
        "revoked_at": None,
        "share_url": SHARE_URL,
    }


def test_public_projection_is_distinct_from_private_entry() -> None:
    """A private entry cannot accidentally pass as an anonymous response."""
    EntrySnapshot.model_validate(owner_entry())
    payload = public_share()
    payload["entries"][0] = owner_entry()
    with pytest.raises(ValidationError):
        PublicShareRead.model_validate(payload)


@pytest.mark.parametrize(
    "field,value",
    [
        ("notes", "Private reservation details."),
        ("entry_id", 21),
        ("journal_id", 8),
        ("trip_id", 1),
        ("user_id", 1),
        ("itinerary_item_id", 42),
        ("photo_paths", [PHOTO_KEY]),
    ],
)
def test_public_entry_rejects_private_fields(field: str, value: Any) -> None:
    """Private fields must fail validation rather than silently disappear."""
    payload = public_share()
    payload["entries"][0][field] = value
    with pytest.raises(ValidationError):
        PublicShareRead.model_validate(payload)


@pytest.mark.parametrize("field,value", [("photo_id", 7), ("file_path", PHOTO_KEY)])
def test_public_photo_rejects_source_metadata(field: str, value: Any) -> None:
    """A selected photograph still cannot expose its private storage identity."""
    payload = public_share()
    payload["entries"][0]["photos"][0][field] = value
    with pytest.raises(ValidationError):
        PublicShareRead.model_validate(payload)


def test_public_snapshot_only_serializes_the_explicit_projection() -> None:
    """Anonymous content is reusable without any owner entry or storage data."""
    result = PublicShareRead.model_validate(public_share()).model_dump(mode="json")
    assert result == public_share()
    serialized = PublicShareRead.model_validate(public_share()).model_dump_json()
    assert "Private reservation" not in serialized
    assert "journal/photos/" not in serialized


def test_public_photo_references_cannot_mix_two_share_scopes() -> None:
    """Every public photograph in one payload belongs to the same link scope."""
    payload = public_share()
    second = deepcopy(payload["entries"][0]["photos"][0])
    second["public_photo_id"] = "pub_" + "e" * 32
    second["download_url"] = (
        "/api/journal/shares/" + "f" * 43 + "/photos/" + second["public_photo_id"]
    )
    payload["entries"][0]["photos"].append(second)
    with pytest.raises(ValidationError):
        PublicShareRead.model_validate(payload)


def test_public_photo_url_cannot_name_a_different_photo() -> None:
    """A correct token alone does not make a mismatched photo reference valid."""
    payload = public_share()
    payload["entries"][0]["photos"][0]["download_url"] = (
        SHARE_URL + "/photos/pub_" + "e" * 32
    )
    with pytest.raises(ValidationError):
        PublicShareRead.model_validate(payload)


def test_public_order_does_not_reveal_unselected_source_positions() -> None:
    """Snapshots expose their own consecutive order instead of original gaps."""
    payload = public_share()
    payload["entries"][0]["order"] = 3
    with pytest.raises(ValidationError):
        PublicShareRead.model_validate(payload)


@pytest.mark.parametrize(
    "path",
    [
        "../private.jpg",
        "/etc/passwd",
        "https://example.com/image.jpg",
        "journal/photos/../../private.jpg",
        "journal/photos/%2e%2e%2fprivate.jpg",
        "journal/photos/short.jpg",
    ],
)
def test_entry_rejects_arbitrary_file_paths(path: str) -> None:
    """Only server-issued storage-key shapes can enter the upload reference list."""
    with pytest.raises(ValidationError):
        EntrySnapshotCreate(text="A day outside", photo_paths=[path])


def test_new_entry_requires_uploads_after_the_entry_exists() -> None:
    """Even an existing server key cannot be attached to a new entry."""
    assert EntrySnapshotCreate(text="A day outside").photo_paths == []
    with pytest.raises(ValidationError):
        EntrySnapshotCreate(text="A day outside", photo_paths=[PHOTO_KEY])


def test_photo_owner_membership_and_download_identity_are_consistent() -> None:
    """A photo from another entry cannot be bundled with a private snapshot."""
    payload = owner_entry()
    payload["photos"][0]["entry_id"] = 999
    with pytest.raises(ValidationError):
        EntrySnapshot.model_validate(payload)
    photo = owner_photo()
    photo["download_url"] = "/api/journal/photos/999"
    with pytest.raises(ValidationError):
        PhotoRead.model_validate(photo)


def test_owner_journal_rejects_foreign_entry_membership() -> None:
    """IDs in a response must describe one journal; authorization remains in service."""
    with pytest.raises(ValidationError):
        JournalSnapshot(
            journal_id=9,
            trip_id=1,
            title="Travel",
            entries=[owner_entry()],
            created_at=UTC,
        )


@pytest.mark.parametrize("field", ["text", "photo_paths", "is_shared", "order"])
def test_patch_rejects_null_for_nonnullable_fields(field: str) -> None:
    """An explicit null cannot erase a required value."""
    with pytest.raises(ValidationError):
        EntrySnapshotUpdate.model_validate({field: None})


def test_patch_distinguishes_omitted_from_explicitly_cleared_fields() -> None:
    """A notes-only update cannot clear a saved photo list or itinerary link."""
    assert EntrySnapshotUpdate(notes=None).model_dump(exclude_unset=True) == {
        "notes": None
    }
    assert EntrySnapshotUpdate(itinerary_item_id=None).model_dump(exclude_unset=True) == {
        "itinerary_item_id": None
    }
    assert EntrySnapshotUpdate(photo_paths=[]).model_dump(exclude_unset=True) == {
        "photo_paths": []
    }
    assert EntrySnapshotUpdate(is_shared=False).model_dump(exclude_unset=True) == {
        "is_shared": False
    }


@pytest.mark.parametrize("timestamp", ["2026-12-06T09:00:00", "2026-12-06T17:00:00+08:00"])
def test_snapshot_timestamps_require_explicit_utc(timestamp: str) -> None:
    """Both private and public snapshots reject naive or non-UTC timestamps."""
    private = owner_entry()
    private["created_at"] = timestamp
    with pytest.raises(ValidationError):
        EntrySnapshot.model_validate(private)
    public = public_share()
    public["created_at"] = timestamp
    with pytest.raises(ValidationError):
        PublicShareRead.model_validate(public)


def test_share_management_remains_possible_without_retaining_the_public_token() -> None:
    """History supplies the management ID while withholding creation-only URLs."""
    created = ShareSnapshotRead.model_validate(share_management())
    assert SHARE_URL not in repr(created)
    saved = share_management()
    saved["share_url"] = None
    page = JournalSharePage(items=[saved], next_cursor=None, has_more=False)
    assert page.items[0].share_id == SHARE_ID
    assert page.items[0].share_url is None
    assert "notes" not in page.model_dump_json()
    with pytest.raises(ValidationError):
        JournalSharePage(items=[created], next_cursor=None, has_more=False)


def test_revoked_share_does_not_advertise_a_live_url() -> None:
    """Revocation preserves the owner ID but invalidates the issued credential."""
    payload = share_management()
    payload["revoked_at"] = "2026-12-07T09:00:00Z"
    with pytest.raises(ValidationError):
        ShareSnapshotRead.model_validate(payload)
    payload["share_url"] = None
    assert ShareSnapshotRead.model_validate(payload).share_id == SHARE_ID


def test_share_selection_requires_positive_nonempty_ids() -> None:
    """Membership authorization happens in service after structural validation."""
    for invalid in ([], [0], [-1]):
        with pytest.raises(ValidationError):
            ShareSnapshotRequest(entry_ids=invalid)
    assert ShareSnapshotRequest(entry_ids=[21, 23]).entry_ids == [21, 23]
