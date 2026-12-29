"""Check Oracle SQL and lossless codecs without claiming a database connection."""

import io
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import select
from sqlalchemy.dialects import oracle, sqlite
from sqlalchemy.schema import CreateTable

from app.core.db import make_database_engine
from app.core.db_types import OracleText, PortableBoolean, PortableDateTime, PortableJSON
from app.trips.models import Trip
from app.users.models import User
from app.datasources.models import DataSourceSetting


@pytest.mark.parametrize("value", [None, "", "中文😀", "\x00", "\"quoted\"", "long" * 20000])
def test_oracle_text_codec(value: str | None) -> None:
    """Empty strings and every sentinel-like string are distinct from NULL."""
    codec = OracleText()
    dialect = oracle.dialect()
    stored = codec.process_bind_param(value, dialect)
    assert stored != ""
    assert codec.process_result_value(stored, dialect) == value
    assert codec.process_bind_param(value, sqlite.dialect()) == value


def test_oracle_json_and_timestamp() -> None:
    """Nested JSON and microseconds survive the storage boundary."""
    codec = PortableJSON()
    value = {"中文😀": [True, None, "", {"number": 1.25}]}
    stored = codec.process_bind_param(value, oracle.dialect())
    assert stored.isascii()
    assert codec.process_result_value(stored, oracle.dialect()) == value
    when = datetime(2026, 11, 2, 8, 0, 0, 123456, tzinfo=timezone(timedelta(hours=8)))
    assert PortableDateTime().process_bind_param(when, oracle.dialect()) == datetime(2026, 11, 2, 0, 0, 0, 123456)


def test_oracle_model_sql_and_pagination() -> None:
    """11g SQL uses sequences, LOBs, TIMESTAMP and ROWNUM pagination."""
    engine = make_database_engine("oracle+oracledb://TAOAS_TEST:placeholder@localhost:1521/XE")
    try:
        for model in (User, Trip, DataSourceSetting):
            ddl = str(CreateTable(model.__table__).compile(dialect=engine.dialect))
            assert "IDENTITY" not in ddl
            assert "NCLOB" in ddl
            assert len(model.__table__.c.id.default.name.encode("ascii")) <= 30
        sql = str(select(Trip).order_by(Trip.id).limit(2).offset(1).compile(dialect=engine.dialect))
        assert "FETCH FIRST" not in sql
        assert "ROWNUM" in sql
        insert = str(Trip.__table__.insert().values(user_id=1).compile(dialect=engine.dialect))
        assert "trip_plan_seq.nextval" in insert
        assert "RETURNING" in insert
    finally:
        engine.dispose()


@pytest.mark.parametrize("username", ["SYS", "SYSTEM", "sys"])
def test_application_rejects_admin(username: str) -> None:
    """Application engines cannot use administrative schemas."""
    with pytest.raises(ValueError, match="dedicated"):
        make_database_engine(f"oracle+oracledb://{username}:placeholder@localhost/XE")


def test_oracle_offline_full_migration_chain(monkeypatch: pytest.MonkeyPatch) -> None:
    """Compile the earliest migrations too; a later fix cannot rescue invalid DDL."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "database_url", "oracle+oracledb://TAOAS_TEST:placeholder@localhost:1521/XE")
    config = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"), output_buffer=io.StringIO())
    command.upgrade(config, "head", sql=True)
    sql = config.output_buffer.getvalue()
    # Thirteen earlier sequences plus itin_custom_place_seq.
    assert sql.count("CREATE SEQUENCE") == 14
    assert "CREATE SEQUENCE itin_custom_place_seq" in sql
    assert "CREATE TABLE itin_custom_place" in sql
    assert "CREATE SEQUENCE journal_comment_seq" in sql
    assert "CREATE TABLE journal_public_moment" in sql
    assert "CREATE SEQUENCE journal_book_seq" in sql
    assert "CREATE SEQUENCE journal_entry_seq" in sql
    for name in ("budget_estimate", "budget_plan", "budget_expense"):
        assert f"CREATE SEQUENCE {name}_seq" in sql
    assert "START WITH 2" in sql
    assert "NCLOB" in sql and "TIMESTAMP" in sql and "BINARY_DOUBLE" in sql
    assert "IDENTITY" not in sql
    assert "interests JSON" not in sql
    assert "BOOLEAN" not in sql
    assert "last_test_ok INTEGER" in sql
    assert "CREATE TABLE datasource_setting" in sql
    assert "CREATE TABLE itin_version_item" in sql
    assert "expense_date DATE NOT NULL" in sql
    assert "ALTER TABLE budget_plan ADD" in sql and "ALTER TABLE budget_expense ADD" in sql
    assert "currency VARCHAR2(3" in sql
    assert "ON DELETE CASCADE" in sql


def test_oracle_offline_downgrade(monkeypatch: pytest.MonkeyPatch) -> None:
    """Downgrade deletes only the chain's own objects, not a global recycle bin."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "database_url", "oracle+oracledb://TAOAS_TEST:placeholder@localhost:1521/XE")
    config = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"), output_buffer=io.StringIO())
    command.downgrade(config, "head:base", sql=True)
    sql = config.output_buffer.getvalue()
    tables = (
        "itin_custom_place",
        "budget_expense", "budget_plan", "budget_estimate",
        "itin_version_item", "itin_version", "itin_activity", "itin_itinerary",
        "journal_comment", "journal_entry", "journal_book", "datasource_setting", "trip_plan", "user_account",
    )
    for table in tables:
        assert f"DROP TABLE {table} PURGE" in sql
        assert f"DROP SEQUENCE {table}_seq" in sql
    assert "PURGE RECYCLEBIN" not in sql
    assert "ALTER TABLE budget_plan DROP COLUMN currency" in sql
    assert "ALTER TABLE budget_expense DROP COLUMN currency" in sql


