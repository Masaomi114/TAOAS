"""Initialize Oracle consistently before the first DBAPI connection."""

from threading import Lock
from typing import Any

from sqlalchemy.dialects.oracle import NCLOB, NVARCHAR2
from sqlalchemy.types import TypeDecorator

from app.core.config import Settings

_client_lock = Lock()
_client_configuration: tuple[str | None, str | None] | None = None


def initialize_oracle_client(config: Settings) -> None:
    """Load Thick mode once, never silently switching configuration or mode."""
    import oracledb

    global _client_configuration
    if not config.oracle_thick_mode:
        if not oracledb.is_thin_mode():
            raise RuntimeError("Oracle Thick mode is already initialized in this process")
        return
    configuration = (config.oracle_client_lib_dir or None, config.oracle_client_config_dir or None)
    with _client_lock:
        if _client_configuration is not None:
            if configuration != _client_configuration:
                raise RuntimeError("Oracle Client configuration changed; restart the process")
            return
        oracledb.init_oracle_client(
            lib_dir=configuration[0],
            config_dir=configuration[1],
        )
        _client_configuration = configuration


def configure_oracle_input_sizes(
    inputsizes: dict[Any, Any], cursor: Any, statement: str,
    parameters: Any, context: Any,
) -> None:
    """Bind LOBs as actual LOBs and bound short national strings explicitly.

    SQLAlchemy 2.1 binds NCLOB payloads as expandable NVARCHAR by default.
    Oracle 11g can reject a later string bind whose maximum converted size may
    exceed 4000 bytes (ORA-24816), even when the actual string is short.
    Keep NCLOB locators for payloads and use the declared NVARCHAR2 length for
    indexed keys. No schema changes, bind reordering or value logging is needed.
    """
    import oracledb

    for bind_parameter in inputsizes:
        storage_type = bind_parameter.type.dialect_impl(context.dialect)
        if isinstance(storage_type, TypeDecorator):
            storage_type = storage_type.impl
        if isinstance(storage_type, NCLOB):
            inputsizes[bind_parameter] = oracledb.DB_TYPE_NCLOB
        elif isinstance(storage_type, NVARCHAR2) and storage_type.length is not None:
            array_size = len(parameters) if context.executemany else 1
            inputsizes[bind_parameter] = cursor.var(
                oracledb.DB_TYPE_NVARCHAR, size=storage_type.length,
                arraysize=max(1, array_size),
            )
