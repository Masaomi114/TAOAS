"""Tests for scripts/oracle_test.py (test-oracle.cmd): no Oracle, no services touched."""

import subprocess
from pathlib import Path

import pytest

from scripts import oracle_test
from scripts.oracle_setup import SetupError


def completed(returncode: int = 0, stdout: str = "") -> subprocess.CompletedProcess:
    """A fake finished process."""
    return subprocess.CompletedProcess(args=[], returncode=returncode, stdout=stdout)


def test_service_state_comes_from_sc_query() -> None:
    """RUNNING in `sc query` means running; a stopped or unknown service does not."""
    assert oracle_test.service_running("X", run=lambda *a, **k: completed(0, "STATE : 4  RUNNING"))
    assert not oracle_test.service_running("X", run=lambda *a, **k: completed(0, "STATE : 1  STOPPED"))
    assert not oracle_test.service_running("X", run=lambda *a, **k: completed(1060, ""))


def test_only_stopped_services_are_started() -> None:
    """Nothing happens when both run; otherwise only the stopped ones are started, together."""
    started: list[list[str]] = []
    oracle_test.ensure_services(running=lambda name: True, start=started.append)
    assert started == []
    oracle_test.ensure_services(running=lambda name: name == "OracleServiceXE", start=started.append)
    assert started == [["OracleXETNSListener"]]


def test_services_start_through_one_elevated_powershell() -> None:
    """One UAC prompt starts every stopped service; a failure is reported."""
    calls: list[list[str]] = []

    def fake_run(command: list[str], **kwargs: object) -> subprocess.CompletedProcess:
        calls.append(command)
        return completed(0)

    oracle_test.start_services(["OracleXETNSListener", "OracleServiceXE"], run=fake_run)
    assert len(calls) == 1 and "-Verb RunAs" in calls[0][-1]
    assert "Start-Service OracleXETNSListener, OracleServiceXE" in calls[0][-1]
    with pytest.raises(SetupError, match="Could not start"):
        oracle_test.start_services(["OracleServiceXE"], run=lambda *a, **k: completed(1))


class FakeClock:
    """A clock that moves forward only when waited on."""

    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now

    def wait(self, seconds: float) -> None:
        self.now += seconds


def test_login_is_retried_only_while_oracle_starts() -> None:
    """No listener -> wait and retry; success ends the wait."""
    attempts = iter([Exception("ORA-12541: TNS:no listener"), Exception("ORA-01033: initialization"), None])

    def try_login() -> None:
        error = next(attempts)
        if error:
            raise error

    clock = FakeClock()
    oracle_test.wait_until_ready(try_login, wait=clock.wait, clock=clock)
    assert clock.now == 2 * oracle_test.READY_POLL_S


@pytest.mark.parametrize(
    ("message", "expected"),
    [("ORA-01017: invalid username/password", "password was not accepted"), ("ORA-28000: locked", "ORA-28000")],
)
def test_wrong_password_and_other_errors_stop_at_once(message: str, expected: str) -> None:
    """A wrong password is never retried (that could lock the account)."""
    calls = []

    def try_login() -> None:
        calls.append(1)
        raise Exception(message)

    with pytest.raises(SetupError, match=expected):
        oracle_test.wait_until_ready(try_login, wait=lambda s: None)
    assert len(calls) == 1


def test_waiting_has_a_time_limit() -> None:
    """A database that never comes up stops the run with the last error."""
    clock = FakeClock()

    def never_ready() -> None:
        raise Exception("ORA-12514: listener does not know of service")

    with pytest.raises(SetupError, match="did not become ready"):
        oracle_test.wait_until_ready(never_ready, timeout_s=20, wait=clock.wait, clock=clock)


def test_pytest_runs_the_live_test_in_a_private_folder(tmp_path: Path) -> None:
    """Same test file as `oracle_setup test`, plus its own basetemp and no cache."""
    arguments = oracle_test.pytest_arguments(tmp_path / "basetemp")
    assert arguments[:3] == ["-m", "pytest", "tests/core/test_oracle_live.py"]
    assert "--basetemp" in arguments and str(tmp_path / "basetemp") in arguments
    assert "no:cacheprovider" in arguments


def test_ors_runner_runs_only_the_live_test(tmp_path: Path) -> None:
    """test-ors.cmd runs the opt-in live test in a private folder."""
    from scripts import ors_test

    arguments = ors_test.pytest_arguments(tmp_path / "basetemp")
    assert arguments[:3] == ["-m", "pytest", ors_test.LIVE_TEST]
    assert Path(ors_test.BACKEND, ors_test.LIVE_TEST).is_file()
    assert str(tmp_path / "basetemp") in arguments
