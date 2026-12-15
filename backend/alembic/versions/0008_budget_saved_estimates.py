"""Persist immutable budget estimate snapshots."""

from alembic import op
import sqlalchemy as sa

from app.core.db_types import OracleText, PortableDateTime, PortableJSON, budget_type

revision = "0008_budget_estimates"
down_revision = "0007_itinerary_snapshot"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the budget module's snapshot history table."""
    if op.get_context().dialect.name == "oracle":
        for name in ("budget_estimate_seq", "budget_plan_seq", "budget_expense_seq"):
            op.execute(sa.schema.CreateSequence(sa.Sequence(name, start=1)))
    op.create_table(
        "budget_estimate",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("trip_id", sa.Integer(), nullable=False),
        sa.Column("estimated_at", PortableDateTime(), nullable=False),
        sa.Column("payload", PortableJSON(), nullable=False),
        sa.ForeignKeyConstraint(["trip_id"], ["trip_plan.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_budget_estimate"),
    )
    op.create_index("ix_budget_estimate_trip_id", "budget_estimate", ["trip_id"])
    op.create_table(
        "budget_plan",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("trip_id", sa.Integer(), nullable=False),
        sa.Column("adults", sa.Integer(), nullable=False),
        sa.Column("minors", sa.Integer(), nullable=False),
        sa.Column("travel_total", budget_type(), nullable=False),
        sa.Column("accommodation_total", budget_type(), nullable=False),
        sa.Column("other_total", budget_type(), nullable=False),
        sa.Column("updated_at", PortableDateTime(), nullable=False),
        sa.ForeignKeyConstraint(["trip_id"], ["trip_plan.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_budget_plan"),
        sa.UniqueConstraint("trip_id", name="uq_budget_plan_trip"),
    )
    op.create_table(
        "budget_expense",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("trip_id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("category", sa.String(length=24), nullable=False),
        sa.Column("amount", budget_type(), nullable=False),
        sa.Column("expense_date", sa.Date(), nullable=False),
        sa.Column("description", OracleText(), nullable=False),
        sa.Column("traveller_name", OracleText(), nullable=True),
        sa.Column("created_at", PortableDateTime(), nullable=False),
        sa.Column("updated_at", PortableDateTime(), nullable=False),
        sa.ForeignKeyConstraint(["trip_id"], ["trip_plan.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_budget_expense"),
    )
    op.create_index("ix_budget_expense_trip_id", "budget_expense", ["trip_id"])


def downgrade() -> None:
    """Drop the budget snapshot table and its Oracle sequence."""
    if op.get_context().dialect.name == "oracle":
        for table, sequence in (
            ("budget_expense", "budget_expense_seq"),
            ("budget_plan", "budget_plan_seq"),
            ("budget_estimate", "budget_estimate_seq"),
        ):
            op.execute(f"DROP TABLE {table} PURGE")
            op.execute(sa.schema.DropSequence(sa.Sequence(sequence)))
    else:
        op.drop_table("budget_expense")
        op.drop_table("budget_plan")
        op.drop_table("budget_estimate")
