"""Create trip-scoped itinerary custom places table.

Revision ID: 0013_itinerary_custom_places
Revises: 0012_journal_album
"""

from alembic import op
import sqlalchemy as sa

from app.core.db_types import (
    OracleText,
    PortableDateTime,
    budget_type,
    indexed_text,
)

revision = "0013_itinerary_custom_places"
down_revision = "0012_journal_album"
branch_labels = None
depends_on = None

TABLE_NAME = "itin_custom_place"
SEQ_NAME = "itin_custom_place_seq"
INDEX_NAME = "ix_itin_cplace_trip_id"


def upgrade() -> None:
    """Create the itin_custom_place table and its Oracle sequence."""
    oracle = op.get_context().dialect.name == "oracle"
    if oracle:
        op.execute(sa.schema.CreateSequence(sa.Sequence(SEQ_NAME, start=1)))

    op.create_table(
        TABLE_NAME,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("trip_id", sa.Integer(), nullable=False),
        sa.Column("destination", indexed_text(120), nullable=False),
        sa.Column("name", indexed_text(200), nullable=False),
        sa.Column("place_type", indexed_text(30), nullable=False),
        sa.Column("visit_duration_min", sa.Integer(), nullable=False),
        sa.Column("open_seconds", sa.Integer(), nullable=True),
        sa.Column("close_seconds", sa.Integer(), nullable=True),
        sa.Column("lat", budget_type(), nullable=True),
        sa.Column("lng", budget_type(), nullable=True),
        sa.Column("coord_source", OracleText(), nullable=True),
        sa.Column("coord_retrieved_at", PortableDateTime(), nullable=True),
        sa.Column("notes", OracleText(), nullable=True),
        sa.Column("created_at", PortableDateTime(), nullable=False),
        sa.Column("updated_at", PortableDateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["trip_id"],
            ["trip_plan.id"],
            name="fk_itin_cplace_trip",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_itin_custom_place"),
    )
    op.create_index(INDEX_NAME, TABLE_NAME, ["trip_id"], unique=False)


def downgrade() -> None:
    """Drop itin_custom_place and its Oracle sequence cleanly."""
    op.drop_index(INDEX_NAME, table_name=TABLE_NAME)
    oracle = op.get_context().dialect.name == "oracle"
    if oracle:
        op.execute(f"DROP TABLE {TABLE_NAME} PURGE")
        op.execute(sa.schema.DropSequence(sa.Sequence(SEQ_NAME)))
    else:
        op.drop_table(TABLE_NAME)
