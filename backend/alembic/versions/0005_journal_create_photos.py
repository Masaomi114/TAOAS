"""Store private photos with their posts."""

from alembic import op
import sqlalchemy as sa

from app.core.db_types import indexed_text

revision = "0005_journal_photos"
down_revision = "0004_journal_posts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create a table whose rows are removed when their post is deleted."""
    op.create_table(
        "journal_photo",
        sa.Column("id", indexed_text(32), primary_key=True),
        sa.Column("entry_id", sa.Integer(), sa.ForeignKey("journal_entry.id", ondelete="CASCADE"), nullable=False),
        sa.Column("mime_type", indexed_text(32), nullable=False),
        sa.Column("contents", sa.LargeBinary(), nullable=False),
    )
    op.create_index("ix_journal_photo_entry_id", "journal_photo", ["entry_id"])


def downgrade() -> None:
    """Remove the photo table."""
    if op.get_context().dialect.name == "oracle":
        op.execute("DROP TABLE journal_photo PURGE")
    else:
        op.drop_table("journal_photo")
