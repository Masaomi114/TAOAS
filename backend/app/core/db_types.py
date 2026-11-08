"""Portable storage types; Oracle 11g needs explicit text and sequence support."""

import json
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import Boolean, Column, DateTime, Float, Integer, JSON, Sequence, SmallInteger
from sqlalchemy.dialects.oracle import BINARY_DOUBLE, NCLOB, NVARCHAR2, TIMESTAMP
from sqlalchemy.engine import Dialect
from sqlalchemy.types import TypeDecorator, TypeEngine
from sqlmodel import AutoString


class OracleText(TypeDecorator):
    """Keep unbounded strings, including empty strings, losslessly on Oracle.

    Oracle stores these as JSON string literals in NCLOB, so an empty string
    becomes two quote characters instead of SQL NULL. ASCII escaping preserves
    Chinese and emoji even with a legacy database or national character set.
    These columns are payloads: do not compare, index or order their LOB values.
    SQLite and PostgreSQL keep their original AutoString storage and values.
    """

    impl = AutoString
    cache_ok = True

    def load_dialect_impl(self, dialect: Dialect) -> TypeEngine:
        """Use a national LOB only for Oracle."""
        if dialect.name == "oracle":
            return dialect.type_descriptor(NCLOB())
        return dialect.type_descriptor(AutoString())

    def process_bind_param(self, value: str | None, dialect: Dialect) -> str | None:
        """Encode strings while keeping None as SQL NULL."""
        if dialect.name == "oracle" and value is not None:
            return json.dumps(value, ensure_ascii=True)
        return value

    def process_result_value(self, value: Any, dialect: Dialect) -> str | None:
        """Decode LOB text before schemas or services see it."""
        if dialect.name == "oracle" and value is not None:
            if hasattr(value, "read"):
                value = value.read()
            return json.loads(value)
        return value


class PortableJSON(TypeDecorator):
    """Retain native JSON elsewhere and serialize to NCLOB on Oracle 11g."""

    impl = JSON
    cache_ok = True

    def load_dialect_impl(self, dialect: Dialect) -> TypeEngine:
        """Oracle 11g has no JSON column type."""
        if dialect.name == "oracle":
            return dialect.type_descriptor(NCLOB())
        return dialect.type_descriptor(JSON())

    def process_bind_param(self, value: Any, dialect: Dialect) -> Any:
        """Serialize JSON without relying on the database character set."""
        if dialect.name == "oracle":
            return json.dumps(value, ensure_ascii=True)
        return value

    def process_result_value(self, value: Any, dialect: Dialect) -> Any:
        """Return the original list or dictionary to application code."""
        if dialect.name == "oracle" and value is not None:
            if hasattr(value, "read"):
                value = value.read()
            return json.loads(value)
        return value


class PortableBoolean(TypeDecorator):
    """Force numeric booleans on Oracle 11g, even when compiling SQL offline.

    New SQLAlchemy releases may default to Oracle 23 native BOOLEAN before a
    connection has detected the server version. An explicit integer storage type avoids that.
    """

    impl = Boolean
    cache_ok = True

    def load_dialect_impl(self, dialect: Dialect) -> TypeEngine:
        """11g cannot create a native SQL BOOLEAN column."""
        if dialect.name == "oracle":
            return dialect.type_descriptor(SmallInteger())
        return dialect.type_descriptor(Boolean())

    def process_bind_param(self, value: bool | None, dialect: Dialect) -> bool | int | None:
        """Bind Oracle booleans as 0/1 while keeping NULL distinct."""
        if dialect.name == "oracle" and value is not None:
            return int(value)
        return value

    def process_result_value(self, value: bool | int | None, dialect: Dialect) -> bool | None:
        """Give application code real Python booleans rather than integers."""
        return None if value is None else bool(value)


class PortableDateTime(TypeDecorator):
    """Store naive UTC, using TIMESTAMP(6) to retain Oracle microseconds.

    Existing SQLite/PostgreSQL columns are timezone-naive too. Normalize aware
    values to UTC before discarding the offset; naive input already means UTC.
    """

    impl = DateTime
    cache_ok = True

    def load_dialect_impl(self, dialect: Dialect) -> TypeEngine:
        """Oracle DATE would discard microseconds."""
        if dialect.name == "oracle":
            return dialect.type_descriptor(TIMESTAMP())
        return dialect.type_descriptor(DateTime())

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Normalize aware values before saving."""
        if value is not None and value.tzinfo is not None:
            return value.astimezone(timezone.utc).replace(tzinfo=None)
        return value


def primary_key(sequence_name: str, start: int = 1) -> Column:
    """Use a sequence on Oracle; keep SERIAL/rowid behavior on other engines.

    The user sequence starts at 2, reserving ID 1 for temporary authentication.
    SQLAlchemy emits NEXTVAL and RETURNING for normal ORM inserts on Oracle.
    """
    return Column(Integer, Sequence(sequence_name, start=start, optional=True), primary_key=True)


def indexed_text(length: int) -> TypeEngine:
    """Give Oracle indexed keys an explicit national-character length."""
    return AutoString().with_variant(NVARCHAR2(length), "oracle")


def budget_type() -> TypeEngine:
    """Preserve the API's existing binary float precision, including on Oracle."""
    return Float().with_variant(BINARY_DOUBLE(), "oracle")
