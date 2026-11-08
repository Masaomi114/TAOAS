"""Local Oracle setup with hidden passwords; never put credentials in arguments.

Run from backend: python -m scripts.oracle_setup inspect|init|test|migrate|serve|seed
The init command creates only two new schemas. Existing names are never reused,
reset or dropped. Oracle DDL commits implicitly, so a failure may leave a user.
"""

import argparse
import getpass
import os
import re
import subprocess
import sys

import oracledb
from sqlalchemy.engine import URL

from app.core.config import settings
from app.core.oracle import initialize_oracle_client


class SetupError(Exception):
    """A safe error message that never contains a password or SQL text."""


def hidden_password(prompt: str) -> str:
    """Refuse redirected input instead of falling back to visible input."""
    if not sys.stdin.isatty():
        raise SetupError("Run this command in your own interactive PowerShell for hidden input")
    password = getpass.getpass(prompt)
    if not password:
        raise SetupError("An empty password is not allowed")
    return password


def identifier(value: str) -> str:
    """Accept simple Oracle identifiers only; identifiers cannot be bind values."""
    value = value.upper()
    if not re.fullmatch(r"[A-Z][A-Z0-9_]{0,29}", value):
        raise SetupError("Use a simple Oracle identifier of at most 30 ASCII characters")
    return value


def inspect_database(connection: oracledb.Connection) -> None:
    """Read the connected version, SID/service and both character sets."""
    print("Driver:", oracledb.__version__, "Client:", oracledb.clientversion())
    print("Connected database:", connection.version)
    with connection.cursor() as cursor:
        cursor.execute("SELECT SYS_CONTEXT('USERENV', 'SESSION_USER'), "
                       "SYS_CONTEXT('USERENV', 'DB_NAME'), "
                       "SYS_CONTEXT('USERENV', 'INSTANCE_NAME'), "
                       "SYS_CONTEXT('USERENV', 'SERVICE_NAME') FROM dual")
        print("User / database / instance(SID) / service:", cursor.fetchone())
        cursor.execute("SELECT parameter, value FROM nls_database_parameters "
                       "WHERE parameter IN ('NLS_CHARACTERSET', 'NLS_NCHAR_CHARACTERSET')")
        for parameter, value in cursor:
            print(parameter, value)


def initialize_schemas(connection: oracledb.Connection) -> None:
    """Create empty development/test schemas with limited privileges and quota."""
    names = ("TAOAS_DEV", "TAOAS_TEST")
    with connection.cursor() as cursor:
        # Complete every preflight before the first implicit-commit DDL.
        for name in names:
            cursor.execute("SELECT username FROM dba_users WHERE username = :name", name=name)
            if cursor.fetchone():
                cursor.execute("SELECT object_type, COUNT(*) FROM dba_objects "
                               "WHERE owner = :name GROUP BY object_type", name=name)
                print(name, "already exists; objects:", cursor.fetchall())
                raise SetupError("Existing schema found. No passwords or objects were changed; inspect its purpose first")
        tablespace = identifier(input("Existing permanent tablespace (e.g. USERS): ").strip())
        temporary = identifier(input("Existing temporary tablespace (e.g. TEMP): ").strip())
        for name, contents in ((tablespace, "PERMANENT"), (temporary, "TEMPORARY")):
            cursor.execute("SELECT contents FROM dba_tablespaces WHERE tablespace_name = :name", name=name)
            row = cursor.fetchone()
            if not row or row[0] != contents:
                raise SetupError("Tablespace not found or has the wrong type")
        passwords = {}
        for name in names:
            password = hidden_password(f"New {name} password: ")
            if password != hidden_password("Confirm password: "):
                raise SetupError("Passwords did not match; no DDL executed")
            # Oracle quoted passwords cannot contain quote characters or NUL.
            if '"' in password or "\x00" in password or "\n" in password or "\r" in password:
                raise SetupError("Password cannot contain a quote, NUL or newline")
            passwords[name] = password
        print("Will create TAOAS_DEV and TAOAS_TEST, each with 100M quota.")
        print("Oracle DDL commits implicitly. Failed initialization may leave partial objects.")
        if input("Type CREATE TAOAS SCHEMAS to continue: ") != "CREATE TAOAS SCHEMAS":
            raise SetupError("Cancelled before DDL")
        for name in names:
            # CREATE USER does not support binds for its password. This SQL is
            # executed directly and is never printed, logged or written to disk.
            cursor.execute(f'CREATE USER {name} IDENTIFIED BY "{passwords[name]}" '
                           f'DEFAULT TABLESPACE {tablespace} TEMPORARY TABLESPACE {temporary} '
                           f'QUOTA 100M ON {tablespace}')
            cursor.execute(f"GRANT CREATE SESSION, CREATE TABLE, CREATE SEQUENCE TO {name}")
            print(name, "created with limited privileges")
        passwords.clear()


