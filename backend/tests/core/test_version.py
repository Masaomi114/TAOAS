"""The release version is written once per side and both sides must agree."""

import json
import re
from pathlib import Path

from fastapi.testclient import TestClient

from app import __version__
from app.main import app

REPOSITORY_DIR = Path(__file__).resolve().parents[3]
PACKAGE_JSON = REPOSITORY_DIR / "frontend" / "package.json"

# Semantic versioning, optionally with a pre-release tag: 1.2.3 or 0.1.0-ea.
SEMVER_PATTERN = re.compile(r"^\d+\.\d+\.\d+(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$")


def test_backend_version_is_valid_semver() -> None:
    """__version__ in app/__init__.py looks like 0.1.0-ea."""
    assert SEMVER_PATTERN.match(__version__), f"{__version__!r} is not a semantic version"


def test_backend_and_frontend_versions_match() -> None:
    """app/__init__.py and frontend/package.json must name the same release."""
    package = json.loads(PACKAGE_JSON.read_text(encoding="utf-8"))
    assert package["version"] == __version__, (
        f"frontend/package.json has version {package['version']!r} but the backend "
        f"(app/__init__.py) has {__version__!r}. Change both to the same value."
    )


def test_api_documentation_shows_the_version() -> None:
    """The OpenAPI document (/docs) uses the same version."""
    with TestClient(app) as client:
        assert client.get("/openapi.json").json()["info"]["version"] == __version__
