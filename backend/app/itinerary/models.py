"""Database tables owned by the itinerary module (all names start with "itin_").

Never import another feature module's models or query its tables. The trip is
linked to trip_plan by table name only.

How the four tables work together:

- itin_itinerary: one row per trip. current_version says which saved version
  is current. Saving a new version updates this row only when current_version
  still equals the version the caller expected (compare-and-swap), so two
  requests can never both create the same version.
- itin_activity: hands out the stable, globally unique logical item_id. Every
  new activity gets a new row; an ID is never reused.
- itin_version: one immutable row per saved version, with the complete trip
  input and generation input it was made from.
- itin_version_item: the activities of one version. id is a private row key;
  activity_id is the public logical item_id.
- itin_custom_place: traveller-defined places scoped to one trip
  (attraction_id = "custom-{id}"), reusable across edits and replanning.

Deleting a trip deletes all of these rows (ON DELETE CASCADE).
"""

from datetime import date, datetime, timezone

from sqlalchemy import Column, Date, ForeignKey, Index, Integer, UniqueConstraint
from sqlmodel import Field, SQLModel

from app.core.db_types import (
    OracleText,
    PortableBoolean,
    PortableDateTime,
    PortableJSON,
    budget_type,
    indexed_text,
    primary_key,
)


def utc_now() -> datetime:
    """Return the current UTC time."""
    return datetime.now(timezone.utc)


class ItineraryRecord(SQLModel, table=True):
    """The current-version pointer of one trip's itinerary."""

    __tablename__ = "itin_itinerary"

    id: int | None = Field(default=None, sa_column=primary_key("itin_itinerary_seq"))
    trip_id: int = Field(
        sa_column=Column(
            Integer, ForeignKey("trip_plan.id", ondelete="CASCADE"), nullable=False, unique=True
        )
    )
    current_version: int = Field(sa_column=Column(Integer, nullable=False))
    updated_at: datetime = Field(
        default_factory=utc_now, sa_column=Column(PortableDateTime(), nullable=False)
    )


class ActivityRecord(SQLModel, table=True):
    """One logical activity; its id is the public, never-reused item_id."""

    __tablename__ = "itin_activity"

    id: int | None = Field(default=None, sa_column=primary_key("itin_activity_seq"))
    trip_id: int = Field(
        sa_column=Column(
            Integer, ForeignKey("trip_plan.id", ondelete="CASCADE"), nullable=False, index=True
        )
    )
    attraction_id: str = Field(sa_column=Column(indexed_text(100), nullable=False))
    created_at: datetime = Field(
        default_factory=utc_now, sa_column=Column(PortableDateTime(), nullable=False)
    )


