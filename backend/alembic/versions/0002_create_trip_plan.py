"""Create trips.

Revision ID: 0002_trip_plan
Revises: 0001_user_account
"""

from alembic import op
import sqlalchemy as sa
import sqlmodel

from app.core.db_types import OracleText, PortableDateTime, PortableJSON, budget_type

revision = "0002_trip_plan"
down_revision = "0001_user_account"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the trips module's trip table."""
    oracle = op.get_context().dialect.name == "oracle"
    if oracle:
        op.execute(sa.schema.CreateSequence(sa.Sequence("trip_plan_seq", start=1)))
    op.create_table(
        "trip_plan",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("origin", OracleText() if oracle else sqlmodel.AutoString(), nullable=False),
        sa.Column("destination", OracleText() if oracle else sqlmodel.AutoString(), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("travellers", sa.Integer(), nullable=False),
        sa.Column("budget", budget_type() if oracle else sa.Float(), nullable=False),
        sa.Column("currency", OracleText() if oracle else sqlmodel.AutoString(), nullable=False),
        sa.Column("interests", PortableJSON() if oracle else sa.JSON(), nullable=False),
        sa.Column("request_text", OracleText() if oracle else sqlmodel.AutoString(), nullable=True),
        sa.Column("created_at", PortableDateTime() if oracle else sa.DateTime(), nullable=False),
        sa.Column("updated_at", PortableDateTime() if oracle else sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user_account.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_trip_plan_user_id", "trip_plan", ["user_id"], unique=False)


def downgrade() -> None:
    """Remove the trips module's trip table."""
    op.drop_index("ix_trip_plan_user_id", table_name="trip_plan")
    if op.get_context().dialect.name == "oracle":
        # Purge only this migration's table, never the schema-wide recycle bin.
        op.execute("DROP TABLE trip_plan PURGE")
        op.execute(sa.schema.DropSequence(sa.Sequence("trip_plan_seq")))
    else:
        op.drop_table("trip_plan")
