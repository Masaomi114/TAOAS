"""Database tables owned by the datasources module.

Table names start with "datasource_". The user is linked by table name only,
so this module never imports users.models.
"""

from datetime import datetime

from sqlalchemy import Column
from sqlmodel import Field, SQLModel

from app.core.db_types import OracleText, PortableBoolean, PortableDateTime, indexed_text, primary_key


class DataSourceSetting(SQLModel, table=True):
    """The integration lead's choice for one service, e.g. "weather".

    A missing row, or provider=None, means "not chosen on the Data Sources
    page": the environment variable or the default ("mock") is used instead.
    """

    __tablename__ = "datasource_setting"

    id: int | None = Field(default=None, sa_column=primary_key("datasource_setting_seq"))
    # "weather", "geocoding", "news" or "routes".
    service: str = Field(sa_column=Column(indexed_text(64), unique=True, nullable=False))
    provider: str | None = Field(default=None, sa_column=Column(OracleText(), nullable=True))
    # Fernet-encrypted API key. The plain key is never stored.
    api_key_encrypted: str | None = Field(default=None, sa_column=Column(OracleText(), nullable=True))
    # Result of the latest "Test connection".
    last_test_at: datetime | None = Field(default=None, sa_column=Column(PortableDateTime(), nullable=True))
    last_test_ok: bool | None = Field(default=None, sa_column=Column(PortableBoolean(), nullable=True))
    last_test_message: str | None = Field(default=None, sa_column=Column(OracleText(), nullable=True))
    # When and by whom the provider or API key was last changed.
    updated_at: datetime | None = Field(default=None, sa_column=Column(PortableDateTime(), nullable=True))
    updated_by_user_id: int | None = Field(default=None, foreign_key="user_account.id")
