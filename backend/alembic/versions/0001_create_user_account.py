"""Create user accounts.

Revision ID: 0001_user_account
Revises:
"""

from alembic import op
import sqlalchemy as sa
import sqlmodel

revision = "0001_user_account"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the users module's account table."""
    op.create_table(
        "user_account",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sqlmodel.AutoString(), nullable=False),
        sa.Column("email", sqlmodel.AutoString(), nullable=False),
        sa.Column("password_hash", sqlmodel.AutoString(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("email"),
    )


def downgrade() -> None:
    """Remove the users module's account table."""
    op.drop_table("user_account")
