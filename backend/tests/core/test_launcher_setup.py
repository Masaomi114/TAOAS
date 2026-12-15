"""Tests for the pre-launch DeepSeek API setup dialog (app/launcher_setup.py)."""

from pathlib import Path

import pytest
from dotenv import dotenv_values

from app import launcher, launcher_setup


def test_read_deepseek_config_defaults_when_file_missing(tmp_path: Path) -> None:
    """Missing .env returns empty key and safe default model/effort."""
    cfg = launcher_setup.read_deepseek_config(tmp_path / "missing.env")
    assert cfg.api_key == ""
    assert cfg.model == launcher_setup.DEFAULT_DEEPSEEK_MODEL
    assert cfg.reasoning_effort == launcher_setup.DEFAULT_DEEPSEEK_REASONING_EFFORT


def test_save_deepseek_config_preserves_encryption_key_and_other_entries(tmp_path: Path) -> None:
    """Saving DeepSeek settings keeps SETTINGS_ENCRYPTION_KEY and other .env lines intact."""
    env_file = tmp_path / ".env"
    launcher.ensure_env_file(env_file)
    original_key = dotenv_values(env_file)["SETTINGS_ENCRYPTION_KEY"]

    launcher_setup.save_deepseek_config(
        env_file,
        launcher_setup.DeepSeekConfig(
            api_key="  sk-test-secret-123\n",
            model="deepseek-v4-pro",
            reasoning_effort="low",
        ),
    )

    values = dotenv_values(env_file)
    assert values["SETTINGS_ENCRYPTION_KEY"] == original_key
    assert values["WEATHER_PROVIDER"] == "mock"
    assert values["DEEPSEEK_API_KEY"] == "sk-test-secret-123"
    assert values["DEEPSEEK_MODEL"] == "deepseek-v4-pro"
    assert values["DEEPSEEK_REASONING_EFFORT"] == "low"

    # Re-reading returns the exact saved configuration.
    reread = launcher_setup.read_deepseek_config(env_file)
    assert reread == launcher_setup.DeepSeekConfig(
        api_key="sk-test-secret-123",
        model="deepseek-v4-pro",
        reasoning_effort="low",
    )


def test_save_deepseek_config_replaces_existing_and_can_clear_key(tmp_path: Path) -> None:
    """Updating an existing key overwrites it once; clearing comments it out cleanly."""
    env_file = tmp_path / ".env"
    env_file.write_text(
        "SETTINGS_ENCRYPTION_KEY=keep-me\nDEEPSEEK_API_KEY=old-key\nDEEPSEEK_MODEL=deepseek-flash\n",
        encoding="utf-8",
    )

    launcher_setup.save_deepseek_config(
        env_file,
        launcher_setup.DeepSeekConfig(api_key="", model="deepseek-chat", reasoning_effort="high"),
    )

    text = env_file.read_text(encoding="utf-8")
    assert "old-key" not in text
    assert "# DEEPSEEK_API_KEY=" in text
    values = dotenv_values(env_file)
    assert values["SETTINGS_ENCRYPTION_KEY"] == "keep-me"
    assert values.get("DEEPSEEK_API_KEY") is None
    assert values["DEEPSEEK_MODEL"] == "deepseek-chat"
    assert values["DEEPSEEK_REASONING_EFFORT"] == "high"


def test_normalize_config_falls_back_on_unknown_effort() -> None:
    """Invalid reasoning effort values fall back to the default safely."""
    cfg = launcher_setup.normalize_config(api_key="sk-abc", model="", reasoning_effort="extreme")
    assert cfg.api_key == "sk-abc"
    assert cfg.model == launcher_setup.DEFAULT_DEEPSEEK_MODEL
    assert cfg.reasoning_effort == launcher_setup.DEFAULT_DEEPSEEK_REASONING_EFFORT


def test_should_show_setup_dialog_rules() -> None:
    """Interactive launch shows the dialog; CI/headless flags bypass it."""
    assert launcher_setup.should_show_setup_dialog(no_browser=False, skip_setup=False, environ={}) is True
    assert launcher_setup.should_show_setup_dialog(no_browser=True, skip_setup=False, environ={}) is False
    assert launcher_setup.should_show_setup_dialog(no_browser=False, skip_setup=True, environ={}) is False
    assert (
        launcher_setup.should_show_setup_dialog(
            no_browser=False, skip_setup=False, environ={"TAOAS_SKIP_SETUP": "1"}
        )
        is False
    )
    assert (
        launcher_setup.should_show_setup_dialog(
            no_browser=True, skip_setup=True, setup_only=True, environ={"TAOAS_SKIP_SETUP": "1"}
        )
        is True
    )


