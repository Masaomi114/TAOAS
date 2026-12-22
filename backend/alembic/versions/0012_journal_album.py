"""Add revocable trip albums independent of single-post links."""

import sqlalchemy as sa
from alembic import op

from app.core.db_types import OracleText, indexed_text

revision = "0012_journal_album"
down_revision = "0011_journal_community"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "journal_album",
        sa.Column("code", indexed_text(43), primary_key=True),
        sa.Column("journal_id", sa.Integer(), sa.ForeignKey("journal_book.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("title", OracleText(), nullable=False),
    )
    op.create_table(
        "journal_album_post",
        sa.Column("entry_id", sa.Integer(), sa.ForeignKey("journal_entry.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("code", indexed_text(43), sa.ForeignKey("journal_album.code", ondelete="CASCADE"), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("day", indexed_text(10), nullable=False),
        sa.Column("place", OracleText()),
        sa.Column("text", OracleText(), nullable=False),
    )
    op.create_index("ix_journal_album_post_code", "journal_album_post", ["code"])
    op.create_table(
        "journal_album_photo",
        sa.Column("entry_id", sa.Integer(), sa.ForeignKey("journal_album_post.entry_id", ondelete="CASCADE"), primary_key=True),
        sa.Column("position", sa.Integer(), primary_key=True),
        sa.Column("mime_type", indexed_text(32), nullable=False),
        sa.Column("contents", sa.LargeBinary(), nullable=False),
    )


def downgrade() -> None:
    for name in ("journal_album_photo", "journal_album_post", "journal_album"):
        if op.get_context().dialect.name == "oracle":
            op.execute(f"DROP TABLE {name} PURGE")
        else:
            op.drop_table(name)
