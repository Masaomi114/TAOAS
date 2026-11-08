"""Create the download zip: the TAOAS app folder plus README-FIRST.txt.

Called by packaging/build_windows.ps1, for example:

    python packaging/make_zip.py packaging/dist/TAOAS packaging/README-FIRST.txt "v0.1.0 EA" packaging/dist/TAOAS-v0.1.0-ea-windows-x64.zip

Python's zipfile is used (not PowerShell's Compress-Archive) because it
compresses well, uses "/" in paths so every unzip tool reads the file, and
behaves the same on every Windows and PowerShell version.
"""

import sys
import zipfile
from pathlib import Path

# Replaced in README-FIRST.txt with the version people see, e.g. "v0.1.0 EA".
VERSION_PLACEHOLDER = "{DISPLAY_VERSION}"


def render_readme(template_file: Path, display_version: str) -> str:
    """Fill in the version and use Windows line endings, so Notepad shows it well."""
    text = template_file.read_text(encoding="utf-8").replace(VERSION_PLACEHOLDER, display_version)
    lines = text.splitlines()
    return "\r\n".join(lines) + "\r\n"


def make_zip(app_dir: Path, readme_template: Path, display_version: str, zip_file: Path) -> None:
    """Write zip_file with app_dir as "TAOAS/..." and the README at the top level."""
    zip_file.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_file, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        archive.writestr("README-FIRST.txt", render_readme(readme_template, display_version))
        for path in sorted(app_dir.rglob("*")):
            if path.is_file():
                name_in_zip = Path(app_dir.name) / path.relative_to(app_dir)
                archive.write(path, name_in_zip.as_posix())


def main(argv: list[str]) -> int:
    """Command-line entry point."""
    if len(argv) != 4:
        print(__doc__)
        return 2
    app_dir, readme_template, display_version, zip_file = argv
    make_zip(Path(app_dir), Path(readme_template), display_version, Path(zip_file))
    size_mb = Path(zip_file).stat().st_size / (1024 * 1024)
    print(f"Wrote {zip_file} ({size_mb:.1f} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
