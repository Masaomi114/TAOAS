"""Start TAOAS as one desktop program: the backend plus the built frontend.

This is the entry point of the Windows app (TAOAS.exe, see packaging/). It can
also run from source for testing, from the backend/ folder:

    python -m app.launcher --no-browser

What it does, in order:

1. Picks the per-user data folder (%LOCALAPPDATA%\\TAOAS on Windows) that holds
   the database (taoas.db), the settings file (.env) and the logs/ folder.
2. On the first run, creates that .env with the default data
   sources and a newly generated SETTINGS_ENCRYPTION_KEY (one key per computer).
3. Loads the .env into the environment, runs the Alembic migrations, and
   installs the 20 preset Travel Moments stories when not already present.
4. Starts the web server on 127.0.0.1 (this computer only), port 8000 or the
   next free one, and opens the default browser.

Development is not affected: "uvicorn app.main:app" and "npm run dev" never
use this file.

Important: settings are read once when app.core.config is first imported, so
this file only imports the rest of the app inside functions, after
prepare_environment() has run.
"""

import argparse
import os
import shutil
import socket
import sys
import threading
import time
import traceback
import webbrowser
from collections.abc import Mapping, MutableMapping
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet
from dotenv import dotenv_values

from app import __version__
from app.launcher_setup import (
    save_deepseek_config,
    should_show_setup_dialog,
    show_deepseek_setup_dialog,
)

APP_NAME = "TAOAS"
# Long names of pre-release tags, for the full version name.
PRE_RELEASE_NAMES = {"ea": "Early Access"}
HOST = "127.0.0.1"
DEFAULT_PORT = 8000
# How many ports to try after the first one (8000, 8001, ... 8019).
PORT_ATTEMPTS = 20
DATABASE_FILE_NAME = "taoas.db"
ENV_FILE_NAME = ".env"
LOG_FOLDER_NAME = "logs"
LOG_FILE_NAME = "taoas.log"
STARTUP_ERROR_FILE_NAME = "startup-error.log"

ENV_FILE_TEMPLATE = """\
# TAOAS settings for this computer, created on the first start of the app.
# Edit with Notepad, then close and start TAOAS again.
# Never share this file: it contains this computer's encryption key.

# Everyone signs in. The team accounts and the demo account test@taoas.local
# are created on every start; anyone can also register on the sign-in page.

# Which provider each outside service uses. A choice saved on the app's
# Data Sources page wins over these values. Options: weather = mock | open-meteo,
# geocoding = mock | open-meteo, news = mock | gdelt | us-travel-advisories,
# routes = mock | openrouteservice.
WEATHER_PROVIDER=mock
GEOCODING_PROVIDER=mock
NEWS_PROVIDER=mock
ROUTES_PROVIDER=mock
# Optional DeepSeek key for the destination assistant and journal AI captions:
# DEEPSEEK_API_KEY=

# Encrypts API keys saved on the Data Sources page. It was generated for this
# computer only. Never change it once keys are saved (they could not be read).
SETTINGS_ENCRYPTION_KEY={encryption_key}

# The database is {data_folder_hint}taoas.db unless DATABASE_URL is set here.
"""


# ---------- Version ----------


def format_display_version(version: str) -> str:
    """Turn "0.1.0-ea" into "v0.1.0 EA", the way people see the version.

    Same rule as formatDisplayVersion() in frontend/src/lib/version.ts.
    """
    number, _, tag = version.partition("-")
    return f"v{number} {tag.upper()}" if tag else f"v{number}"


def format_full_version(version: str) -> str:
    """Turn "0.1.0-ea" into "v0.1.0 EA (Early Access)"."""
    tag = version.partition("-")[2]
    long_name = PRE_RELEASE_NAMES.get(tag.lower())
    short = format_display_version(version)
    return f"{short} ({long_name})" if long_name else short


DISPLAY_VERSION = format_display_version(__version__)


# ---------- Folders ----------


def get_data_dir(
    platform: str = sys.platform,
    environ: Mapping[str, str] = os.environ,
    home: Path | None = None,
) -> Path:
    """Return the per-user folder for TAOAS data on this operating system.

    - Windows: %LOCALAPPDATA%\\TAOAS (usually C:\\Users\\<name>\\AppData\\Local\\TAOAS)
    - macOS:   ~/Library/Application Support/TAOAS
    - Linux:   $XDG_DATA_HOME/TAOAS, or ~/.local/share/TAOAS
    The parameters exist so tests can pretend to be another system.
    """
    if home is None:
        home = Path.home()
    if platform.startswith("win"):
        local_app_data = environ.get("LOCALAPPDATA")
        base = Path(local_app_data) if local_app_data else home / "AppData" / "Local"
    elif platform == "darwin":
        base = home / "Library" / "Application Support"
    else:
        xdg_data_home = environ.get("XDG_DATA_HOME")
        base = Path(xdg_data_home) if xdg_data_home else home / ".local" / "share"
    return base / APP_NAME


