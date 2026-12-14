"""TAOAS backend application."""

# The one place the release version is written. It must match "version" in
# frontend/package.json (tests/core/test_version.py checks this).
# Format: semantic versioning with a pre-release tag, e.g. "0.1.0-ea"
# (EA = Early Access). People see it as "v0.1.0 EA".
__version__ = "0.2.0-beta"
