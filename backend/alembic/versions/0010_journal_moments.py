"""Opt-in journal feed and member likes. Existing entries stay private."""

from alembic import op
import sqlalchemy as sa

from app.core.db_types import OracleText, PortableDateTime

revision = "0010_journal_moments"
down_revision = "0009_budget_currency"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "journal_moment",
        sa.Column("entry_id", sa.Integer(), sa.ForeignKey("journal_entry.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("author_name", OracleText(), nullable=False),
        sa.Column("published_at", PortableDateTime(), nullable=False),
    )
    op.create_table(
        "journal_like",
        sa.Column("entry_id", sa.Integer(), sa.ForeignKey("journal_moment.entry_id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("user_account.id", ondelete="CASCADE"), primary_key=True),
    )


def downgrade() -> None:
    for table in ("journal_like", "journal_moment"):
        if op.get_context().dialect.name == "oracle":
            op.execute(f"DROP TABLE {table} PURGE")
        else:
            op.drop_table(table)
