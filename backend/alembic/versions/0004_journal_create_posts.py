"""Create journal books and posts."""

from alembic import op
import sqlalchemy as sa

from app.core.db_types import OracleText, PortableBoolean, PortableDateTime, PortableJSON

revision = "0004_journal_posts"
down_revision = "0003_datasources_setting"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Add one journal per trip, with a cascading post collection."""
    if op.get_context().dialect.name == "oracle":
        for name in ("journal_book_seq", "journal_entry_seq"):
            op.execute(sa.schema.CreateSequence(sa.Sequence(name, start=1)))
    op.create_table(
        "journal_book",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("trip_id", sa.Integer(), sa.ForeignKey("trip_plan.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", OracleText(), nullable=False),
        sa.Column("created_at", PortableDateTime(), nullable=False),
        sa.UniqueConstraint("trip_id"),
    )
    op.create_table(
        "journal_entry",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("journal_id", sa.Integer(), sa.ForeignKey("journal_book.id", ondelete="CASCADE"), nullable=False),
        sa.Column("text", OracleText(), nullable=False),
        sa.Column("notes", OracleText(), nullable=True),
        sa.Column("place_name", OracleText(), nullable=True),
        sa.Column("itinerary_item_id", sa.Integer(), nullable=True),
        sa.Column("photo_paths", PortableJSON(), nullable=False),
        sa.Column("is_shared", PortableBoolean(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", PortableDateTime(), nullable=False),
        sa.Column("updated_at", PortableDateTime(), nullable=False),
    )
    op.create_index("ix_journal_entry_journal_id", "journal_entry", ["journal_id"])


def downgrade() -> None:
    """Drop the journal tables and their Oracle sequences."""
    for table in ("journal_entry", "journal_book"):
        if op.get_context().dialect.name == "oracle":
            op.execute(f"DROP TABLE {table} PURGE")
            op.execute(sa.schema.DropSequence(sa.Sequence(f"{table}_seq")))
        else:
            op.drop_table(table)