def test_client_initialized_before_dbapi_connect(monkeypatch: pytest.MonkeyPatch) -> None:
    """The shared connection hook works for app, migrations and test engines."""
    from app.core import db

    events = []
    monkeypatch.setattr(db, "initialize_oracle_client", lambda config: events.append("client"))
    engine = make_database_engine("oracle+oracledb://TAOAS_TEST:placeholder@localhost:1521/XE")

    def stop_before_network(*args, **kwargs):
        events.append("connect")
        raise RuntimeError("stop before network")

    monkeypatch.setattr(engine.dialect, "connect", stop_before_network)
    try:
        assert events == []
        with pytest.raises(RuntimeError, match="stop before network"):
            engine.connect()
        assert events == ["client", "connect"]
    finally:
        engine.dispose()


@pytest.mark.parametrize("value", [True, False, None])
def test_oracle_numeric_boolean(value: bool | None) -> None:
    """Oracle 11g has numeric boolean storage with real Python bool results."""
    codec = PortableBoolean()
    stored = codec.process_bind_param(value, oracle.dialect())
    assert codec.process_result_value(stored, oracle.dialect()) is value


@pytest.mark.parametrize("dialect_name", ["sqlite", "postgresql"])
def test_original_database_ddl_is_preserved(dialect_name: str) -> None:
    """Oracle-only storage must not leak into SQLite or PostgreSQL schemas."""
    from sqlalchemy.dialects import postgresql

    dialect = sqlite.dialect() if dialect_name == "sqlite" else postgresql.dialect()
    ddl = "\n".join(str(CreateTable(model.__table__).compile(dialect=dialect))
                    for model in (User, Trip, DataSourceSetting))
    assert "NCLOB" not in ddl and "NVARCHAR2" not in ddl
    assert "interests JSON" in ddl
    if dialect_name == "postgresql":
        assert "SERIAL" in ddl and "last_test_ok BOOLEAN" in ddl


@pytest.mark.parametrize("batch_size", [1, 3])
def test_oracle_lob_and_indexed_key_binding(batch_size: int) -> None:
    """Prevent ORA-24816 without shrinking strings or weakening LOB storage."""
    from types import SimpleNamespace

    import oracledb
    from sqlalchemy import bindparam, event, Integer
    from app.core.db_types import indexed_text
    from app.core.oracle import configure_oracle_input_sizes

    engine = make_database_engine("oracle+oracledb://TAOAS_TEST:placeholder@localhost/XE")
    variables = []

    class Cursor:
        def var(self, data_type, size, arraysize):
            variable = (data_type, size, arraysize)
            variables.append(variable)
            return variable

    binds = [bindparam("payload", type_=OracleText()),
             bindparam("email", type_=indexed_text(1000)),
             bindparam("interests", type_=PortableJSON()),
             bindparam("service", type_=indexed_text(64)),
             bindparam("id", type_=Integer())]
    sizes = dict.fromkeys(binds, oracledb.DB_TYPE_NVARCHAR)
    sizes[binds[4]] = int
    context = SimpleNamespace(dialect=engine.dialect, executemany=batch_size > 1)
    try:
        assert event.contains(engine, "do_setinputsizes", configure_oracle_input_sizes)
        configure_oracle_input_sizes(sizes, Cursor(), "", [{}] * batch_size, context)
        assert sizes[binds[0]] == oracledb.DB_TYPE_NCLOB
        assert sizes[binds[2]] == oracledb.DB_TYPE_NCLOB
        assert sizes[binds[1]] == (oracledb.DB_TYPE_NVARCHAR, 1000, batch_size)
        assert sizes[binds[3]] == (oracledb.DB_TYPE_NVARCHAR, 64, batch_size)
        assert sizes[binds[4]] is int
    finally:
        engine.dispose()


def test_oracle_sample_moments_count_query_avoids_lob_equality() -> None:
    """Counting sample stories on Oracle 11g uses IS NOT NULL without comparing NCLOB values."""
    from sqlalchemy import func
    from app.journal.models import JournalPublicMoment

    stmt = (
        select(func.count())
        .select_from(JournalPublicMoment)
        .where(JournalPublicMoment.sample_topic.is_not(None))
    )
    sql = str(stmt.compile(dialect=oracle.dialect()))
    assert "IS NOT NULL" in sql
    assert "=" not in sql
    assert "ORDER BY" not in sql
