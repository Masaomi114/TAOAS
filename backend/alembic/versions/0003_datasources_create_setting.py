"""Create data-source settings.

Revision ID: 0003_datasources_setting
Revises: 0002_trip_plan
"""

from alembic import op
import sqlalchemy as sa
import sqlmodel

from app.core.db_types import OracleText, PortableBoolean, PortableDateTime, indexed_text

revision = "0003_datasources_setting"
down_revision = "0002_trip_plan"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the datasources module's settings table."""
    oracle = op.get_context().dialect.name == "oracle"
    if oracle:
        op.execute(sa.schema.CreateSequence(sa.Sequence("datasource_setting_seq", start=1)))
    op.create_table(
        "datasource_setting",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("service", indexed_text(64) if oracle else sqlmodel.AutoString(), nullable=False),
        sa.Column("provider", OracleText() if oracle else sqlmodel.AutoString(), nullable=True),
        sa.Column("api_key_encrypted", OracleText() if oracle else sqlmodel.AutoString(), nullable=True),
        sa.Column("last_test_at", PortableDateTime() if oracle else sa.DateTime(), nullable=True),
        sa.Column("last_test_ok", PortableBoolean() if oracle else sa.Boolean(), nullable=True),
        sa.Column("last_test_message", OracleText() if oracle else sqlmodel.AutoString(), nullable=True),
        sa.Column("updated_at", PortableDateTime() if oracle else sa.DateTime(), nullable=True),
        sa.Column("updated_by_user_id", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(["updated_by_user_id"], ["user_account.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("service"),
    )


def downgrade() -> None:
    """Remove the datasources module's settings table."""
    if op.get_context().dialect.name == "oracle":
        # Purge only this migration's table, never the schema-wide recycle bin.
        op.execute("DROP TABLE datasource_setting PURGE")
        op.execute(sa.schema.DropSequence(sa.Sequence("datasource_setting_seq")))
    else:
        op.drop_table("datasource_setting")
