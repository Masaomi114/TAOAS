"""Verify one-console startup, credential isolation and child ownership."""

import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy.engine import make_url

from scripts import dev
from scripts.oracle_setup import SetupError


def sample_config() -> dict:
    """Return safe non-secret settings for isolated tests."""
    return dict(host="localhost", port=1521, kind="service_name", name="XE", client_lib_dir="C:/client")


def test_connection_settings_are_saved_without_password(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """First use confirms settings; later use needs no connection questions."""
    path = tmp_path / "oracle-dev.local"
    monkeypatch.setattr(dev, "installed_client_directory", lambda: "C:/client")
    replies = iter(["localhost", "1521", "service_name", "XE", "C:/client"])
    monkeypatch.setattr("builtins.input", lambda prompt: next(replies))
    assert dev.connection_config(path) == sample_config()
    assert set(json.loads(path.read_text(encoding="utf-8"))) == dev.CONFIG_KEYS

    def no_more_questions(prompt):
        raise AssertionError("Saved connection settings must not prompt again")

    monkeypatch.setattr("builtins.input", no_more_questions)
    assert dev.connection_config(path) == sample_config()


def test_reject_secret_fields_in_saved_config(tmp_path: Path) -> None:
    """The startup file must never become a password store."""
    path = tmp_path / "oracle-dev.local"
    path.write_text(json.dumps({**sample_config(), "password": "synthetic"}), encoding="utf-8")
    with pytest.raises(SetupError, match="non-secret"):
        dev.connection_config(path)


def test_frontend_does_not_inherit_backend_secrets() -> None:
    """Database URLs and API/encryption keys stay out of Node's environment."""
    source = dict(PATH="node-path", DATABASE_URL="synthetic-url", TEST_ORACLE_URL="synthetic-url",
                  SETTINGS_ENCRYPTION_KEY="synthetic-key", NEWS_API_KEY="synthetic-key",
                  ORACLE_CLIENT_LIB_DIR="C:/client")
    assert dev.frontend_environment(source) == {"PATH": "node-path"}
    assert "DATABASE_URL" in source


def test_dev_asks_for_one_password_and_targets_dev(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """All child backend operations share one in-memory development credential."""
    vite = tmp_path / "node_modules" / "vite" / "bin" / "vite.js"
    vite.parent.mkdir(parents=True)
    vite.write_text("", encoding="utf-8")
    monkeypatch.setattr(dev, "FRONTEND", tmp_path)
    monkeypatch.setattr(dev.shutil, "which", lambda name: "node.exe")
    monkeypatch.setattr(dev, "port_is_busy", lambda port: False)
    monkeypatch.setattr(dev, "connection_config", lambda configure: sample_config())
    monkeypatch.setattr(dev.sys, "argv", ["dev"])
    passwords = []
    calls = []

    def password(prompt):
        passwords.append(prompt)
        return "synthetic@password"

    def services(environment, node, entry):
        calls.append(environment)
        return 0

    monkeypatch.setattr(dev, "hidden_password", password)
    monkeypatch.setattr(dev, "run_services", services)
    assert dev.main() == 0
    assert len(passwords) == 1
    url = make_url(calls[0]["DATABASE_URL"])
    assert url.username == "TAOAS_DEV" and url.password == "synthetic@password"
    assert url.drivername == "oracle+oracledb"


def test_busy_port_does_not_start_or_stop_other_processes(monkeypatch: pytest.MonkeyPatch) -> None:
    """Already running developer services are left alone."""
    monkeypatch.setattr(dev.sys, "argv", ["dev"])
    monkeypatch.setattr(dev.shutil, "which", lambda name: "node.exe")
    monkeypatch.setattr(Path, "is_file", lambda path: True)
    monkeypatch.setattr(dev, "port_is_busy", lambda port: True)
    monkeypatch.setattr(dev, "hidden_password", lambda prompt: pytest.fail("Must stop before password prompt"))
    monkeypatch.setattr(dev.subprocess, "Popen", lambda *args, **kwargs: pytest.fail("Must not start a child"))
    assert dev.main() == 1


def test_migration_failure_does_not_start_servers(monkeypatch: pytest.MonkeyPatch) -> None:
    """Do not display a working frontend when database preparation failed."""
    monkeypatch.setattr(dev.subprocess, "run", lambda *args, **kwargs: SimpleNamespace(returncode=1))
    monkeypatch.setattr(dev.subprocess, "Popen", lambda *args, **kwargs: pytest.fail("Migration failed"))
    assert dev.run_services({}, "node", Path("vite.js")) == 1


def test_preset_moments_seeding_failure_warns_and_continues_startup(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """Warn and keep starting uvicorn and Vite if preset moments seeding fails."""
    steps = []
    children = []

    def run_step(arguments, **kwargs):
        steps.append(arguments[1:])
        return SimpleNamespace(returncode=0 if "alembic" in arguments else 2)

    def start(arguments, **kwargs):
        process = SimpleNamespace(poll=lambda: None)
        children.append(process)
        return process

    monkeypatch.setattr(dev.subprocess, "run", run_step)
    monkeypatch.setattr(dev.subprocess, "Popen", start)
    monkeypatch.setattr(dev, "wait_for_server", lambda *args: None)
    monkeypatch.setattr(dev.webbrowser, "open", lambda url: True)
    monkeypatch.setattr(dev.time, "sleep", lambda seconds: (_ for _ in ()).throw(KeyboardInterrupt()))
    monkeypatch.setattr(dev, "stop_process", lambda child: None)

    with pytest.raises(KeyboardInterrupt):
        dev.run_services({"PATH": "node-path"}, "node", Path("vite.js"))
    assert steps == [["-m", "alembic", "upgrade", "head"], ["-m", "scripts.seed_moments"]]
    assert len(children) == 2
    assert "Warning: preset Travel Moments seeding failed; continuing server startup." in capsys.readouterr().err


def test_ctrl_c_stops_both_owned_children(monkeypatch: pytest.MonkeyPatch) -> None:
    """Backend reload and Vite children are tracked and stopped on interruption."""
    calls = []
    children = []
    stopped = []
    monkeypatch.setattr(dev.subprocess, "run", lambda *args, **kwargs: SimpleNamespace(returncode=0))

    def start(arguments, **kwargs):
        process = SimpleNamespace(poll=lambda: None)
        children.append(process)
        calls.append((arguments, kwargs))
        return process

    def interrupt(seconds):
        raise KeyboardInterrupt

    monkeypatch.setattr(dev.subprocess, "Popen", start)
    monkeypatch.setattr(dev, "wait_for_server", lambda *args: None)
    monkeypatch.setattr(dev.webbrowser, "open", lambda url: True)
    monkeypatch.setattr(dev.time, "sleep", interrupt)
    monkeypatch.setattr(dev, "stop_process", lambda child: stopped.append(child))
    environment = {"DATABASE_URL": "synthetic-url", "PATH": "node-path"}
    with pytest.raises(KeyboardInterrupt):
        dev.run_services(environment, "node", Path("vite.js"))
    assert len(children) == 2 and stopped == list(reversed(children))
    assert calls[0][1]["env"]["DATABASE_URL"] == "synthetic-url"
    assert "DATABASE_URL" not in calls[1][1]["env"]
    assert all("synthetic-url" not in " ".join(args) for args, options in calls)
