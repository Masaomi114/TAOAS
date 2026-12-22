"""Public request/response contracts for the journal API.

These schemas are the contract with the frontend.
Changing or removing a field is a breaking change and needs team approval;
adding an optional field is allowed (see AGENTS.md rule 4).
"""

from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlmodel import SQLModel

from app.core.contract_types import PositiveId, UtcDatetime

ItemLinkStatus = Literal["current", "historical", "missing", "unlinked"]

# Example object reused in the OpenAPI documentation below.
ENTRY_EXAMPLE = {
    "entry_id": 1,
    "journal_id": 1,
    "text": "Watched the sunrise from Penang Hill.",
    "notes": None,
    "itinerary_item_id": 2,
    "photo_paths": ["photos/trip-1/penang-hill-sunrise.jpg"],
    "is_shared": False,
    "order": 1,
    "created_at": "2026-12-01T20:15:00Z",
    "updated_at": "2026-12-01T20:15:00Z",
}


class PingResponse(SQLModel):
    """Describe the module's ping response."""

    module: Literal["journal"] = "journal"
    status: Literal["ok"] = "ok"


# ---------- Requests ----------


class CaptionRequest(BaseModel):
    """Material required to generate a caption."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    place: str = Field(min_length=1, max_length=200)
    details: str = Field(min_length=1, max_length=2000)


class CaptionRead(BaseModel):
    caption: str


class JournalCreate(BaseModel):
    """Create a journal for a trip."""

    trip_id: int = Field(description="ID of the trip.", examples=[1])
    title: str = Field(
        min_length=1, description="Journal title.", examples=["Penang food adventure"]
    )


class EntryCreate(BaseModel):
    """Add an entry to a journal."""

    in_moments: bool = False
    public_moment: bool = False

    text: str = Field(
        description="Main entry text.",
        examples=["Watched the sunrise from Penang Hill."],
    )
    notes: str | None = Field(
        default=None,
        description="Private extra notes; null when there are none.",
        examples=["Take the first funicular at 6:30 to avoid queues."],
    )
    place_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] = Field(
        description="Name of the place visited."
    )
    photos: list[str] | None = Field(
        default=None, max_length=9,
        description="Ordered photos to save. Use JPEG, PNG or WebP data URLs for new photos and existing photo URLs to keep.",
    )
    itinerary_item_id: int | None = Field(
        default=None,
        description="item_id of the related itinerary item; null when the "
        "entry is not linked to one.",
        examples=[2, None],
    )
    photo_paths: list[str] = Field(
        default_factory=list,
        description="Paths of uploaded photos; may be empty.",
        examples=[["photos/trip-1/penang-hill-sunrise.jpg"]],
    )
    verify_itinerary_item: bool = Field(
        default_factory=bool,
        description="When true, verify that itinerary_item_id resolves within this journal's trip.",
    )


class EntryUpdate(BaseModel):
    """Changes to an entry; omitted fields stay unchanged."""

    in_moments: bool = Field(default_factory=bool)
    public_moment: bool = Field(default_factory=bool)

    text: str | None = Field(
        default=None,
        description="New entry text; cannot be null.",
        examples=["Watched a beautiful sunrise from Penang Hill."],
    )
    notes: str | None = Field(
        default=None, description="New notes; may be null.", examples=["Bring a jacket."]
    )
    place_name: str | None = Field(default=None, max_length=200, description="Optional name of the place visited.")
    photos: list[str] | None = Field(
        default=None, max_length=9,
        description="Ordered photos to save. Use JPEG, PNG or WebP data URLs for new photos and existing photo URLs to keep.",
    )
    itinerary_item_id: int | None = Field(
        default=None,
        description="New linked itinerary item; may be null to unlink.",
        examples=[3],
    )
    photo_paths: list[str] | None = Field(
        default=None,
        description="Replaces the whole photo list; cannot be null.",
        examples=[["photos/trip-1/penang-hill-sunrise.jpg"]],
    )
    is_shared: bool | None = Field(
        default=None,
        description="True to mark the entry as shared; cannot be null.",
        examples=[True],
    )
    order: int | None = Field(
        default=None,
        ge=1,
        description="New position in the journal (1 = first); cannot be null.",
        examples=[1],
    )
    verify_itinerary_item: bool = Field(
        default_factory=bool,
        description="When true, verify that itinerary_item_id resolves within this journal's trip.",
    )

    @model_validator(mode="after")
    def check_not_null(self) -> Self:
        """Reject null for fields that must always have a value."""
        for field_name in ("text", "photo_paths", "is_shared", "order"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null")
        return self


class PostShareLink(BaseModel):
    """The owner-facing path for the current share, if one exists."""

    url: str | None


class ShareRequest(BaseModel):
    """Choose which entries to share."""

    entry_ids: list[int] = Field(
        min_length=1,
        description="IDs of entries in this journal to share. An ID that is "
        "not in the journal returns 404.",
        examples=[[1, 3]],
    )


# ---------- Responses ----------


class EntryRead(BaseModel):
    """One journal entry."""

    in_moments: bool = False
    public_moment: bool = False

    entry_id: int = Field(description="ID of the entry.", examples=[1])
    journal_id: int = Field(description="ID of the journal it belongs to.", examples=[1])
    text: str = Field(
        description="Main entry text.", examples=["Watched the sunrise from Penang Hill."]
    )
    notes: str | None = Field(
        description="Private extra notes; null when there are none.",
        examples=["Take the first funicular at 6:30 to avoid queues.", None],
    )
    place_name: str | None = Field(default=None, max_length=200, description="Optional name of the place visited.")
    itinerary_item_id: int | None = Field(
        description="Related itinerary item; null when not linked.", examples=[2, None]
    )
    itinerary_item_status: ItemLinkStatus | None = Field(
        default=None,
        description="Resolution status of itinerary_item_id within the owner's trip.",
    )
    photo_paths: list[str] = Field(
        description="Paths of uploaded photos; may be empty.",
        examples=[["photos/trip-1/penang-hill-sunrise.jpg"]],
    )
    is_shared: bool = Field(description="True when the entry is shared.", examples=[False])
    share_link_active: bool = False
    order: int = Field(ge=1, description="Position in the journal, 1 = first.", examples=[1])
    created_at: datetime = Field(
        description="When the entry was created.", examples=["2026-12-01T20:15:00Z"]
    )
    updated_at: datetime = Field(
        description="When the entry was last changed.", examples=["2026-12-01T20:15:00Z"]
    )


class JournalRead(BaseModel):
    """A trip journal and its entries."""

    journal_id: int = Field(description="ID of the journal.", examples=[1])
    trip_id: int = Field(description="ID of the trip.", examples=[1])
    title: str = Field(description="Journal title.", examples=["Penang food adventure"])
    entries: list[EntryRead] = Field(
        description="Entries sorted by order; may be empty.", examples=[[ENTRY_EXAMPLE]]
    )
    created_at: datetime = Field(
        description="When the journal was created.", examples=["2026-12-01T08:00:00Z"]
    )


class ShareRead(BaseModel):
    """A set of shared entries."""

    share_id: str = Field(
        description="ID of this share, e.g. for building a share link.",
        examples=["share-example-1"],
    )
    entries: list[EntryRead] = Field(
        description="Only the selected entries, each with is_shared true.",
        examples=[[{**ENTRY_EXAMPLE, "is_shared": True}]],
    )
    created_at: datetime = Field(
        description="When the share was created.", examples=["2026-12-06T09:00:00Z"]
    )


# ---------- v1 journal schemas ----------

JournalStorageKey = Annotated[
    str,
    Field(pattern=r"^journal/photos/[A-Za-z0-9_-]{16,64}\.(jpg|png|webp)$"),
]
JournalShareId = Annotated[str, Field(pattern=r"^shr_[a-f0-9]{32}$")]
PublicPhotoId = Annotated[str, Field(pattern=r"^pub_[a-f0-9]{32}$")]
JournalImageType = Literal["image/jpeg", "image/png", "image/webp"]
JournalShareUrl = Annotated[
    str,
    Field(pattern=r"^/api/journal/shares/[A-Za-z0-9_-]{43}$"),
]
PublicPhotoUrl = Annotated[
    str,
    Field(
        pattern=r"^/api/journal/shares/[A-Za-z0-9_-]{43}/photos/pub_[a-f0-9]{32}$"
    ),
]


class JournalContractModel(BaseModel):
    """Reject undeclared fields at the owner and public contract boundaries."""

    model_config = ConfigDict(extra="forbid")


class JournalSnapshotCreate(JournalContractModel):
    """Create the one journal owned by a trip; duplicates return HTTP 409."""

    trip_id: PositiveId
    title: str = Field(min_length=1, max_length=200, pattern=r"\S")


class EntrySnapshotCreate(JournalContractModel):
    """Create an owner-only entry; paths must reference this entry's uploads."""

    text: str = Field(min_length=1, max_length=50000, pattern=r"\S")
    notes: str | None = Field(default=None, max_length=50000)
    itinerary_item_id: PositiveId | None = None
    photo_paths: list[JournalStorageKey] = Field(
        default_factory=list,
        max_length=0,
        description="Must be empty on create; upload photos after receiving entry_id.",
    )

    @model_validator(mode="after")
    def check_photo_keys(self) -> Self:
        """Reject duplicate references without changing their display order."""
        if len(self.photo_paths) != len(set(self.photo_paths)):
            raise ValueError("photo_paths must contain unique keys")
        return self


