"""Start Oracle-backed FastAPI and Vite together, with one hidden password prompt."""

import argparse
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener
import webbrowser

from app.core.config import Settings, settings
from scripts.oracle_setup import SetupError, application_url, hidden_password

BACKEND = Path(__file__).resolve().parents[1]
FRONTEND = BACKEND.parent / "frontend"
CONFIG_FILE = BACKEND / "oracle-dev.local"  # Ignored by Git; never stores passwords.
CONFIG_KEYS = {"host", "port", "kind", "name", "client_lib_dir"}


def installed_client_directory() -> str:
    """Suggest an existing full Client on Windows without hard-coding its path."""
    if settings.oracle_client_lib_dir:
        return settings.oracle_client_lib_dir
    if os.name == "nt":
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\ORACLE\KEY_XE") as key:
                home = winreg.QueryValueEx(key, "ORACLE_HOME")[0]
            directory = Path(home) / "bin"
            if (directory / "oci.dll").is_file():
                return str(directory)
        except OSError:
            pass
    return ""


def connection_config(path: Path = CONFIG_FILE, configure: bool = False) -> dict:
    """Remember only non-secret connection settings; ask once on first use."""
    saved = {}
    if path.exists():
        saved = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(saved, dict) or set(saved) != CONFIG_KEYS:
            raise SetupError("Invalid oracle-dev.local; use only the documented non-secret fields")
    if not saved or configure:
        def ask(label: str, default: str) -> str:
            return input(f"{label} [{default}]: ").strip() or default

        saved = {
            "host": ask("Listener host", str(saved.get("host", socket.gethostname()))),
            "port": int(ask("Listener port", str(saved.get("port", 1521)))),
            "kind": ask("sid or service_name", str(saved.get("kind", "service_name"))),
            "name": ask("SID/service name", str(saved.get("name", "XE"))),
            "client_lib_dir": ask("Oracle Client directory", str(saved.get("client_lib_dir", installed_client_directory()))),
        }
        validate_config(saved)
        path.write_text(json.dumps(saved, ensure_ascii=False, indent=2), encoding="utf-8")
        print("Saved connection settings locally. Passwords are never saved.")
    validate_config(saved)
    return saved


def validate_config(config: dict) -> None:
    """Reject malformed local settings before asking for any password."""
    for key in ("host", "kind", "name", "client_lib_dir"):
        if not isinstance(config.get(key), str) or not config[key]:
            raise SetupError("Incomplete connection settings; run with --configure")
    if config["kind"] not in {"sid", "service_name"}:
        raise SetupError("Connection kind must be sid or service_name")
    if type(config.get("port")) is not int or not 1 <= config["port"] <= 65535:
        raise SetupError("Listener port must be between 1 and 65535")


def frontend_environment(environment: dict[str, str]) -> dict[str, str]:
    """Keep backend settings and database credentials out of the Vite process."""
    backend_names = {name.upper() for name in Settings.model_fields}
    backend_names.update({"TEST_ORACLE_URL", "TEST_POSTGRES_URL", "ORACLE_SID", "ORACLE_HOME"})
    return {name: value for name, value in environment.items() if name.upper() not in backend_names}


def port_is_busy(port: int) -> bool:
    """Refuse to take over an already running development server."""
    try:
        with socket.create_connection(("localhost", port), timeout=0.3):
            return True
    except OSError:
        return False


def wait_for_server(process: subprocess.Popen, url: str) -> None:
    """Wait briefly for startup, avoiding proxy settings on localhost requests."""
    opener = build_opener(ProxyHandler({}))
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise SetupError("A development server exited; see its output above")
        try:
            with opener.open(url, timeout=0.5) as response:
                if response.status == 200:
                    return
        except (URLError, OSError):
            pass
        time.sleep(0.2)
    raise SetupError("Server startup timed out; see its output above")


def stop_process(process: subprocess.Popen) -> None:
    """Stop only a child started here, including its reload/helper processes."""
    if process.poll() is not None:
        return
    try:
        if os.name == "nt":
            process.send_signal(signal.CTRL_BREAK_EVENT)
        else:
            os.killpg(process.pid, signal.SIGTERM)
        process.wait(timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        if process.poll() is None:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
            else:
                os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=5)


def run_services(environment: dict[str, str], node: str, vite: Path) -> int:
    """Migrate and ensure preset moments once, then run both services until Ctrl+C."""
    print("Checking Oracle migrations...", flush=True)
    migration = subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"],
                               cwd=BACKEND, env=environment)
    if migration.returncode != 0:
        return migration.returncode
    seeding = subprocess.run([sys.executable, "-m", "scripts.seed_moments"],
                             cwd=BACKEND, env=environment)
    if seeding.returncode != 0:
        print(
            "Warning: preset Travel Moments seeding failed; continuing server startup.",
            file=sys.stderr,
        )
    children = []
    process_options = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == "nt" else {"start_new_session": True}
    try:
        backend = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--reload",
                                    "--host", "127.0.0.1", "--port", "8000"],
                                   cwd=BACKEND, env=environment, **process_options)
        children.append(backend)
        wait_for_server(backend, "http://127.0.0.1:8000/health")
        frontend = subprocess.Popen([node, str(vite), "--host", "localhost", "--port", "5173", "--strictPort"],
                                    cwd=FRONTEND, env=frontend_environment(environment), **process_options)
        children.append(frontend)
        wait_for_server(frontend, "http://localhost:5173")
        print("TAOAS: http://localhost:5173   |   Ctrl+C stops both servers.", flush=True)
        webbrowser.open("http://localhost:5173")
        while all(child.poll() is None for child in children):
            time.sleep(0.3)
        raise SetupError("A development server stopped; closing the other server")
    finally:
        for child in reversed(children):
            stop_process(child)


def main() -> int:
    """Use TAOAS_DEV only, prompt once, and never seed/reset data at startup."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--configure", action="store_true", help="Edit saved non-secret connection settings")
    args = parser.parse_args()
    try:
        node = shutil.which("node")
        vite = FRONTEND / "node_modules" / "vite" / "bin" / "vite.js"
        if node is None or not vite.is_file():
            raise SetupError("Install Node.js and run npm ci in frontend once before starting")
        if port_is_busy(8000) or port_is_busy(5173):
            raise SetupError("Close the old backend/frontend with Ctrl+C first (ports 8000/5173 are in use)")
        config = connection_config(configure=args.configure)
        print(f"Oracle: {config['host']}:{config['port']} / {config['name']} / TAOAS_DEV", flush=True)
        password = hidden_password("TAOAS_DEV password: ")
        environment = os.environ.copy()
        environment["DATABASE_URL"] = application_url(
            "TAOAS_DEV", password, config["host"], config["port"],
            config["name"] if config["kind"] == "sid" else "",
            config["name"] if config["kind"] == "service_name" else "",
        )
        environment["ORACLE_THICK_MODE"] = "true"
        environment["ORACLE_CLIENT_LIB_DIR"] = config["client_lib_dir"]
        # Vite serves the frontend separately during development.
        environment.pop("FRONTEND_DIST_DIR", None)
        return run_services(environment, node, vite)
    except KeyboardInterrupt:
        print("\nDevelopment servers stopped.")
        return 0
    except SetupError as error:
        print(str(error), file=sys.stderr)
        return 1
    except (ValueError, OSError, EOFError):
        # Avoid printing an unexpected exception that could include credentials.
        print("Could not start development. Check the messages above and connection settings.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
