"""Record the original currency of budget plans and ledger entries."""

from alembic import op
import sqlalchemy as sa

revision = "0009_budget_currency"
down_revision = "0008_budget_estimates"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Leave historical currency unknown when no reliable evidence exists."""
    op.add_column("budget_plan", sa.Column("currency", sa.String(3), nullable=True))
    op.add_column("budget_expense", sa.Column("currency", sa.String(3), nullable=True))


def downgrade() -> None:
    """Remove the added columns without changing existing budget records."""
    op.drop_column("budget_expense", "currency")
    op.drop_column("budget_plan", "currency")
