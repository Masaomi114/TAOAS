"""Create trips.

Revision ID: 0002_trip_plan
Revises: 0001_user_account
"""

from alembic import op
import sqlalchemy as sa
import sqlmodel

revision = "0002_trip_plan"
down_revision = "0001_user_account"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the trips module's trip table."""
    op.create_table(
        "trip_plan",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("origin", sqlmodel.AutoString(), nullable=False),
        sa.Column("destination", sqlmodel.AutoString(), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("travellers", sa.Integer(), nullable=False),
        sa.Column("budget", sa.Float(), nullable=False),
        sa.Column("currency", sqlmodel.AutoString(), nullable=False),
        sa.Column("interests", sa.JSON(), nullable=False),
        sa.Column("request_text", sqlmodel.AutoString(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user_account.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_trip_plan_user_id", "trip_plan", ["user_id"], unique=False)


def downgrade() -> None:
    """Remove the trips module's trip table."""
    op.drop_index("ix_trip_plan_user_id", table_name="trip_plan")
    op.drop_table("trip_plan")
