"""The desktop launcher (app/launcher.py) used by the Windows app TAOAS.exe."""

import socket
from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from cryptography.fernet import Fernet
from dotenv import dotenv_values
from sqlalchemy import inspect
from sqlalchemy.engine import Engine

from app import launcher

BACKEND_DIR = Path(__file__).resolve().parents[2]


# ----- Version text -----


@pytest.mark.parametrize(
    ("version", "short", "full"),
    [
        ("0.1.0-ea", "v0.1.0 EA", "v0.1.0 EA (Early Access)"),
        ("1.0.0", "v1.0.0", "v1.0.0"),
        ("0.2.0-beta", "v0.2.0 BETA", "v0.2.0 BETA"),
    ],
)
def test_display_versions(version: str, short: str, full: str) -> None:
    """Machine version "0.1.0-ea" is shown to people as "v0.1.0 EA"."""
    assert launcher.format_display_version(version) == short
    assert launcher.format_full_version(version) == full


def test_banner_shows_name_version_url_folder_and_how_to_stop(tmp_path: Path) -> None:
    """The start-up text has everything a demo presenter needs."""
    banner = launcher.format_banner("http://127.0.0.1:8001", tmp_path)
    assert f"TAOAS {launcher.format_full_version(launcher.__version__)}" in banner
    assert "http://127.0.0.1:8001" in banner
    assert str(tmp_path) in banner
    assert "Close this window to stop TAOAS" in banner
    banner.encode("ascii")  # Every Windows console code page can show it.


# ----- Data folder -----


def test_data_dir_on_windows_uses_localappdata(tmp_path: Path) -> None:
    """Windows: %LOCALAPPDATA%\\TAOAS."""
    data_dir = launcher.get_data_dir("win32", {"LOCALAPPDATA": str(tmp_path)}, home=Path("/home/x"))
    assert data_dir == tmp_path / "TAOAS"


def test_data_dir_on_windows_without_localappdata(tmp_path: Path) -> None:
    """If LOCALAPPDATA is missing, use the usual place in the user's home folder."""
    data_dir = launcher.get_data_dir("win32", {}, home=tmp_path)
    assert data_dir == tmp_path / "AppData" / "Local" / "TAOAS"


def test_data_dir_on_macos(tmp_path: Path) -> None:
    """macOS: ~/Library/Application Support/TAOAS."""
    data_dir = launcher.get_data_dir("darwin", {}, home=tmp_path)
    assert data_dir == tmp_path / "Library" / "Application Support" / "TAOAS"


def test_data_dir_on_linux(tmp_path: Path) -> None:
    """Linux: $XDG_DATA_HOME/TAOAS, or ~/.local/share/TAOAS."""
    assert launcher.get_data_dir("linux", {"XDG_DATA_HOME": str(tmp_path)}, home=Path("/x")) == (
        tmp_path / "TAOAS"
    )
    assert launcher.get_data_dir("linux", {}, home=tmp_path) == tmp_path / ".local" / "share" / "TAOAS"


def test_bundled_frontend_is_preferred(tmp_path: Path) -> None:
    """Inside the app the frontend is bundle/frontend_dist; from source frontend/dist."""
    bundle = tmp_path / "backend"
    assert launcher.get_frontend_dir(bundle) == tmp_path / "frontend" / "dist"
    (bundle / "frontend_dist").mkdir(parents=True)
    assert launcher.get_frontend_dir(bundle) == bundle / "frontend_dist"


def test_bundle_dir_from_source_is_the_backend_folder() -> None:
    """Run from source, alembic.ini is found next to the app package."""
    assert launcher.get_bundle_dir() == BACKEND_DIR
    assert (launcher.get_bundle_dir() / "alembic.ini").is_file()


# ----- First-run settings file -----


def test_first_run_creates_env_with_mock_providers_and_a_new_key(tmp_path: Path) -> None:
    """The first start writes .env with mock providers and a valid key, and no FAKE_AUTH."""
    env_file = tmp_path / "TAOAS" / ".env"
    assert launcher.ensure_env_file(env_file) is True

    values = dotenv_values(env_file)
    assert "FAKE_AUTH" not in values
    for name in ("WEATHER_PROVIDER", "GEOCODING_PROVIDER", "NEWS_PROVIDER", "ROUTES_PROVIDER"):
        assert values[name] == "mock"
    key = values["SETTINGS_ENCRYPTION_KEY"]
    assert key
    Fernet(key.encode())  # Raises if the key is not a valid Fernet key.


def test_every_computer_gets_its_own_key(tmp_path: Path) -> None:
    """Two first runs never share an encryption key."""
    launcher.ensure_env_file(tmp_path / "a" / ".env")
    launcher.ensure_env_file(tmp_path / "b" / ".env")
    key_a = dotenv_values(tmp_path / "a" / ".env")["SETTINGS_ENCRYPTION_KEY"]
    key_b = dotenv_values(tmp_path / "b" / ".env")["SETTINGS_ENCRYPTION_KEY"]
    assert key_a != key_b


