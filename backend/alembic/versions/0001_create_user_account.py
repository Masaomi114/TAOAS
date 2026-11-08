"""Create user accounts.

Revision ID: 0001_user_account
Revises:
"""

from alembic import op
import sqlalchemy as sa
import sqlmodel

from app.core.db_types import OracleText, PortableDateTime, indexed_text

revision = "0001_user_account"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the users module's account table."""
    oracle = op.get_context().dialect.name == "oracle"
    if oracle:
        op.execute(sa.schema.CreateSequence(sa.Sequence("user_account_seq", start=2)))
    op.create_table(
        "user_account",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", OracleText() if oracle else sqlmodel.AutoString(), nullable=False),
        sa.Column("email", indexed_text(1000) if oracle else sqlmodel.AutoString(), nullable=False),
        sa.Column("password_hash", OracleText() if oracle else sqlmodel.AutoString(), nullable=True),
        sa.Column("created_at", PortableDateTime() if oracle else sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("email"),
    )


def downgrade() -> None:
    """Remove the users module's account table."""
    if op.get_context().dialect.name == "oracle":
        # Purge only this migration's table, never the schema-wide recycle bin.
        op.execute("DROP TABLE user_account PURGE")
        op.execute(sa.schema.DropSequence(sa.Sequence("user_account_seq")))
    else:
        op.drop_table("user_account")