def get_bundle_dir() -> Path:
    """Return the folder with alembic.ini, alembic/ and (in the app) the frontend.

    Inside the packaged app, PyInstaller unpacks these into sys._MEIPASS
    (the TAOAS\\_internal folder). From source it is the backend/ folder.
    """
    bundle = getattr(sys, "_MEIPASS", None)
    if bundle:
        return Path(bundle)
    return Path(__file__).resolve().parents[1]


def get_frontend_dir(bundle_dir: Path) -> Path:
    """Return the built frontend folder: bundled in the app, frontend/dist from source."""
    bundled = bundle_dir / "frontend_dist"
    if bundled.is_dir():
        return bundled
    return bundle_dir.parent / "frontend" / "dist"


def get_icon_path(bundle_dir: Path) -> Path | None:
    """Return the app icon file when available (bundled or in packaging/)."""
    for candidate in (bundle_dir / "taoas.ico", bundle_dir.parent / "packaging" / "taoas.ico"):
        if candidate.is_file():
            return candidate
    return None


# ---------- First-run settings ----------


def ensure_env_file(env_file: Path) -> bool:
    """Create the settings file with a new encryption key if it does not exist.

    An existing file is never changed, so saved API keys stay readable.
    Returns True when the file was created now.
    """
    if env_file.exists():
        return False
    env_file.parent.mkdir(parents=True, exist_ok=True)
    text = ENV_FILE_TEMPLATE.format(
        encryption_key=Fernet.generate_key().decode(),
        data_folder_hint=f"{env_file.parent}{os.sep}",
    )
    env_file.write_text(text, encoding="utf-8")
    return True


def sqlite_url_for(database_file: Path) -> str:
    """Return a SQLAlchemy URL for a SQLite file, e.g. sqlite:///C:/Users/me/taoas.db."""
    return f"sqlite:///{database_file.resolve().as_posix()}"


def prepare_environment(
    data_dir: Path,
    frontend_dir: Path,
    environ: MutableMapping[str, str] = os.environ,
) -> None:
    """Put the app's settings into the environment before the app is imported.

    Order of priority (first wins), the same as in development:
    1. variables already set in the environment,
    2. values in the data folder's .env,
    3. the defaults below (database in the data folder, the bundled frontend).
    """
    for name, value in dotenv_values(data_dir / ENV_FILE_NAME, encoding="utf-8").items():
        if value is not None and name not in environ:
            environ[name] = value
    environ.setdefault("DATABASE_URL", sqlite_url_for(data_dir / DATABASE_FILE_NAME))
    environ.setdefault("FRONTEND_DIST_DIR", str(frontend_dir))


# ---------- Database ----------


def run_migrations(bundle_dir: Path) -> None:
    """Bring the database up to date with "alembic upgrade head".

    Uses the bundled alembic.ini and alembic/ folder and the DATABASE_URL from
    the environment (alembic/env.py reads it through app.core.config).
    """
    from alembic import command
    from alembic.config import Config

    config = Config(str(bundle_dir / "alembic.ini"))
    config.set_main_option("script_location", str(bundle_dir / "alembic"))
    command.upgrade(config, "head")


def ensure_preset_moments() -> int:
    """Install the preset Travel Moments stories when none are present yet.

    Startup continues with a warning if sample installation fails so optional
    preset stories never block launching TAOAS.
    """
    try:
        from scripts import seed_moments

        added, present = seed_moments.run_with_status()
    except Exception as error:
        print(
            f"Warning: could not install preset Travel Moments stories ({error}). "
            "Continuing startup.",
            file=sys.stderr,
        )
        return 0
    if added:
        print(f"Added {added} preset Travel Moments stories ({present} present).")
    return added


def seed_demo_data() -> None:
    """Add the demo trips (see scripts/seed_demo.py) and print what was done."""
    from sqlmodel import Session

    from app.core import db
    from scripts import seed_demo, seed_moments

    db.create_db_and_tables()
    with Session(db.engine) as session:
        summary = seed_demo.seed_demo_trips(session)
    try:
        summary.moments_added, summary.moments_present = seed_moments.run_with_status()
    except Exception as error:
        print(
            f"Warning: could not check preset Travel Moments stories ({error}). "
            "Continuing startup.",
            file=sys.stderr,
        )
    print(seed_demo.format_summary(summary))


# ---------- Network ----------


