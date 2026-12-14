"""Check user service functions and settings directly, without HTTP."""

import os

import pytest
from sqlmodel import Session, SQLModel, create_engine

from app.core.config import Settings
from app.users.models import User
from app.users.service import ensure_test_user


def test_an_old_fake_auth_setting_is_ignored(monkeypatch: pytest.MonkeyPatch) -> None:
    """FAKE_AUTH was removed: an old .env or environment value changes nothing."""
    monkeypatch.setenv("FAKE_AUTH", "true")

    assert not hasattr(Settings(_env_file=None), "fake_auth")


# Empty means "not set": CI passes an empty value on Windows, which has no PostgreSQL.
POSTGRES_URL = os.environ.get("TEST_POSTGRES_URL") or None


@pytest.mark.skipif(POSTGRES_URL is None, reason="TEST_POSTGRES_URL is not set")
def test_new_user_after_seeding_gets_next_id_on_postgres() -> None:
    """Seeding ID 1 must not make PostgreSQL hand out ID 1 again."""
    engine = create_engine(POSTGRES_URL)
    User.metadata.drop_all(engine, tables=[User.__table__])
    SQLModel.metadata.create_all(engine, tables=[User.__table__])
    try:
        with Session(engine) as session:
            ensure_test_user(session)
            new_user = User(name="New User", email="new@example.com")
            session.add(new_user)
            session.commit()
            session.refresh(new_user)

            assert new_user.id == 2
    finally:
        User.metadata.drop_all(engine, tables=[User.__table__])
        engine.dispose()
