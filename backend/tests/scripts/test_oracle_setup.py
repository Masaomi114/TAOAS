"""Safety checks for local Oracle setup; no administrator connection is made."""

import pytest
from sqlalchemy.engine import make_url

from scripts import oracle_setup


def test_hidden_input_refuses_redirected_stdin(monkeypatch: pytest.MonkeyPatch) -> None:
    """Never fall back to echoing a password into logs or redirected input."""
    monkeypatch.setattr(oracle_setup.sys.stdin, "isatty", lambda: False)
    with pytest.raises(oracle_setup.SetupError, match="interactive"):
        oracle_setup.hidden_password("Password: ")


def test_url_encodes_special_credentials() -> None:
    """The URL builder escapes reserved characters and separates SID/service."""
    password = "synthetic@#/:?%"
    for sid, service in (("XE", ""), ("", "XE")):
        rendered = oracle_setup.application_url("TAOAS_TEST", password, "host", 1521, sid, service)
        parsed = make_url(rendered)
        assert parsed.password == password
        assert parsed.database == (sid or None)
        assert parsed.query == ({"service_name": service} if service else {})


@pytest.mark.parametrize("name", ["A; DROP USER X", '"quoted"', "A" * 31, "x y"])
def test_reject_non_simple_identifier(name: str) -> None:
    """DDL identifiers must not become SQL injection paths."""
    with pytest.raises(oracle_setup.SetupError):
        oracle_setup.identifier(name)


def test_existing_schema_stops_before_ddl_or_password_prompt(monkeypatch: pytest.MonkeyPatch) -> None:
    """Never reset existing users or reuse a possibly populated schema."""
    statements = []

    class Cursor:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, **params):
            statements.append(sql)

        def fetchone(self):
            return ("TAOAS_DEV",)

        def fetchall(self):
            return [("TABLE", 1)]

    class Connection:
        def cursor(self):
            return Cursor()

    def reject_password(*args):
        raise AssertionError("Must inspect existing schemas before asking for passwords")

    monkeypatch.setattr(oracle_setup, "hidden_password", reject_password)
    with pytest.raises(oracle_setup.SetupError, match="Existing schema"):
        oracle_setup.initialize_schemas(Connection())
    assert all(sql.startswith("SELECT") for sql in statements)


@pytest.mark.parametrize("action", ["serve", "migrate", "test", "seed"])
def test_local_admin_cannot_start_application_or_tests(action: str, monkeypatch: pytest.MonkeyPatch) -> None:
    """OS administration must never become the application's database identity."""
    monkeypatch.setattr(oracle_setup.sys, "argv", ["oracle_setup", action, "--local-admin"])
    assert oracle_setup.main() == 1


def test_seed_uses_development_oracle_and_no_reset(monkeypatch: pytest.MonkeyPatch) -> None:
    """Hidden-input seeding must never silently use the default SQLite database."""
    replies = iter(["localhost", "1521", "service_name", "XE", "TAOAS_DEV"])
    monkeypatch.setattr(oracle_setup.sys, "argv", ["oracle_setup", "seed"])
    monkeypatch.setattr("builtins.input", lambda prompt: next(replies))
    monkeypatch.setattr(oracle_setup, "hidden_password", lambda prompt: "synthetic@password")
    calls = []

    def call(arguments, env):
        calls.append((arguments, env))
        return 0

    monkeypatch.setattr(oracle_setup.subprocess, "call", call)
    assert oracle_setup.main() == 0
    arguments, environment = calls[0]
    assert arguments[1:] == ["-m", "scripts.seed_demo"]
    url = make_url(environment["DATABASE_URL"])
    assert url.drivername == "oracle+oracledb" and url.username == "TAOAS_DEV"
    assert url.password == "synthetic@password"
    assert url.query["service_name"] == "XE"
    assert "synthetic@password" not in " ".join(arguments)


def test_seed_rejects_test_schema(monkeypatch: pytest.MonkeyPatch) -> None:
    """Demo data belongs in development, leaving the integration schema empty."""
    replies = iter(["localhost", "1521", "service_name", "XE", "TAOAS_TEST"])
    monkeypatch.setattr(oracle_setup.sys, "argv", ["oracle_setup", "seed"])
    monkeypatch.setattr("builtins.input", lambda prompt: next(replies))

    def refuse_password(prompt):
        raise AssertionError("Reject the wrong schema before asking for its password")

    monkeypatch.setattr(oracle_setup, "hidden_password", refuse_password)
    assert oracle_setup.main() == 1