class EntrySnapshotUpdate(JournalContractModel):
    """Only notes and the itinerary soft link may be explicitly cleared."""

    text: str | None = Field(
        default=None, min_length=1, max_length=50000, pattern=r"\S"
    )
    notes: str | None = Field(default=None, max_length=50000)
    itinerary_item_id: PositiveId | None = None
    photo_paths: list[JournalStorageKey] | None = Field(default=None, max_length=20)
    is_shared: bool | None = Field(
        default=None, description="Display flag only; does not grant or revoke access."
    )
    order: PositiveId | None = None

    @model_validator(mode="after")
    def check_patch(self) -> Self:
        """Preserve omitted fields and reject invalid explicit nulls."""
        for name in ("text", "photo_paths", "is_shared", "order"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        if self.photo_paths is not None:
            if len(self.photo_paths) != len(set(self.photo_paths)):
                raise ValueError("photo_paths must contain unique keys")
        return self


class PhotoUploadMetadata(JournalContractModel):
    """Metadata validated with a multipart UploadFile, never a file-system path."""

    caption: str | None = Field(default=None, max_length=1000)


class PhotoRead(JournalContractModel):
    """Owner-only photo metadata; never serialize this model publicly."""

    photo_id: PositiveId
    entry_id: PositiveId
    file_path: JournalStorageKey
    caption: str | None = Field(max_length=1000)
    content_type: JournalImageType
    size_bytes: int = Field(gt=0, le=10 * 1024 * 1024)
    uploaded_at: UtcDatetime
    download_url: str = Field(pattern=r"^/api/journal/photos/[1-9][0-9]*$")

    @model_validator(mode="after")
    def check_download_reference(self) -> Self:
        """Keep the owner download URL bound to the advertised photo."""
        if self.download_url != f"/api/journal/photos/{self.photo_id}":
            raise ValueError("download_url must reference photo_id")
        expected_extension = {
            "image/jpeg": ".jpg",
            "image/png": ".png",
            "image/webp": ".webp",
        }[self.content_type]
        if not self.file_path.endswith(expected_extension):
            raise ValueError("file_path extension must match content_type")
        return self


class EntrySnapshot(JournalContractModel):
    """Complete private entry with stable soft link and controlled photos."""

    entry_id: PositiveId
    journal_id: PositiveId
    text: str = Field(min_length=1, max_length=50000, pattern=r"\S")
    notes: str | None = Field(max_length=50000)
    itinerary_item_id: PositiveId | None
    itinerary_item_status: ItemLinkStatus
    photo_paths: list[JournalStorageKey] = Field(max_length=20)
    photos: list[PhotoRead] = Field(max_length=20)
    is_shared: bool = Field(description="Display flag, independent of share permissions.")
    order: PositiveId
    created_at: UtcDatetime
    updated_at: UtcDatetime

    @model_validator(mode="after")
    def check_entry_references(self) -> Self:
        """Keep related owner metadata internally consistent."""
        if (self.itinerary_item_id is None) != (self.itinerary_item_status == "unlinked"):
            raise ValueError("unlinked status requires a null itinerary_item_id")
        if self.updated_at < self.created_at:
            raise ValueError("updated_at must not precede created_at")
        if self.photo_paths != [photo.file_path for photo in self.photos]:
            raise ValueError("photo_paths must match photos in display order")
        if len(self.photo_paths) != len(set(self.photo_paths)):
            raise ValueError("photo_paths must contain unique keys")
        if len({photo.photo_id for photo in self.photos}) != len(self.photos):
            raise ValueError("photos must contain unique photo IDs")
        if any(photo.entry_id != self.entry_id for photo in self.photos):
            raise ValueError("photos must belong to this entry")
        return self


class JournalSnapshot(JournalContractModel):
    """Complete journal for its owner, never an anonymous share response."""

    journal_id: PositiveId
    trip_id: PositiveId
    title: str = Field(min_length=1, max_length=200, pattern=r"\S")
    entries: list[EntrySnapshot]
    created_at: UtcDatetime

    @model_validator(mode="after")
    def check_entry_membership(self) -> Self:
        """Require a single journal and a continuous deterministic display order."""
        if any(entry.journal_id != self.journal_id for entry in self.entries):
            raise ValueError("entries must belong to this journal")
        if len({entry.entry_id for entry in self.entries}) != len(self.entries):
            raise ValueError("entries must contain unique entry IDs")
        if [entry.order for entry in self.entries] != list(range(1, len(self.entries) + 1)):
            raise ValueError("entries must have continuous order starting at one")
        return self


class ShareSnapshotRequest(JournalContractModel):
    """Select entries; the service verifies every ID belongs to the owned journal."""

    entry_ids: list[PositiveId] = Field(min_length=1)


class ShareSnapshotRead(JournalContractModel):
    """Owner share management metadata; contains no private entry content."""

    share_id: JournalShareId
    journal_id: PositiveId
    selected_entry_ids: list[PositiveId] = Field(min_length=1)
    created_at: UtcDatetime
    revoked_at: UtcDatetime | None
    share_url: JournalShareUrl | None = Field(
        default=None,
        repr=False,
        description="Issued at creation only; subsequent lists return null.",
    )

    @model_validator(mode="after")
    def check_share_lifecycle(self) -> Self:
        """Retain a management ID after revocation without returning a live URL."""
        if len(self.selected_entry_ids) != len(set(self.selected_entry_ids)):
            raise ValueError("selected_entry_ids must contain unique IDs")
        if self.revoked_at is not None:
            if self.revoked_at < self.created_at:
                raise ValueError("revoked_at must not precede created_at")
            if self.share_url is not None:
                raise ValueError("revoked shares cannot return share_url")
        return self


class JournalSharePage(JournalContractModel):
    """Owner-only share history; public credentials never reappear in pages."""

    items: list[ShareSnapshotRead] = Field(max_length=100)
    next_cursor: str | None = Field(min_length=1)
    has_more: bool

    @model_validator(mode="after")
    def check_page(self) -> Self:
        """Keep pagination indicators paired and omit creation-only credentials."""
        if self.has_more != (self.next_cursor is not None):
            raise ValueError("has_more must agree with next_cursor")
        if any(item.share_url is not None for item in self.items):
            raise ValueError("share history must not contain public share URLs")
        if len({item.share_id for item in self.items}) != len(self.items):
            raise ValueError("items must contain unique share IDs")
        return self


class PublicPhotoRead(JournalContractModel):
    """Explicit public photo projection; no private keys or owner identifiers."""

    public_photo_id: PublicPhotoId
    caption: str | None = Field(max_length=1000)
    content_type: JournalImageType
    download_url: PublicPhotoUrl

    @model_validator(mode="after")
    def check_public_reference(self) -> Self:
        """Keep the URL tied to this photo's share-scoped identifier."""
        if self.download_url.rsplit("/", 1)[-1] != self.public_photo_id:
            raise ValueError("download_url must reference public_photo_id")
        return self


class PublicSharedEntry(JournalContractModel):
    """Public frozen content; notes and source IDs are deliberately absent."""

    text: str = Field(min_length=1, max_length=50000, pattern=r"\S")
    order: PositiveId
    photos: list[PublicPhotoRead] = Field(max_length=20)


class PublicShareRead(JournalContractModel):
    """Public snapshot whitelist; never inherit from a private entry model."""

    entries: list[PublicSharedEntry] = Field(min_length=1)
    created_at: UtcDatetime

    @model_validator(mode="after")
    def check_public_membership_shape(self) -> Self:
        """Reject mixed-share photo URLs and revealing source-order gaps."""
        if [entry.order for entry in self.entries] != list(range(1, len(self.entries) + 1)):
            raise ValueError("public entries must have continuous order starting at one")
        photos = [photo for entry in self.entries for photo in entry.photos]
        if len({photo.public_photo_id for photo in photos}) != len(photos):
            raise ValueError("public photo IDs must be unique within the share")
        share_paths = {photo.download_url.rsplit("/photos/", 1)[0] for photo in photos}
        if len(share_paths) > 1:
            raise ValueError("public photo URLs must belong to one share")
        return self


class LikeRequest(BaseModel):
    liked: bool


class LikeRead(BaseModel):
    liked: bool
    like_count: int


class MomentRead(LikeRead):
    """Fields visible to a viewer of this moment."""

    public_moment: bool
    sample_topic: str | None = None
    photo_credit: str | None = None
    source_url: str | None = None
    comment_count: int

    entry_id: int
    author_name: str
    published_at: datetime
    place_name: str | None
    text: str
    photo_paths: list[str]


class MomentPage(BaseModel):
    items: list[MomentRead]
    has_more: bool


class CommentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    text: str = Field(min_length=1, max_length=500)


class CommentRead(BaseModel):
    id: int
    author_name: str
    text: str
    created_at: datetime


class AlbumSelection(BaseModel):
    """Version that the owner saw in the journal preview."""

    entry_id: PositiveId
    updated_at: datetime


class AlbumRequest(BaseModel):
    """A trip link always includes at least one post."""

    posts: list[AlbumSelection] = Field(min_length=1)
