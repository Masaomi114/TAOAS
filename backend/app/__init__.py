"""TAOAS backend application."""

# The one place the release version is written. It must match "version" in
# frontend/package.json (tests/core/test_version.py checks this).
# Format: semantic versioning with a pre-release tag, e.g. "0.7.6-beta".
# People see it as "v0.7.6 BETA".
__version__ = "0.7.6-beta"
