"""Create itinerary snapshot tables.

Revision ID: 0007_itinerary_snapshot
Revises: 0006_journal_share_snapshots
"""

from alembic import op
import sqlalchemy as sa
import sqlmodel

from app.core.db_types import (
    OracleText,
    PortableBoolean,
    PortableDateTime,
    PortableJSON,
    indexed_text,
)

revision = "0007_itinerary_snapshot"
down_revision = "0006_journal_share_snapshots"
branch_labels = None
depends_on = None

# Created in this order and dropped in reverse order (children first).
TABLES = ["itin_itinerary", "itin_activity", "itin_version", "itin_version_item"]


def upgrade() -> None:
    """Create the itinerary module's four tables."""
    oracle = op.get_context().dialect.name == "oracle"
    if oracle:
        for table in TABLES:
            op.execute(sa.schema.CreateSequence(sa.Sequence(f"{table}_seq", start=1)))

    def short_text(length: int) -> sa.types.TypeEngine:
        """Indexed or compared short strings."""
        return indexed_text(length) if oracle else sqlmodel.AutoString()

    def long_text() -> sa.types.TypeEngine:
        """Free text that is never compared."""
        return OracleText() if oracle else sqlmodel.AutoString()

    def timestamp() -> sa.types.TypeEngine:
        """A naive UTC timestamp."""
        return PortableDateTime() if oracle else sa.DateTime()

    def json_payload() -> sa.types.TypeEngine:
        """A JSON list or object."""
        return PortableJSON() if oracle else sa.JSON()

    op.create_table(
        "itin_itinerary",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("trip_id", sa.Integer(), nullable=False),
        sa.Column("current_version", sa.Integer(), nullable=False),
        sa.Column("updated_at", timestamp(), nullable=False),
        sa.ForeignKeyConstraint(["trip_id"], ["trip_plan.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("trip_id"),
    )
    op.create_table(
        "itin_activity",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("trip_id", sa.Integer(), nullable=False),
        sa.Column("attraction_id", short_text(100), nullable=False),
        sa.Column("created_at", timestamp(), nullable=False),
        sa.ForeignKeyConstraint(["trip_id"], ["trip_plan.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_itin_activity_trip_id", "itin_activity", ["trip_id"], unique=False)
    op.create_table(
        "itin_version",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("itinerary_id", sa.Integer(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("generated_at", timestamp(), nullable=False),
        sa.Column("timezone", short_text(40), nullable=False),
        sa.Column("algorithm_version", short_text(40), nullable=False),
        sa.Column("input_snapshot", json_payload(), nullable=False),
        sa.Column("generation_input", json_payload(), nullable=False),
        sa.Column("unscheduled", json_payload(), nullable=False),
        sa.Column("change_kind", short_text(20), nullable=False),
        sa.ForeignKeyConstraint(["itinerary_id"], ["itin_itinerary.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("itinerary_id", "version"),
    )
    op.create_index(
        "ix_itin_version_itinerary_id", "itin_version", ["itinerary_id"], unique=False
    )
    op.create_table(
        "itin_version_item",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("version_id", sa.Integer(), nullable=False),
        sa.Column("activity_id", sa.Integer(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("start_seconds", sa.Integer(), nullable=False),
        sa.Column("end_seconds", sa.Integer(), nullable=False),
        sa.Column("priority", short_text(10), nullable=False),
        sa.Column("locked", PortableBoolean() if oracle else sa.Boolean(), nullable=False),
        sa.Column("travel_time_min", sa.Integer(), nullable=True),
        sa.Column("travel_time_status", short_text(20), nullable=False),
        sa.Column("travel_time_source", long_text(), nullable=True),
        sa.Column("travel_time_retrieved_at", timestamp(), nullable=True),
        sa.Column("attraction", json_payload(), nullable=False),
        sa.Column("reminders", json_payload(), nullable=False),
        sa.ForeignKeyConstraint(["version_id"], ["itin_version.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["activity_id"], ["itin_activity.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_itin_vitem_version_id", "itin_version_item", ["version_id"], unique=False)
    op.create_index(
        "ix_itin_vitem_activity_id", "itin_version_item", ["activity_id"], unique=False
    )


def downgrade() -> None:
    """Remove the itinerary module's tables, children first."""
    op.drop_index("ix_itin_vitem_activity_id", table_name="itin_version_item")
    op.drop_index("ix_itin_vitem_version_id", table_name="itin_version_item")
    op.drop_index("ix_itin_version_itinerary_id", table_name="itin_version")
    op.drop_index("ix_itin_activity_trip_id", table_name="itin_activity")
    oracle = op.get_context().dialect.name == "oracle"
    for table in reversed(TABLES):
        if oracle:
            # Purge only this migration's tables, never the schema-wide recycle bin.
            op.execute(f"DROP TABLE {table} PURGE")
            op.execute(sa.schema.DropSequence(sa.Sequence(f"{table}_seq")))
        else:
            op.drop_table(table)
