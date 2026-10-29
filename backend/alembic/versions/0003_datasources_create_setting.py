"""Create data-source settings.

Revision ID: 0003_datasources_setting
Revises: 0002_trip_plan
"""

from alembic import op
import sqlalchemy as sa
import sqlmodel

revision = "0003_datasources_setting"
down_revision = "0002_trip_plan"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the datasources module's settings table."""
    op.create_table(
        "datasource_setting",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("service", sqlmodel.AutoString(), nullable=False),
        sa.Column("provider", sqlmodel.AutoString(), nullable=True),
        sa.Column("api_key_encrypted", sqlmodel.AutoString(), nullable=True),
        sa.Column("last_test_at", sa.DateTime(), nullable=True),
        sa.Column("last_test_ok", sa.Boolean(), nullable=True),
        sa.Column("last_test_message", sqlmodel.AutoString(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.Column("updated_by_user_id", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(["updated_by_user_id"], ["user_account.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("service"),
    )


def downgrade() -> None:
    """Remove the datasources module's settings table."""
    op.drop_table("datasource_setting")
