"""Production mode: the backend serves the built frontend with a single-page-app fallback."""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.frontend import LONG_CACHE, NO_CACHE, FrontendNotBuiltError, mount_frontend

BACKEND_DIR = Path(__file__).resolve().parents[2]
INDEX_HTML = '<!doctype html><html><body><div id="root"></div></body></html>'


@pytest.fixture
def dist_dir(tmp_path: Path) -> Path:
    """A tiny fake "npm run build" output: index.html, a hashed asset and a favicon."""
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(INDEX_HTML, encoding="utf-8")
    (dist / "assets" / "index-AbC123.js").write_text("console.log('app')", encoding="utf-8")
    (dist / "favicon.svg").write_text("<svg></svg>", encoding="utf-8")
    # A file next to dist that must never be served.
    (tmp_path / "secret.txt").write_text("secret", encoding="utf-8")
    return dist


@pytest.fixture
def frontend_client(dist_dir: Path) -> TestClient:
    """A small app with an API route and /health, plus the frontend mounted last."""
    app = FastAPI()

    @app.get("/api/example")
    def example() -> dict[str, str]:
        return {"source": "api"}

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    mount_frontend(app, dist_dir)
    return TestClient(app)


def test_root_returns_index_html_without_caching(frontend_client: TestClient) -> None:
    """"/" is the web app, and the browser must check index.html every time."""
    response = frontend_client.get("/")
    assert response.status_code == 200
    assert response.text == INDEX_HTML
    assert response.headers["content-type"].startswith("text/html")
    assert response.headers["cache-control"] == NO_CACHE


@pytest.mark.parametrize("path", ["/trips", "/trips/3/budget", "/settings/data-sources"])
def test_deep_links_fall_back_to_index_html(frontend_client: TestClient, path: str) -> None:
    """Opening or refreshing a page URL loads the app, which then shows that page."""
    response = frontend_client.get(path)
    assert response.status_code == 200
    assert response.text == INDEX_HTML
    assert response.headers["cache-control"] == NO_CACHE


def test_hashed_assets_are_cached_for_a_long_time(frontend_client: TestClient) -> None:
    """Files in assets/ never change under the same name, so they may be cached."""
    response = frontend_client.get("/assets/index-AbC123.js")
    assert response.status_code == 200
    assert response.text == "console.log('app')"
    assert response.headers["cache-control"] == LONG_CACHE


def test_other_files_are_served_without_long_caching(frontend_client: TestClient) -> None:
    """Files outside assets/ (favicon.svg) keep their name between releases."""
    response = frontend_client.get("/favicon.svg")
    assert response.status_code == 200
    assert response.headers["cache-control"] == NO_CACHE


@pytest.mark.parametrize("path", ["/assets/missing-123.js", "/robots.txt"])
def test_missing_files_return_404_instead_of_index_html(frontend_client: TestClient, path: str) -> None:
    """A broken script or image link must not quietly receive HTML."""
    assert frontend_client.get(path).status_code == 404


def test_api_routes_still_work(frontend_client: TestClient) -> None:
    """Routes registered before the frontend win."""
    assert frontend_client.get("/api/example").json() == {"source": "api"}
    assert frontend_client.get("/health").json() == {"status": "ok"}


@pytest.mark.parametrize("path", ["/api", "/api/unknown", "/api/trips/999/unknown"])
def test_unknown_api_paths_return_json_404(frontend_client: TestClient, path: str) -> None:
    """/api paths never fall back to index.html."""
    response = frontend_client.get(path)
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}


def test_files_outside_the_frontend_folder_are_never_served(frontend_client: TestClient) -> None:
    """An encoded "../" cannot reach files next to the frontend folder."""
    response = frontend_client.get("/%2E%2E/secret.txt")
    assert "secret" not in response.text


def test_missing_index_html_gives_a_clear_error(tmp_path: Path) -> None:
    """A wrong FRONTEND_DIST_DIR fails at start-up with advice, not later with 404s."""
    with pytest.raises(FrontendNotBuiltError, match="npm run build"):
        mount_frontend(FastAPI(), tmp_path)


# A separate Python process, because app.main reads FRONTEND_DIST_DIR on import.
CHECK_REAL_APP = """
import json
from fastapi.testclient import TestClient
from app.main import app

results = {}
with TestClient(app) as client:
    # Startup seeded the development accounts; sign in as the test account.
    client.post("/api/users/login", json={"email": "test@taoas.local", "password": "123456"})
    for path in ["/", "/trips/1/journal", "/health", "/api/users/me", "/api/nope", "/docs"]:
        response = client.get(path)
        results[path] = [response.status_code, response.text[:200]]
print(json.dumps(results))
"""


def run_real_app(tmp_path: Path, frontend_dist_dir: Path | None) -> dict[str, list]:
    """Import app.main in a new process with the given FRONTEND_DIST_DIR and query it."""
    env = {**os.environ, "DATABASE_URL": f"sqlite:///{(tmp_path / 'real.db').as_posix()}", "FAKE_AUTH": "true"}
    env.pop("FRONTEND_DIST_DIR", None)
    if frontend_dist_dir is not None:
        env["FRONTEND_DIST_DIR"] = str(frontend_dist_dir)
    result = subprocess.run(
        [sys.executable, "-c", CHECK_REAL_APP],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.strip().splitlines()[-1])


def test_real_app_serves_the_frontend_when_configured(tmp_path: Path, dist_dir: Path) -> None:
    """With FRONTEND_DIST_DIR set, app.main serves pages, API, /health and /docs."""
    results = run_real_app(tmp_path, dist_dir)
    assert results["/"] == [200, INDEX_HTML]
    assert results["/trips/1/journal"] == [200, INDEX_HTML]
    assert results["/health"][0] == 200
    assert '"version"' in results["/health"][1]
    assert results["/api/users/me"][0] == 200
    assert "test@taoas.local" in results["/api/users/me"][1]
    assert results["/api/nope"][0] == 404
    assert results["/docs"][0] == 200
    assert results["/docs"][1] != INDEX_HTML  # FastAPI's own documentation page


def test_real_app_in_development_does_not_serve_pages(tmp_path: Path) -> None:
    """Without FRONTEND_DIST_DIR (development), "/" stays a 404 as before."""
    results = run_real_app(tmp_path, None)
    assert results["/"][0] == 404
    assert results["/health"][0] == 200
