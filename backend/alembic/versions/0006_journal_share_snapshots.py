"""Store single-post share snapshots and copies of their photos."""

from alembic import op
import sqlalchemy as sa
from app.core.db_types import OracleText, indexed_text

revision = "0006_journal_share_snapshots"
down_revision = "0005_journal_photos"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "journal_post_share",
        sa.Column("code", indexed_text(43), primary_key=True),
        sa.Column("entry_id", sa.Integer(), sa.ForeignKey("journal_entry.id", ondelete="CASCADE"), nullable=False),
        sa.Column("text", OracleText(), nullable=False),
        sa.Column("place_name", OracleText(), nullable=True),
        sa.UniqueConstraint("entry_id"),
    )
    op.create_table(
        "journal_shared_photo",
        sa.Column("share_code", indexed_text(43), sa.ForeignKey("journal_post_share.code", ondelete="CASCADE"), primary_key=True),
        sa.Column("position", sa.Integer(), primary_key=True),
        sa.Column("mime_type", indexed_text(32), nullable=False),
        sa.Column("contents", sa.LargeBinary(), nullable=False),
    )


def downgrade() -> None:
    for table in ("journal_shared_photo", "journal_post_share"):
        if op.get_context().dialect.name == "oracle":
            op.execute(f"DROP TABLE {table} PURGE")
        else:
            op.drop_table(table)
