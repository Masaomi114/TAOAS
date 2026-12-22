"""TAOAS backend application."""

# The one place the release version is written. It must match "version" in
# frontend/package.json (tests/core/test_version.py checks this).
# Format: semantic versioning with a pre-release tag, e.g. "0.8.4-beta".
# People see it as "v0.8.4 BETA".
__version__ = "0.8.4-beta"
