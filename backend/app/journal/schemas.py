"""Public request/response contracts for the journal API.

These schemas are the contract with the frontend.
Changing or removing a field is a breaking change and needs team approval;
adding an optional field is allowed (see AGENTS.md rule 4).
"""

from datetime import datetime
from typing import Literal, Self

from pydantic import BaseModel, Field, model_validator
from sqlmodel import SQLModel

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


class JournalCreate(BaseModel):
    """Create a journal for a trip."""

    trip_id: int = Field(description="ID of the trip.", examples=[1])
    title: str = Field(
        min_length=1, description="Journal title.", examples=["Penang food adventure"]
    )


class EntryCreate(BaseModel):
    """Add an entry to a journal."""

    text: str = Field(
        min_length=1,
        description="Main entry text.",
        examples=["Watched the sunrise from Penang Hill."],
    )
    notes: str | None = Field(
        default=None,
        description="Private extra notes; null when there are none.",
        examples=["Take the first funicular at 6:30 to avoid queues."],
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


class EntryUpdate(BaseModel):
    """Changes to an entry; omitted fields stay unchanged."""

    text: str | None = Field(
        default=None,
        min_length=1,
        description="New entry text; cannot be null.",
        examples=["Watched a beautiful sunrise from Penang Hill."],
    )
    notes: str | None = Field(
        default=None, description="New notes; may be null.", examples=["Bring a jacket."]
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

    @model_validator(mode="after")
    def check_not_null(self) -> Self:
        """Reject null for fields that must always have a value."""
        for field_name in ("text", "photo_paths", "is_shared", "order"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null")
        return self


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

    entry_id: int = Field(description="ID of the entry.", examples=[1])
    journal_id: int = Field(description="ID of the journal it belongs to.", examples=[1])
    text: str = Field(
        description="Main entry text.", examples=["Watched the sunrise from Penang Hill."]
    )
    notes: str | None = Field(
        description="Private extra notes; null when there are none.",
        examples=["Take the first funicular at 6:30 to avoid queues.", None],
    )
    itinerary_item_id: int | None = Field(
        description="Related itinerary item; null when not linked.", examples=[2, None]
    )
    photo_paths: list[str] = Field(
        description="Paths of uploaded photos; may be empty.",
        examples=[["photos/trip-1/penang-hill-sunrise.jpg"]],
    )
    is_shared: bool = Field(description="True when the entry is shared.", examples=[False])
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