def is_port_free(port: int, host: str = HOST) -> bool:
    """True if nothing is listening on host:port, so the server can use it."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        try:
            probe.bind((host, port))
        except OSError:
            return False
    return True


def find_free_port(first_port: int = DEFAULT_PORT, attempts: int = PORT_ATTEMPTS, host: str = HOST) -> int:
    """Return first_port, or the next port after it that is free.

    Raises RuntimeError if none of the ports can be used.
    """
    for port in range(first_port, first_port + attempts):
        if is_port_free(port, host):
            return port
    last_port = first_port + attempts - 1
    raise RuntimeError(
        f"Ports {first_port} to {last_port} are all in use. Close other programs "
        "(or another TAOAS window), or start TAOAS with --port <number>."
    )


# ---------- Messages and logging ----------


def format_banner(url: str, data_dir: Path) -> str:
    """The text shown when TAOAS starts. ASCII only, so every console can show it."""
    line = "=" * 64
    return "\n".join(
        [
            line,
            f"  {APP_NAME} {format_full_version(__version__)}",
            "  Travel All-in-One Assistant System",
            "",
            f"  Open in your browser:  {url}",
            f"  Data folder:           {data_dir}",
            "",
            "  Close this window to stop TAOAS.",
            line,
        ]
    )


def build_log_config(log_file: Path) -> dict[str, Any]:
    """Uvicorn's console logging plus a copy of every message in log_file."""
    from uvicorn.config import LOGGING_CONFIG

    config: dict[str, Any] = {
        "version": 1,
        "disable_existing_loggers": False,
        "formatters": {
            **LOGGING_CONFIG["formatters"],
            "file": {"format": "%(asctime)s %(levelname)s [%(name)s] %(message)s"},
        },
        "handlers": {
            **LOGGING_CONFIG["handlers"],
            "file": {
                "class": "logging.FileHandler",
                "formatter": "file",
                "filename": str(log_file),
                "encoding": "utf-8",
            },
        },
        "loggers": {
            "uvicorn": {"handlers": ["default", "file"], "level": "INFO", "propagate": False},
            "uvicorn.error": {"level": "INFO"},
            "uvicorn.access": {"handlers": ["access", "file"], "level": "INFO", "propagate": False},
        },
        # Messages from the app itself (for example data-source warnings).
        "root": {"handlers": ["default", "file"], "level": "INFO"},
    }
    return config


def open_browser_when_ready(server: Any, url: str, timeout_seconds: float = 30.0) -> None:
    """Wait (in a background thread) until the server is ready, then open url."""

    def wait_and_open() -> None:
        deadline = time.monotonic() + timeout_seconds
        while not server.started and time.monotonic() < deadline:
            time.sleep(0.1)
        if server.started:
            webbrowser.open(url)

    threading.Thread(target=wait_and_open, daemon=True).start()


def ask_to_delete(data_dir: Path) -> bool:
    """Ask on the console before deleting the data folder; True means yes."""
    print(f"This deletes ALL {APP_NAME} data on this computer:")
    print(f"  {data_dir}")
    print("(trips, data-source settings, saved API keys, logs and the encryption key)")
    try:
        answer = input("Type YES to delete it, or press Enter to cancel: ")
    except EOFError:
        return False
    return answer.strip() == "YES"


def reset_data(data_dir: Path) -> int:
    """Handle --reset-data: confirm, delete the data folder, and return an exit code."""
    if not data_dir.exists():
        print(f"Nothing to delete: {data_dir} does not exist.")
        return 0
    if not ask_to_delete(data_dir):
        print("Cancelled. Nothing was deleted.")
        return 0
    try:
        shutil.rmtree(data_dir)
    except OSError as error:
        print(f"Could not delete {data_dir}: {error}")
        print(f"Close every {APP_NAME} window and try again.")
        return 1
    print(f"Deleted {data_dir}. Start {APP_NAME} again to begin with fresh data.")
    return 0


def write_startup_error(data_dir: Path, details: str) -> Path | None:
    """Save the error details in logs/startup-error.log; returns the file or None."""
    try:
        log_dir = data_dir / LOG_FOLDER_NAME
        log_dir.mkdir(parents=True, exist_ok=True)
        error_file = log_dir / STARTUP_ERROR_FILE_NAME
        error_file.write_text(details, encoding="utf-8")
        return error_file
    except OSError:
        return None


def wait_for_enter() -> None:
    """Keep the window open so the error can be read (does nothing without a console)."""
    try:
        input("Press Enter to close this window.")
    except EOFError:
        pass