def test_existing_env_is_never_overwritten(tmp_path: Path) -> None:
    """Saved API keys stay readable because the existing key is kept."""
    env_file = tmp_path / ".env"
    env_file.write_text("SETTINGS_ENCRYPTION_KEY=my-old-key\nWEATHER_PROVIDER=open-meteo\n", encoding="utf-8")
    before = env_file.read_bytes()

    assert launcher.ensure_env_file(env_file) is False
    assert env_file.read_bytes() == before


def test_prepare_environment_loads_env_and_points_the_database_to_the_data_folder(tmp_path: Path) -> None:
    """Values come from the data folder's .env; the database lives next to it."""
    launcher.ensure_env_file(tmp_path / ".env")
    environ: dict[str, str] = {}
    launcher.prepare_environment(tmp_path, tmp_path / "dist", environ)

    assert "FAKE_AUTH" not in environ
    assert environ["SETTINGS_ENCRYPTION_KEY"]
    assert environ["DATABASE_URL"] == f"sqlite:///{(tmp_path / 'taoas.db').resolve().as_posix()}"
    assert environ["FRONTEND_DIST_DIR"] == str(tmp_path / "dist")


def test_environment_variables_win_over_the_env_file(tmp_path: Path) -> None:
    """Like in development, a variable set outside the file is not replaced."""
    launcher.ensure_env_file(tmp_path / ".env")
    environ = {"WEATHER_PROVIDER": "open-meteo", "DATABASE_URL": "sqlite:///other.db"}
    launcher.prepare_environment(tmp_path, tmp_path / "dist", environ)

    assert environ["WEATHER_PROVIDER"] == "open-meteo"
    assert environ["DATABASE_URL"] == "sqlite:///other.db"


# ----- Free port -----


@pytest.fixture
def busy_port() -> Generator[int, None, None]:
    """A port on 127.0.0.1 that another program is listening on."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind((launcher.HOST, 0))
        listener.listen()
        yield listener.getsockname()[1]


def test_free_port_is_used_as_is() -> None:
    """When the first port is free, it is the one returned."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind((launcher.HOST, 0))
        port = probe.getsockname()[1]
    # The probe is closed now, so the port is free again.
    assert launcher.find_free_port(port) == port


def test_busy_port_is_skipped(busy_port: int) -> None:
    """When the first port is taken, the next free port is used."""
    assert launcher.is_port_free(busy_port) is False
    port = launcher.find_free_port(busy_port)
    assert busy_port < port < busy_port + launcher.PORT_ATTEMPTS


def test_no_free_port_gives_a_clear_error(busy_port: int) -> None:
    """If every port tried is taken, the error explains what to do."""
    with pytest.raises(RuntimeError, match="--port"):
        launcher.find_free_port(busy_port, attempts=1)


# ----- Migrations -----


def test_run_migrations_upgrades_to_head_with_the_bundled_files(monkeypatch: pytest.MonkeyPatch) -> None:
    """The launcher calls "alembic upgrade head" with the bundled alembic folder."""
    calls: list[tuple[Any, str]] = []
    monkeypatch.setattr(command, "upgrade", lambda config, revision: calls.append((config, revision)))

    launcher.run_migrations(BACKEND_DIR)

    assert len(calls) == 1
    config, revision = calls[0]
    assert revision == "head"
    assert Path(config.config_file_name) == BACKEND_DIR / "alembic.ini"
    assert Path(config.get_main_option("script_location")) == BACKEND_DIR / "alembic"


def test_run_migrations_creates_every_table(test_engine: Engine) -> None:
    """A real run on the temporary test database creates the app's tables."""
    launcher.run_migrations(BACKEND_DIR)
    tables = set(inspect(test_engine).get_table_names())
    assert {"user_account", "trip_plan", "alembic_version"} <= tables


# ----- Start-up and reset -----


