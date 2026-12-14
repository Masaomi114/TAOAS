"""Run the Oracle acceptance test with one password prompt (test-oracle.cmd).

Steps, in order:

1. Read the saved non-secret connection settings from backend/oracle-dev.local
   (the same file start-dev.cmd uses; asked once on first use).
2. Ask for the TAOAS_TEST password, hidden. It is never saved or printed.
3. If the Oracle listener or database service is stopped, start them. Starting
   a Windows service needs administrator rights, so Windows shows one UAC
   prompt. Then wait until TAOAS_TEST can really log in.
4. Run tests/core/test_oracle_live.py in a private temporary folder (removed
   afterwards), so pytest never trips over another run's leftover folder.

TAOAS_TEST must be empty before the run, as for `oracle_setup test`.
"""

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable
from pathlib import Path

from app.core.config import Settings
from app.core.oracle import initialize_oracle_client
from scripts.dev import BACKEND, connection_config
from scripts.oracle_setup import SetupError, application_url, hidden_password

# Windows services of Oracle Database XE: the listener and the database itself.
ORACLE_SERVICES = ("OracleXETNSListener", "OracleServiceXE")
# How long to wait for a just-started database to accept logins.
READY_TIMEOUT_S = 180
READY_POLL_S = 5
# Oracle errors that mean "not up yet", not "wrong settings":
# no listener, service not registered yet, instance starting, blocked or shutting down.
NOT_READY_ERRORS = {"ORA-12541", "ORA-12514", "ORA-12528", "ORA-01033", "ORA-01034", "ORA-12537"}


def service_running(name: str, run: Callable[..., subprocess.CompletedProcess] = subprocess.run) -> bool:
    """True when the Windows service is RUNNING (asks `sc query`, needs no admin rights)."""
    result = run(["sc", "query", name], capture_output=True, text=True)
    return result.returncode == 0 and "RUNNING" in result.stdout


def start_services(names: list[str], run: Callable[..., subprocess.CompletedProcess] = subprocess.run) -> None:
    """Start stopped services through one elevated PowerShell (Windows shows a UAC prompt)."""
    service_list = ", ".join(names)
    elevated = (
        "Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden "
        f"-ArgumentList '-NoProfile','-Command','Start-Service {service_list}'"
    )
    print(f"Starting {service_list} (confirm the Windows administrator prompt) ...", flush=True)
    result = run(["powershell", "-NoProfile", "-Command", elevated])
    if result.returncode != 0:
        raise SetupError("Could not start the Oracle services; start them as administrator and try again")


def ensure_services(
    running: Callable[[str], bool] = service_running,
    start: Callable[[list[str]], None] = start_services,
) -> None:
    """Start whichever Oracle service is stopped; do nothing when both run."""
    stopped = [name for name in ORACLE_SERVICES if not running(name)]
    if stopped:
        start(stopped)


def oracle_error_code(error: Exception) -> str:
    """"ORA-12541" from an Oracle error, or "" when there is none."""
    text = str(error)
    start = text.find("ORA-")
    return text[start : start + 9] if start >= 0 else ""


def wait_until_ready(
    try_login: Callable[[], None],
    timeout_s: float = READY_TIMEOUT_S,
    wait: Callable[[float], None] = time.sleep,
    clock: Callable[[], float] = time.monotonic,
) -> None:
    """Retry the login while Oracle is still starting; other errors stop at once.

    A wrong password (ORA-01017) or locked account must not be retried: that
    would only lock the account.
    """
    deadline = clock() + timeout_s
    while True:
        try:
            try_login()
            return
        except Exception as error:  # oracledb.DatabaseError; kept general so no driver is needed in tests
            code = oracle_error_code(error)
            if code == "ORA-01017":
                raise SetupError("TAOAS_TEST password was not accepted; nothing was tested") from None
            if code not in NOT_READY_ERRORS:
                raise SetupError(f"Cannot log in as TAOAS_TEST ({code or 'connection error'})") from None
            if clock() >= deadline:
                raise SetupError(f"Oracle did not become ready in {timeout_s:.0f} s ({code})") from None
            print(f"Waiting for Oracle to start ({code}) ...", flush=True)
            wait(READY_POLL_S)


def pytest_arguments(basetemp: Path) -> list[str]:
    """The same test run as `oracle_setup test`, in a private temporary folder."""
    return [
        "-m", "pytest", "tests/core/test_oracle_live.py", "-q", "-s", "--tb=short",
        "-p", "no:cacheprovider", "--basetemp", str(basetemp),
    ]


def main() -> int:
    """Prompt once for the password, make sure Oracle runs, then run the acceptance test."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--configure", action="store_true", help="Edit saved non-secret connection settings")
    args = parser.parse_args()
    try:
        config = connection_config(configure=args.configure)
        print(f"Oracle: {config['host']}:{config['port']} / {config['name']} / TAOAS_TEST", flush=True)
        password = hidden_password("TAOAS_TEST password: ")
        sid = config["name"] if config["kind"] == "sid" else ""
        service = config["name"] if config["kind"] == "service_name" else ""

        if os.name == "nt":
            ensure_services()

        import oracledb

        initialize_oracle_client(Settings(oracle_thick_mode=True, oracle_client_lib_dir=config["client_lib_dir"]))
        dsn = (
            oracledb.makedsn(config["host"], config["port"], sid=sid)
            if sid
            else oracledb.makedsn(config["host"], config["port"], service_name=service)
        )

        def try_login() -> None:
            with oracledb.connect(user="TAOAS_TEST", password=password, dsn=dsn):
                pass

        wait_until_ready(try_login)
        print("Oracle is ready. Running the acceptance test ...", flush=True)

        environment = os.environ.copy()
        environment["TEST_ORACLE_URL"] = application_url(
            "TAOAS_TEST", password, config["host"], config["port"], sid, service
        )
        environment["ORACLE_THICK_MODE"] = "true"
        environment["ORACLE_CLIENT_LIB_DIR"] = config["client_lib_dir"]
        environment.pop("PYTEST_ADDOPTS", None)
        workspace = Path(tempfile.mkdtemp(prefix="taoas-oracle-pytest-"))
        try:
            result = subprocess.run(
                [sys.executable, *pytest_arguments(workspace / "basetemp")], cwd=BACKEND, env=environment
            )
        finally:
            shutil.rmtree(workspace, ignore_errors=True)
        print("Oracle acceptance test PASSED" if result.returncode == 0 else "Oracle acceptance test FAILED", flush=True)
        return result.returncode
    except KeyboardInterrupt:
        print("\nStopped.")
        return 1
    except SetupError as error:
        print(str(error), file=sys.stderr)
        return 1
    except (ValueError, OSError, EOFError):
        # Avoid printing an unexpected exception that could include credentials.
        print("Could not run the Oracle test. Check the messages above and connection settings.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