# ---------- Main program ----------


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    """Read the command-line options."""
    parser = argparse.ArgumentParser(
        prog=APP_NAME,
        description=f"{APP_NAME} {DISPLAY_VERSION}: start the app and open it in the browser.",
    )
    parser.add_argument("--no-browser", action="store_true", help="do not open the browser")
    parser.add_argument(
        "--skip-setup",
        action="store_true",
        help="skip the pre-launch DeepSeek API setup dialog",
    )
    parser.add_argument(
        "--setup-only",
        action="store_true",
        help="open the DeepSeek API setup dialog, save settings, then exit",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=DEFAULT_PORT,
        help=f"first port to try (default {DEFAULT_PORT}); the next free one is used if it is busy",
    )
    parser.add_argument("--seed-demo", action="store_true", help="add the demo trips, then start")
    parser.add_argument(
        "--reset-data",
        action="store_true",
        help="delete the data folder (asks first), then exit",
    )
    parser.add_argument("--version", action="version", version=f"{APP_NAME} {DISPLAY_VERSION}")
    return parser.parse_args(argv)


def run_prelaunch_setup(
    args: argparse.Namespace,
    env_file: Path,
    bundle_dir: Path,
    environ: MutableMapping[str, str] = os.environ,
) -> bool:
    """Show the pre-launch DeepSeek setup dialog when appropriate.

    Returns True when startup should continue, or False when cancelled or when
    running in ``--setup-only`` mode.
    """
    if not should_show_setup_dialog(
        no_browser=bool(getattr(args, "no_browser", False)),
        skip_setup=bool(getattr(args, "skip_setup", False)),
        setup_only=bool(getattr(args, "setup_only", False)),
        environ=environ,
    ):
        return True

    setup_only = bool(getattr(args, "setup_only", False))
    result = show_deepseek_setup_dialog(
        env_file,
        display_version=DISPLAY_VERSION,
        setup_only=setup_only,
        icon_path=get_icon_path(bundle_dir),
    )

    if result.action == "cancel":
        print("Startup cancelled.")
        return False

    if result.action == "save" and result.config is not None:
        save_deepseek_config(env_file, result.config)
        if result.config.api_key:
            environ["DEEPSEEK_API_KEY"] = result.config.api_key
            print(f"DeepSeek settings saved ({result.config.model}, reasoning: {result.config.reasoning_effort}).")
        else:
            environ["DEEPSEEK_API_KEY"] = ""
            print("DeepSeek API key cleared; starting without AI.")
        environ["DEEPSEEK_MODEL"] = result.config.model
        environ["DEEPSEEK_REASONING_EFFORT"] = result.config.reasoning_effort
        return not setup_only

    # action == "skip": do not modify saved .env, just run this session without AI.
    environ["DEEPSEEK_API_KEY"] = ""
    print("Starting TAOAS without DeepSeek AI for this session.")
    return not setup_only


def start(args: argparse.Namespace, data_dir: Path) -> None:
    """Prepare the data folder and database, then run the server until it stops."""
    bundle_dir = get_bundle_dir()
    env_file = data_dir / ENV_FILE_NAME
    if ensure_env_file(env_file):
        print(f"First start: created settings in {env_file}")

    if not run_prelaunch_setup(args, env_file, bundle_dir):
        return

    frontend_dir = get_frontend_dir(bundle_dir)
    if not (frontend_dir / "index.html").is_file():
        raise RuntimeError(
            f"The web app files are missing ({frontend_dir}). From source, build "
            "them first with: cd frontend, then npm run build."
        )

    prepare_environment(data_dir, frontend_dir)
    log_dir = data_dir / LOG_FOLDER_NAME
    log_dir.mkdir(parents=True, exist_ok=True)

    print("Preparing the database...")
    run_migrations(bundle_dir)
    ensure_preset_moments()
    if args.seed_demo:
        seed_demo_data()

    port = find_free_port(args.port)
    url = f"http://{HOST}:{port}"

    import uvicorn

    from app.main import app as web_app

    config = uvicorn.Config(
        web_app, host=HOST, port=port, log_config=build_log_config(log_dir / LOG_FILE_NAME)
    )
    server = uvicorn.Server(config)
    print(format_banner(url, data_dir), flush=True)
    if not args.no_browser:
        open_browser_when_ready(server, url)
    server.run()
    # uvicorn returns normally when it could not start (for example port taken).
    if not server.started:
        raise RuntimeError(f"The web server could not start on {url}. See the messages above.")


def main(argv: list[str] | None = None) -> int:
    """Run TAOAS. Returns the exit code."""
    args = parse_args(argv)
    data_dir = get_data_dir()
    if args.reset_data:
        return reset_data(data_dir)

    try:
        start(args, data_dir)
    except KeyboardInterrupt:
        return 0
    except (Exception, SystemExit) as error:
        if isinstance(error, SystemExit) and error.code in (0, None):
            return 0
        details = traceback.format_exc()
        error_file = write_startup_error(data_dir, details)
        print()
        print(details)
        print(f"{APP_NAME} could not start.")
        print(f"Error: {error}")
        if error_file is not None:
            print(f"These details were saved in: {error_file}")
        wait_for_enter()
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
