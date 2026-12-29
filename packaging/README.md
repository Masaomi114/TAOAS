# Packaging: the TAOAS Windows app

This folder builds **`TAOAS.exe`**, one program that serves the backend and
the built frontend together, and the download zip
**`TAOAS-v<version>-windows-x64.zip`** (for `1.1.0`:
`TAOAS-v1.1.0-windows-x64.zip`).

The default SQLite bundle is retained for legacy demos and packaging regression
checks. Backend feature development and database acceptance use Oracle 11g;
follow the [backend guide](../backend/README.md) and `start-dev.cmd` for that.
The original v0.1.0 EA zip predates Oracle support. A newly built executable
still needs a compatible, separately installed Oracle Client to use Oracle
11g; the bundle does not install the database or Client.

## How it works

```
TAOAS-v1.1.0-windows-x64.zip
├── README-FIRST.txt        start, data folder, reset, SmartScreen help
└── TAOAS/
    ├── TAOAS.exe           packaging/taoas_main.py → backend/app/launcher.py
    └── _internal/          Python, the packages, and these data files:
        ├── frontend_dist/  the built frontend (frontend/dist)
        ├── alembic/        the migrations (0001..0013_itinerary_custom_places)
        ├── alembic.ini
        └── scripts/moments_data/  the 20 preset Travel Moments stories & photos
```

When `TAOAS.exe` starts, `backend/app/launcher.py` (with `app/launcher_setup.py`):

1. uses `%LOCALAPPDATA%\TAOAS` as the data folder (database `taoas.db`,
   settings `.env`, `logs\`);
2. on the first run creates `.env` with mock data sources
   and a newly generated `SETTINGS_ENCRYPTION_KEY` (each computer gets its
   own key), and opens the pre-launch **DeepSeek API Setup** dialog (unless
   `--skip-setup`, `--no-browser`, or `TAOAS_SKIP_SETUP=1` is passed);
3. loads that `.env` without overriding process environment variables; defaults
   `DATABASE_URL` to the data folder's SQLite file and `FRONTEND_DIST_DIR` to
   `_internal\frontend_dist` only when they are not already set;
4. runs `alembic upgrade head` (through `0013_itinerary_custom_places`) and installs the
   20 preset Travel Moments stories if they are not already present;
5. starts the server on `127.0.0.1` (port 8000 or the next free one), prints
   the banner and opens the browser.

With `FRONTEND_DIST_DIR` set, FastAPI serves the frontend at `/` with a
single-page-app fallback (see `backend/app/core/frontend.py`). Development
with `uvicorn` and `npm run dev` never sets it, so nothing changes there.

Options: `--no-browser`, `--port N`, `--seed-demo`, `--reset-data`,
`--skip-setup`, `--setup-only`, `--version`, `--help`. You can try the launcher
from source on any system: build the frontend, then from `backend/` run
`python -m app.launcher`.

`--reset-data` deletes the entire local TAOAS data folder (`%LOCALAPPDATA%\TAOAS`
— SQLite database, `.env` settings, saved API keys, encryption key, and logs)
after `YES` confirmation; back up the folder before use. It does
not drop an external Oracle schema. Oracle connection settings must be supplied
explicitly through the process environment or the launcher's data-folder `.env`;
do not assume it selects the database from `backend/.env`.

## Files

| File | Purpose |
| --- | --- |
| `taoas.spec` | PyInstaller recipe: one-folder mode, console window, icon, bundled files, excluded packages (PostgreSQL drivers, test tools). |
| `taoas_main.py` | The entry point PyInstaller starts; it calls `app.launcher.main()`. |
| `build_windows.ps1` | Builds the frontend, then `TAOAS.exe`, then the zip. |
| `make_zip.py` | Writes the zip (called by `build_windows.ps1`). |
| `README-FIRST.txt` | Text put at the top of the zip; `{DISPLAY_VERSION}` is filled in. |
| `taoas.ico` | The app icon (the compass from `frontend/public/favicon.svg`). |
| `make_icon.py` | Redraws `taoas.ico` (only needed if the design changes; needs Pillow). |
| `requirements-build.txt` | PyInstaller, needed only for building. |

## Build it on Windows

You need Python 3.11+ (3.13 is what CI uses) and Node.js LTS. In PowerShell,
from the repository root, ideally in a fresh virtual environment:

```powershell
python -m venv .venv-build
.venv-build\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt -r packaging/requirements-build.txt
.\packaging\build_windows.ps1
```

The result is `packaging\dist\TAOAS\TAOAS.exe` and
`packaging\dist\TAOAS-v<version>-windows-x64.zip`. Use
`.\packaging\build_windows.ps1 -SkipFrontendBuild` to reuse an existing
`frontend\dist`. If PowerShell refuses to run scripts, start it with
`powershell -ExecutionPolicy Bypass -File .\packaging\build_windows.ps1`.

The version comes from `frontend/package.json`; the script stops if it is
different from `__version__` in `backend/app/__init__.py`.

## The "Windows app" workflow

`.github/workflows/windows-app.yml` runs on `windows-latest` for pull
requests, pushes to `feature/release-*` branches, manual runs
(**Actions → Windows app → Run workflow**) and published releases. It:

1. builds the zip with `build_windows.ps1`;
2. unzips it and starts `TAOAS.exe --no-browser --port 8765` with a temporary
   `LOCALAPPDATA`, checks `/health` (version) and `/` and `/trips`
   (index.html), verifies that unauthenticated `/api/users/me` returns 401,
   signs in as `test@taoas.local` (`POST /api/users/login`) and checks
   `/api/users/me`, `/api/datasources` and the data folder;
3. uploads the zip as a workflow artifact (download it from the run's page);
4. only when a release is **published**: attaches the zip to that release
   with `gh release upload` and the workflow's `GITHUB_TOKEN`. The release
   tag must be `v` plus the app version (for example `v1.0.0`), or the step fails.

## Making a release

1. Set the same version in `backend/app/__init__.py` and
   `frontend/package.json` (and `package-lock.json` with
   `npm version <version> --no-git-tag-version`), and update `CHANGELOG.md`.
2. Merge into `dev`, then the integration lead brings `dev` into `main`.
3. On GitHub, create a release with the tag `v<version>` on `main`, paste the
   notes from `docs/releases/`, and publish it. The workflow attaches the zip
   a few minutes later.
