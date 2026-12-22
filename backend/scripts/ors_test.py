"""Run the live openrouteservice test with one hidden key prompt (test-ors.cmd).

The key is passed only to the test process through TEST_ORS_API_KEY. It is
never saved, printed or written to a file.
"""

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from scripts.dev import BACKEND
from scripts.oracle_setup import SetupError, hidden_password

LIVE_TEST = "tests/integrations/test_openrouteservice_live.py"


def pytest_arguments(basetemp: Path) -> list[str]:
    """The live test only, in a private temporary folder, with its printed routes shown."""
    return [
        "-m", "pytest", LIVE_TEST, "-q", "-s", "--tb=short",
        "-p", "no:cacheprovider", "--basetemp", str(basetemp),
    ]


def main() -> int:
    """Ask for the key once, then run the live test."""
    try:
        api_key = hidden_password("openrouteservice API key: ").strip()
    except SetupError as error:
        print(str(error), file=sys.stderr)
        return 1
    except (KeyboardInterrupt, EOFError):
        print("\nStopped.")
        return 1
    environment = os.environ.copy()
    environment["TEST_ORS_API_KEY"] = api_key
    environment.pop("PYTEST_ADDOPTS", None)
    workspace = Path(tempfile.mkdtemp(prefix="taoas-ors-pytest-"))
    try:
        result = subprocess.run(
            [sys.executable, *pytest_arguments(workspace / "basetemp")], cwd=BACKEND, env=environment
        )
    finally:
        shutil.rmtree(workspace, ignore_errors=True)
    print("openrouteservice live test PASSED" if result.returncode == 0 else "openrouteservice live test FAILED")
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