def application_url(username: str, password: str, host: str, port: int, sid: str, service: str) -> str:
    """Encode credentials safely without printing a connection URL."""
    url = URL.create("oracle+oracledb", username=username, password=password,
                     host=host, port=port, database=sid or None,
                     query={"service_name": service} if service else {})
    return url.render_as_string(hide_password=False)


def main() -> int:
    """Prompt locally, then inspect, initialize or start one requested operation."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["inspect", "init", "test", "migrate", "serve", "seed"])
    parser.add_argument("--local-admin", action="store_true",
                        help="Use local OS SYSDBA authentication only for inspect/init; set ORACLE_SID")
    args = parser.parse_args()
    try:
        if args.local_admin:
            if args.action not in {"inspect", "init"}:
                raise SetupError("Local administrator authentication is only for inspect/init")
            if not os.environ.get("ORACLE_SID"):
                raise SetupError("Set the verified local ORACLE_SID before using --local-admin")
            initialize_oracle_client(settings)
            with oracledb.connect(mode=oracledb.AUTH_MODE_SYSDBA) as connection:
                inspect_database(connection)
                if args.action == "init":
                    initialize_schemas(connection)
            return 0
        host = input("Listener host: ").strip()
        port = int(input("Listener port: ").strip())
        kind = input("Connect with SID or service_name? ").strip().lower()
        if kind not in {"sid", "service_name"}:
            raise SetupError("Choose sid or service_name explicitly")
        name = input(f"{kind}: ").strip()
        if not host or not name:
            raise SetupError("Host and SID/service_name are required")
        username = "TAOAS_TEST" if args.action == "test" else identifier(input("Database username: ").strip())
        if args.action in {"migrate", "serve", "seed"} and username != "TAOAS_DEV":
            raise SetupError("Development commands require TAOAS_DEV")
        password = hidden_password(f"{username} password: ")
        sid = name if kind == "sid" else ""
        service = name if kind == "service_name" else ""
        if args.action in {"inspect", "init"}:
            initialize_oracle_client(settings)
            dsn = oracledb.makedsn(host, port, sid=sid) if sid else oracledb.makedsn(host, port, service_name=service)
            with oracledb.connect(user=username, password=password, dsn=dsn) as connection:
                inspect_database(connection)
                if args.action == "init":
                    initialize_schemas(connection)
            return 0
        url = application_url(username, password, host, port, sid, service)
        environment = os.environ.copy()
        if args.action == "test":
            environment["TEST_ORACLE_URL"] = url
            arguments = ["-m", "pytest", "tests/core/test_oracle_live.py", "-q", "-s", "--tb=short"]
        else:
            environment["DATABASE_URL"] = url
            environment["FAKE_AUTH"] = "true"
            if args.action == "migrate":
                arguments = ["-m", "alembic", "upgrade", "head"]
            elif args.action == "seed":
                # Add/update the original demo trips, without deleting user trips.
                arguments = ["-m", "scripts.seed_demo"]
            else:
                arguments = ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"]
        # Only the child environment contains the password, never its argv.
        return subprocess.call([sys.executable, *arguments], env=environment)
    except SetupError as error:
        print(str(error), file=sys.stderr)
        return 1
    except oracledb.Error as error:
        detail = error.args[0]
        print("Oracle operation failed:", getattr(detail, "full_code", "Oracle error"), file=sys.stderr)
        print("No automatic rollback/cleanup of DDL was attempted; inspect partial objects.", file=sys.stderr)
        return 1
    except (ValueError, EOFError):
        print("Invalid or incomplete interactive input", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
