"""Database tables owned by the datasources module.

Table names start with "datasource_". The user is linked by table name only,
so this module never imports users.models.
"""

from datetime import datetime

from sqlmodel import Field, SQLModel


class DataSourceSetting(SQLModel, table=True):
    """The integration lead's choice for one service, e.g. "weather".

    A missing row, or provider=None, means "not chosen on the Data Sources
    page": the environment variable or the default ("mock") is used instead.
    """

    __tablename__ = "datasource_setting"

    id: int | None = Field(default=None, primary_key=True)
    # "weather", "geocoding", "news" or "routes".
    service: str = Field(unique=True)
    provider: str | None = None
    # Fernet-encrypted API key. The plain key is never stored.
    api_key_encrypted: str | None = None
    # Result of the latest "Test connection".
    last_test_at: datetime | None = None
    last_test_ok: bool | None = None
    last_test_message: str | None = None
    # When and by whom the provider or API key was last changed.
    updated_at: datetime | None = None
    updated_by_user_id: int | None = Field(default=None, foreign_key="user_account.id")
