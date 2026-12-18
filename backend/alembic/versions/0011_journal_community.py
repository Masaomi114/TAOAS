"""Separate public opt-in from member sharing and add comments."""

from alembic import op
import sqlalchemy as sa
from app.core.db_types import OracleText, PortableDateTime

revision = "0011_journal_community"
down_revision = "0010_journal_moments"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if op.get_context().dialect.name == "oracle":
        op.execute(sa.schema.CreateSequence(sa.Sequence("journal_comment_seq", start=1)))
    op.create_table(
        "journal_public_moment",
        sa.Column("entry_id", sa.Integer(), sa.ForeignKey("journal_moment.entry_id", ondelete="CASCADE"), primary_key=True),
        sa.Column("sample_topic", OracleText()),
        sa.Column("photo_credit", OracleText()),
        sa.Column("source_url", OracleText()),
    )
    op.create_table(
        "journal_comment",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("entry_id", sa.Integer(), sa.ForeignKey("journal_moment.entry_id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("user_account.id", ondelete="CASCADE"), nullable=False),
        sa.Column("author_name", OracleText(), nullable=False),
        sa.Column("text", OracleText(), nullable=False),
        sa.Column("created_at", PortableDateTime(), nullable=False),
    )
    op.create_index("ix_journal_comment_entry_id", "journal_comment", ["entry_id"])


def downgrade() -> None:
    for name in ("journal_comment", "journal_public_moment"):
        if op.get_context().dialect.name == "oracle":
            op.execute(f"DROP TABLE {name} PURGE")
        else:
            op.drop_table(name)
    if op.get_context().dialect.name == "oracle":
        op.execute(sa.schema.DropSequence(sa.Sequence("journal_comment_seq")))
