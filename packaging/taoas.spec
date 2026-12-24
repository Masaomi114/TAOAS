# PyInstaller recipe for the TAOAS Windows app (TAOAS.exe).
#
# Build it with packaging/build_windows.ps1, which first builds the frontend
# (frontend/dist must exist). To run PyInstaller by hand, from the repository root:
#
#     python -m PyInstaller packaging/taoas.spec --noconfirm --clean
#
# Result: dist/TAOAS/ with TAOAS.exe and an _internal/ folder.
#
# Why these choices:
# - One-folder mode (not one-file): the app starts faster, and antivirus
#   programs are less suspicious than with a self-extracting single file.
# - Console window: shows the start-up banner, the URL and any errors, and
#   closing the window stops TAOAS.
# - The built frontend, alembic.ini and alembic/ are copied in as data files.
#   At run time they are in sys._MEIPASS (TAOAS/_internal); see
#   get_bundle_dir() in backend/app/launcher.py.
#
# This file is Python, run by PyInstaller. SPECPATH is the folder of this file.

from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules

REPOSITORY_DIR = Path(SPECPATH).resolve().parent
BACKEND_DIR = REPOSITORY_DIR / "backend"
FRONTEND_DIST_DIR = REPOSITORY_DIR / "frontend" / "dist"

if not (FRONTEND_DIST_DIR / "index.html").is_file():
    raise SystemExit(
        "frontend/dist/index.html is missing. Build the frontend first "
        "(cd frontend; npm ci; npm run build) or use packaging/build_windows.ps1."
    )

# (source on disk, folder inside the app)
data_files = [
    (str(FRONTEND_DIST_DIR), "frontend_dist"),
    (str(BACKEND_DIR / "alembic.ini"), "."),
    (str(BACKEND_DIR / "alembic"), "alembic"),
    (str(BACKEND_DIR / "scripts" / "moments_data"), "scripts/moments_data"),
    (str(Path(SPECPATH) / "taoas.ico"), "."),
]

# Modules that are imported by name at run time, which PyInstaller cannot see:
# - every app module (alembic/env.py and the migrations import them while running),
# - the preset Travel Moments and demo seeding scripts,
# - uvicorn's protocol and event-loop choices ("auto" picks one at start-up).
hidden_imports = (
    collect_submodules("app")
    + ["scripts", "scripts.seed_demo", "scripts.seed_moments"]
    + collect_submodules("uvicorn")
)

# Not needed by the desktop app; leaving them out keeps the download small.
excluded_modules = [
    # PostgreSQL drivers: the app always uses its own SQLite file.
    "psycopg",
    "psycopg_binary",
    "psycopg_c",
    "psycopg2",
    "asyncpg",
    "pg8000",
    # Test tools.
    "pytest",
    "_pytest",
    "pluggy",
    "iniconfig",
    "tests",
    # Development-only server features (keep tkinter for the DeepSeek setup dialog).
    "watchfiles",
    # Large libraries some packages use only if they are installed; TAOAS
    # never needs them (this matters when building outside a clean venv).
    "numpy",
    "scipy",
    "pandas",
    "matplotlib",
    "IPython",
]

a = Analysis(
    [str(Path(SPECPATH) / "taoas_main.py")],
    pathex=[str(BACKEND_DIR)],
    datas=data_files,
    hiddenimports=hidden_imports,
    excludes=excluded_modules,
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,  # one-folder mode: libraries go next to the .exe
    name="TAOAS",
    icon=str(Path(SPECPATH) / "taoas.ico"),
    console=True,
    upx=False,  # UPX-packed files are often flagged by antivirus programs
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    upx=False,
    name="TAOAS",
)