def test_run_prelaunch_setup_save_does_not_log_secret(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """Saving via the dialog updates .env and environ without ever printing the key."""
    env_file = tmp_path / ".env"
    launcher.ensure_env_file(env_file)

    monkeypatch.setattr(
        launcher,
        "show_deepseek_setup_dialog",
        lambda *_args, **_kwargs: launcher_setup.SetupResult(
            action="save",
            config=launcher_setup.DeepSeekConfig(
                api_key="sk-never-print-this",
                model="deepseek-flash",
                reasoning_effort="low",
            ),
        ),
    )

    environ: dict[str, str] = {}
    args = launcher.parse_args([])
    should_continue = launcher.run_prelaunch_setup(args, env_file, tmp_path, environ=environ)

    assert should_continue is True
    assert environ["DEEPSEEK_API_KEY"] == "sk-never-print-this"
    assert environ["DEEPSEEK_MODEL"] == "deepseek-flash"
    assert environ["DEEPSEEK_REASONING_EFFORT"] == "low"
    assert dotenv_values(env_file)["DEEPSEEK_API_KEY"] == "sk-never-print-this"

    captured = capsys.readouterr()
    assert "sk-never-print-this" not in captured.out
    assert "sk-never-print-this" not in captured.err


def test_run_prelaunch_setup_skip_runs_without_ai_and_keeps_saved_env(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Skip runs this session without AI while keeping any previously saved key in .env."""
    env_file = tmp_path / ".env"
    env_file.write_text("DEEPSEEK_API_KEY=saved-key\n", encoding="utf-8")

    monkeypatch.setattr(
        launcher,
        "show_deepseek_setup_dialog",
        lambda *_args, **_kwargs: launcher_setup.SetupResult(action="skip", config=None),
    )

    environ: dict[str, str] = {}
    args = launcher.parse_args([])
    should_continue = launcher.run_prelaunch_setup(args, env_file, tmp_path, environ=environ)

    assert should_continue is True
    assert environ["DEEPSEEK_API_KEY"] == ""
    assert dotenv_values(env_file)["DEEPSEEK_API_KEY"] == "saved-key"


def test_run_prelaunch_setup_cancel_aborts_startup(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Closing the setup dialog cancels startup cleanly."""
    env_file = tmp_path / ".env"
    monkeypatch.setattr(
        launcher,
        "show_deepseek_setup_dialog",
        lambda *_args, **_kwargs: launcher_setup.SetupResult(action="cancel", config=None),
    )

    args = launcher.parse_args([])
    assert launcher.run_prelaunch_setup(args, env_file, tmp_path, environ={}) is False


def test_run_prelaunch_setup_only_saves_and_exits(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """--setup-only saves the key and stops without starting the server."""
    env_file = tmp_path / ".env"
    monkeypatch.setattr(
        launcher,
        "show_deepseek_setup_dialog",
        lambda *_args, **_kwargs: launcher_setup.SetupResult(
            action="save",
            config=launcher_setup.DeepSeekConfig(
                api_key="sk-setup-only",
                model="deepseek-flash",
                reasoning_effort="none",
            ),
        ),
    )

    args = launcher.parse_args(["--setup-only"])
    assert launcher.run_prelaunch_setup(args, env_file, tmp_path, environ={}) is False
    assert dotenv_values(env_file)["DEEPSEEK_API_KEY"] == "sk-setup-only"


def test_run_prelaunch_setup_skips_dialog_with_no_browser(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """CI smoke test (--no-browser) never calls the GUI dialog."""
    called = False

    def fail_if_called(*_args: object, **_kwargs: object) -> launcher_setup.SetupResult:
        nonlocal called
        called = True
        return launcher_setup.SetupResult(action="cancel")

    monkeypatch.setattr(launcher, "show_deepseek_setup_dialog", fail_if_called)
    args = launcher.parse_args(["--no-browser", "--port", "8765"])
    assert launcher.run_prelaunch_setup(args, tmp_path / ".env", tmp_path, environ={}) is True
    assert called is False