def test_startup_failure_shows_the_error_and_waits_for_enter(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """When something is wrong, the window stays open with the error and a log file."""
    data_dir = tmp_path / "data"
    monkeypatch.setattr(launcher, "get_data_dir", lambda: data_dir)
    # An empty bundle: the web app files are missing.
    monkeypatch.setattr(launcher, "get_bundle_dir", lambda: tmp_path / "empty")
    prompts: list[str] = []
    monkeypatch.setattr("builtins.input", lambda prompt="": prompts.append(prompt) or "")

    assert launcher.main(["--no-browser"]) == 1

    output = capsys.readouterr().out
    assert "TAOAS could not start" in output
    assert "web app files are missing" in output
    assert prompts == ["Press Enter to close this window."]
    assert (data_dir / "logs" / launcher.STARTUP_ERROR_FILE_NAME).is_file()


def test_reset_data_deletes_the_folder_after_confirmation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """--reset-data deletes everything only after the user types YES."""
    data_dir = tmp_path / "TAOAS"
    launcher.ensure_env_file(data_dir / ".env")
    monkeypatch.setattr(launcher, "get_data_dir", lambda: data_dir)
    monkeypatch.setattr("builtins.input", lambda prompt="": "YES")

    assert launcher.main(["--reset-data"]) == 0
    assert not data_dir.exists()


def test_reset_data_keeps_the_folder_without_confirmation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Pressing Enter (or anything but YES) cancels the reset."""
    data_dir = tmp_path / "TAOAS"
    launcher.ensure_env_file(data_dir / ".env")
    monkeypatch.setattr(launcher, "get_data_dir", lambda: data_dir)
    monkeypatch.setattr("builtins.input", lambda prompt="": "")

    assert launcher.main(["--reset-data"]) == 0
    assert (data_dir / ".env").is_file()


def test_ensure_preset_moments_is_idempotent(
    test_engine: Engine, capsys: pytest.CaptureFixture[str]
) -> None:
    """Launcher startup installs the 20 preset Moments stories once and skips repeat runs."""
    assert launcher.ensure_preset_moments() == 20
    assert "Added 20 preset Travel Moments stories (20 present)." in capsys.readouterr().out
    assert launcher.ensure_preset_moments() == 0
    assert capsys.readouterr().out == ""


def test_ensure_preset_moments_failure_warns_and_continues_startup(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """A preset Moments seeding error warns on stderr and never prevents TAOAS from starting."""
    from scripts import seed_moments

    def broken_seeding() -> tuple[int, int]:
        raise RuntimeError("corrupt sample archive")

    monkeypatch.setattr(seed_moments, "run_with_status", broken_seeding)
    assert launcher.ensure_preset_moments() == 0
    captured = capsys.readouterr()
    assert "Warning: could not install preset Travel Moments stories (corrupt sample archive)." in captured.err

    data_dir = tmp_path / "data"
    bundle_dir = tmp_path / "bundle"
    (bundle_dir / "frontend_dist").mkdir(parents=True)
    (bundle_dir / "frontend_dist" / "index.html").write_text("<html></html>", encoding="utf-8")

    reached_server = False

    def stop_at_port(*args: Any) -> int:
        nonlocal reached_server
        reached_server = True
        raise KeyboardInterrupt()

    monkeypatch.setattr(launcher, "get_bundle_dir", lambda: bundle_dir)
    monkeypatch.setattr(launcher, "prepare_environment", lambda *args, **kwargs: None)
    monkeypatch.setattr(launcher, "run_migrations", lambda *args: None)
    monkeypatch.setattr(launcher, "find_free_port", stop_at_port)

    with pytest.raises(KeyboardInterrupt):
        launcher.start(launcher.parse_args(["--no-browser"]), data_dir)
    assert reached_server is True


def test_seed_demo_data_continues_when_preset_moments_fail(
    test_engine: Engine, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """--seed-demo still creates the demo trips even if preset Moments seeding fails."""
    from scripts import seed_moments

    def broken_seeding() -> tuple[int, int]:
        raise RuntimeError("missing photo asset")

    monkeypatch.setattr(seed_moments, "run_with_status", broken_seeding)
    launcher.seed_demo_data()
    captured = capsys.readouterr()
    assert "Created 3 trip(s)" in captured.out
    assert "Warning: could not check preset Travel Moments stories (missing photo asset)." in captured.err


def test_start_installs_preset_moments_after_migrations(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Starting the launcher runs migrations and installs preset Moments even without --seed-demo."""
    data_dir = tmp_path / "data"
    bundle_dir = tmp_path / "bundle"
    (bundle_dir / "frontend_dist").mkdir(parents=True)
    (bundle_dir / "frontend_dist" / "index.html").write_text("<html></html>", encoding="utf-8")

    steps: list[str] = []
    monkeypatch.setattr(launcher, "get_bundle_dir", lambda: bundle_dir)
    monkeypatch.setattr(launcher, "prepare_environment", lambda *args, **kwargs: steps.append("env"))
    monkeypatch.setattr(launcher, "run_migrations", lambda *args: steps.append("migrate"))
    monkeypatch.setattr(launcher, "ensure_preset_moments", lambda: steps.append("moments") or 20)
    monkeypatch.setattr(launcher, "find_free_port", lambda *args: (_ for _ in ()).throw(KeyboardInterrupt()))

    args = launcher.parse_args(["--no-browser"])
    with pytest.raises(KeyboardInterrupt):
        launcher.start(args, data_dir)
    assert steps == ["env", "migrate", "moments"]
