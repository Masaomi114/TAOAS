"""Serve the built frontend from FastAPI (production mode, used by the Windows app).

In development the frontend runs with "npm run dev" and this file is not used.
When FRONTEND_DIST_DIR points to a built frontend (the output of
"npm run build"), main.py calls mount_frontend() and the backend also serves:

- "/" and every other page path, e.g. "/trips/3/budget": index.html, so the
  React router can show the right page (single-page-app fallback);
- real files from the folder, e.g. "/assets/index-1nYe8NLM.js" or "/favicon.svg".

Paths under /api never fall back to index.html: an unknown API path stays a
JSON 404. /docs, /openapi.json and /health are registered before this
catch-all route, so they keep working.
"""

from pathlib import Path

from fastapi import FastAPI, HTTPException, status
from fastapi.responses import FileResponse

# index.html must be checked again on every visit, so a new release is seen
# at once. ("no-cache" still allows the browser to keep it and re-validate.)
NO_CACHE = "no-cache"
# Files in assets/ have a content hash in their name (index-1nYe8NLM.js), so a
# changed file always gets a new name and the old one may be cached forever.
LONG_CACHE = "public, max-age=31536000, immutable"

# The first part of paths that must never be answered with index.html.
API_PREFIX = "api"


class FrontendNotBuiltError(RuntimeError):
    """FRONTEND_DIST_DIR is set, but the folder has no index.html."""


def cache_control_for(relative_path: str) -> str:
    """Return the Cache-Control header for a file in the built frontend."""
    if relative_path.startswith("assets/"):
        return LONG_CACHE
    return NO_CACHE


def find_frontend_file(dist_dir: Path, relative_path: str) -> Path | None:
    """Return the file for a URL path, or None if it is missing or outside dist_dir.

    The check against dist_dir stops requests such as "/../../secret.txt"
    from reading files outside the frontend folder.
    """
    if not relative_path:
        return None
    candidate = (dist_dir / relative_path).resolve()
    if not candidate.is_relative_to(dist_dir) or not candidate.is_file():
        return None
    return candidate


def looks_like_file_name(relative_path: str) -> bool:
    """True for paths whose last part has a dot, such as "logo.png".

    A missing file like that is answered with 404 instead of index.html, so a
    broken image or script link is easy to notice. Page paths ("trips/3")
    never contain a dot.
    """
    last_part = relative_path.rsplit("/", 1)[-1]
    return "." in last_part


def mount_frontend(app: FastAPI, dist_dir: Path) -> None:
    """Serve the built frontend in dist_dir at "/" with a single-page-app fallback.

    Call this after every API router has been registered.
    Raises FrontendNotBuiltError if dist_dir has no index.html.
    """
    dist_dir = Path(dist_dir).resolve()
    index_file = dist_dir / "index.html"
    if not index_file.is_file():
        raise FrontendNotBuiltError(
            f"FRONTEND_DIST_DIR is set to {dist_dir}, but that folder has no "
            "index.html. Build the frontend first (in frontend/: npm run build) "
            "or remove FRONTEND_DIST_DIR to run the backend on its own."
        )

    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def serve_frontend(full_path: str) -> FileResponse:
        """Return a built frontend file, or index.html for app page paths."""
        first_part = full_path.split("/", 1)[0]
        if first_part == API_PREFIX:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")

        file = find_frontend_file(dist_dir, full_path)
        if file is not None:
            return FileResponse(file, headers={"Cache-Control": cache_control_for(full_path)})

        if looks_like_file_name(full_path):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")

        return FileResponse(index_file, headers={"Cache-Control": NO_CACHE})