class VersionRecord(SQLModel, table=True):
    """One immutable saved version of an itinerary."""

    __tablename__ = "itin_version"
    __table_args__ = (UniqueConstraint("itinerary_id", "version"),)

    id: int | None = Field(default=None, sa_column=primary_key("itin_version_seq"))
    itinerary_id: int = Field(
        sa_column=Column(
            Integer,
            ForeignKey("itin_itinerary.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        )
    )
    version: int = Field(sa_column=Column(Integer, nullable=False))
    generated_at: datetime = Field(sa_column=Column(PortableDateTime(), nullable=False))
    timezone: str = Field(sa_column=Column(indexed_text(40), nullable=False))
    # Which scheduling rules made this version, e.g. "priority-greedy-v1".
    algorithm_version: str = Field(sa_column=Column(indexed_text(40), nullable=False))
    # TripInputSnapshot and ItineraryGenerationInput as JSON.
    input_snapshot: dict = Field(sa_column=Column(PortableJSON(), nullable=False))
    generation_input: dict = Field(sa_column=Column(PortableJSON(), nullable=False))
    # UnscheduledAttraction list as JSON; empty unless overflow was "unschedule".
    unscheduled: list = Field(
        default_factory=list, sa_column=Column(PortableJSON(), nullable=False)
    )
    # "generated", "item_updated", "item_added" or "item_removed".
    change_kind: str = Field(
        default="generated", sa_column=Column(indexed_text(20), nullable=False)
    )


class VersionItemRecord(SQLModel, table=True):
    """One activity inside one saved version."""

    __tablename__ = "itin_version_item"
    # Oracle 11g names are at most 30 characters, so these indexes are named here.
    __table_args__ = (
        Index("ix_itin_vitem_version_id", "version_id"),
        Index("ix_itin_vitem_activity_id", "activity_id"),
    )

    id: int | None = Field(default=None, sa_column=primary_key("itin_version_item_seq"))
    version_id: int = Field(
        sa_column=Column(
            Integer, ForeignKey("itin_version.id", ondelete="CASCADE"), nullable=False
        )
    )
    # The public logical item_id.
    activity_id: int = Field(
        sa_column=Column(
            Integer, ForeignKey("itin_activity.id", ondelete="CASCADE"), nullable=False
        )
    )
    day: date = Field(sa_column=Column(Date, nullable=False))
    # Local wall-clock times as seconds after midnight (Oracle has no TIME type).
    start_seconds: int = Field(sa_column=Column(Integer, nullable=False))
    end_seconds: int = Field(sa_column=Column(Integer, nullable=False))
    priority: str = Field(sa_column=Column(indexed_text(10), nullable=False))
    locked: bool = Field(sa_column=Column(PortableBoolean(), nullable=False))
    travel_time_min: int | None = Field(default=None, sa_column=Column(Integer, nullable=True))
    travel_time_status: str = Field(sa_column=Column(indexed_text(20), nullable=False))
    travel_time_source: str | None = Field(
        default=None, sa_column=Column(OracleText(), nullable=True)
    )
    travel_time_retrieved_at: datetime | None = Field(
        default=None, sa_column=Column(PortableDateTime(), nullable=True)
    )
    # AttractionSnapshot as JSON: the catalog facts used by this version.
    attraction: dict = Field(sa_column=Column(PortableJSON(), nullable=False))
    reminders: list = Field(sa_column=Column(PortableJSON(), nullable=False))


class CustomPlaceRecord(SQLModel, table=True):
    """One traveller-defined place scoped to a trip (attraction_id = 'custom-{id}')."""

    __tablename__ = "itin_custom_place"
    __table_args__ = (Index("ix_itin_cplace_trip_id", "trip_id"),)

    id: int | None = Field(default=None, sa_column=primary_key("itin_custom_place_seq"))
    trip_id: int = Field(
        sa_column=Column(
            Integer,
            ForeignKey("trip_plan.id", ondelete="CASCADE", name="fk_itin_cplace_trip"),
            nullable=False,
        )
    )
    destination: str = Field(sa_column=Column(indexed_text(120), nullable=False))
    name: str = Field(sa_column=Column(indexed_text(200), nullable=False))
    place_type: str = Field(default="other", sa_column=Column(indexed_text(30), nullable=False))
    visit_duration_min: int = Field(default=60, sa_column=Column(Integer, nullable=False))
    open_seconds: int | None = Field(default=None, sa_column=Column(Integer, nullable=True))
    close_seconds: int | None = Field(default=None, sa_column=Column(Integer, nullable=True))
    lat: float | None = Field(default=None, sa_column=Column(budget_type(), nullable=True))
    lng: float | None = Field(default=None, sa_column=Column(budget_type(), nullable=True))
    coord_source: str | None = Field(default=None, sa_column=Column(OracleText(), nullable=True))
    coord_retrieved_at: datetime | None = Field(
        default=None, sa_column=Column(PortableDateTime(), nullable=True)
    )
    notes: str | None = Field(default=None, sa_column=Column(OracleText(), nullable=True))
    created_at: datetime = Field(
        default_factory=utc_now, sa_column=Column(PortableDateTime(), nullable=False)
    )
    updated_at: datetime = Field(
        default_factory=utc_now, sa_column=Column(PortableDateTime(), nullable=False)
    )
