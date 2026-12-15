"""Standalone pre-launch DeepSeek API setup dialog for the TAOAS desktop app.

Shown when starting TAOAS.exe interactively so the user can enter, review or
replace their DeepSeek API key, model and reasoning effort before the server
boots. Settings are persisted in the per-user data folder's ``.env`` file
(``%LOCALAPPDATA%\\TAOAS\\.env`` on Windows) without touching any other entry
such as ``SETTINGS_ENCRYPTION_KEY``.

Headless / automated runs (``--no-browser``, ``--skip-setup`` or
``TAOAS_SKIP_SETUP=1``) bypass the dialog automatically.
"""

from __future__ import annotations

import os
import re
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from dotenv import dotenv_values

DEFAULT_DEEPSEEK_MODEL = "deepseek-flash"
DEFAULT_DEEPSEEK_REASONING_EFFORT = "none"
DEEPSEEK_MODEL_OPTIONS: tuple[str, ...] = (
    "deepseek-flash",
    "deepseek-chat",
    "deepseek-reasoner",
    "deepseek-v4-pro",
)
REASONING_EFFORT_OPTIONS: tuple[str, ...] = ("none", "low", "high", "max")

SetupAction = Literal["save", "skip", "cancel"]


@dataclass(frozen=True)
class DeepSeekConfig:
    """DeepSeek settings stored in the desktop app's ``.env`` file."""

    api_key: str = ""
    model: str = DEFAULT_DEEPSEEK_MODEL
    reasoning_effort: str = DEFAULT_DEEPSEEK_REASONING_EFFORT


@dataclass(frozen=True)
class SetupResult:
    """Outcome returned by the pre-launch DeepSeek setup dialog."""

    action: SetupAction
    config: DeepSeekConfig | None = None


def _sanitize_env_value(value: str) -> str:
    """Strip surrounding whitespace and any line breaks so ``.env`` stays valid."""
    return value.replace("\r", "").replace("\n", "").strip()


def normalize_config(
    api_key: str = "",
    model: str = DEFAULT_DEEPSEEK_MODEL,
    reasoning_effort: str = DEFAULT_DEEPSEEK_REASONING_EFFORT,
) -> DeepSeekConfig:
    """Normalize user-entered DeepSeek settings to safe ``.env`` values."""
    clean_key = _sanitize_env_value(api_key)
    clean_model = _sanitize_env_value(model) or DEFAULT_DEEPSEEK_MODEL
    clean_effort = _sanitize_env_value(reasoning_effort).lower()
    if clean_effort not in REASONING_EFFORT_OPTIONS:
        clean_effort = DEFAULT_DEEPSEEK_REASONING_EFFORT
    return DeepSeekConfig(
        api_key=clean_key,
        model=clean_model,
        reasoning_effort=clean_effort,
    )


def read_deepseek_config(env_file: Path) -> DeepSeekConfig:
    """Read the current DeepSeek settings from ``env_file`` if it exists."""
    if not env_file.is_file():
        return DeepSeekConfig()
    values = dotenv_values(env_file, encoding="utf-8")
    return normalize_config(
        api_key=values.get("DEEPSEEK_API_KEY") or "",
        model=values.get("DEEPSEEK_MODEL") or DEFAULT_DEEPSEEK_MODEL,
        reasoning_effort=values.get("DEEPSEEK_REASONING_EFFORT") or DEFAULT_DEEPSEEK_REASONING_EFFORT,
    )


def _upsert_env_line(lines: list[str], key: str, value: str | None) -> list[str]:
    """Update ``key`` in place (active or commented), or append it at the end.

    When ``value`` is ``None`` or empty, writes a commented placeholder
    ``# KEY=`` so an empty key is not left active in ``.env``.
    """
    pattern = re.compile(rf"^\s*#?\s*{re.escape(key)}\s*=")
    replacement = f"{key}={value}" if value else f"# {key}="

    updated: list[str] = []
    replaced = False
    for line in lines:
        if not replaced and pattern.match(line):
            updated.append(replacement)
            replaced = True
        else:
            updated.append(line)

    if not replaced:
        if updated and updated[-1] != "":
            updated.append("")
        updated.append(replacement)
    return updated


def save_deepseek_config(env_file: Path, config: DeepSeekConfig) -> None:
    """Persist DeepSeek settings into ``env_file`` without disturbing other lines."""
    normalized = normalize_config(
        api_key=config.api_key,
        model=config.model,
        reasoning_effort=config.reasoning_effort,
    )
    env_file.parent.mkdir(parents=True, exist_ok=True)
    existing_lines = (
        env_file.read_text(encoding="utf-8").splitlines() if env_file.is_file() else []
    )
    lines = _upsert_env_line(existing_lines, "DEEPSEEK_API_KEY", normalized.api_key or None)
    lines = _upsert_env_line(lines, "DEEPSEEK_MODEL", normalized.model)
    lines = _upsert_env_line(lines, "DEEPSEEK_REASONING_EFFORT", normalized.reasoning_effort)
    env_file.write_text("\n".join(lines) + "\n", encoding="utf-8")


def should_show_setup_dialog(
    *,
    no_browser: bool,
    skip_setup: bool,
    setup_only: bool = False,
    environ: Mapping[str, str] = os.environ,
) -> bool:
    """Return True when the pre-launch DeepSeek GUI dialog should be shown.

    Automated / headless launches (``--no-browser``, ``--skip-setup`` or
    ``TAOAS_SKIP_SETUP=1``) skip the dialog so CI smoke tests never block.
    ``--setup-only`` always requests the dialog.
    """
    if setup_only:
        return True
    if skip_setup or no_browser:
        return False
    if environ.get("TAOAS_SKIP_SETUP", "").strip().lower() in {"1", "true", "yes"}:
        return False
    return True


def show_deepseek_setup_dialog(
    env_file: Path,
    *,
    display_version: str,
    setup_only: bool = False,
    icon_path: Path | None = None,
) -> SetupResult:
    """Open the Tkinter setup window and return the user's choice.

    If Tkinter is unavailable or no GUI display exists, returns ``skip`` so
    startup can still proceed gracefully.
    """
    try:
        import tkinter as tk
        from tkinter import ttk
    except Exception:
        return SetupResult(action="skip", config=None)

    current = read_deepseek_config(env_file)
    outcome: dict[str, SetupResult] = {"result": SetupResult(action="cancel", config=None)}

    try:
        root = tk.Tk()
    except Exception:
        return SetupResult(action="skip", config=None)

    root.title(f"TAOAS {display_version} - DeepSeek API Setup")
    root.resizable(False, False)
    bg = "#FFF8F4"
    surface = "#F7EDE6"
    fg = "#211A14"
    muted = "#6E5D4F"
    accent = "#8B5000"
    accent_hover = "#6E3F00"
    success_fg = "#1B6E2D"

    root.configure(bg=bg)
    if icon_path is not None and icon_path.is_file():
        try:
            root.iconbitmap(default=str(icon_path))
        except Exception:
            pass

    style = ttk.Style(root)
    try:
        style.theme_use("clam")
    except Exception:
        pass
    style.configure("TCombobox", fieldbackground="#FFFFFF", background=surface, foreground=fg)

    container = tk.Frame(root, bg=bg, padx=24, pady=20)
    container.pack(fill="both", expand=True)

    tk.Label(
        container,
        text=f"TAOAS {display_version}",
        font=("Segoe UI", 16, "bold"),
        bg=bg,
        fg=fg,
        anchor="w",
    ).pack(fill="x")

    tk.Label(
        container,
        text="Configure your DeepSeek API key before starting TAOAS.",
        font=("Segoe UI", 10),
        bg=bg,
        fg=muted,
        anchor="w",
    ).pack(fill="x", pady=(2, 12))

    has_saved = bool(current.api_key)
    status_text = (
        "A DeepSeek API key is already saved on this computer (masked below)."
        if has_saved
        else "No DeepSeek API key saved yet. Paste your key to enable AI features, or skip."
    )
    status_label = tk.Label(
        container,
        text=status_text,
        font=("Segoe UI", 9),
        bg=surface,
        fg=success_fg if has_saved else muted,
        padx=10,
        pady=8,
        anchor="w",
        justify="left",
        wraplength=460,
    )
    status_label.pack(fill="x", pady=(0, 14))

    # --- API Key ---
    tk.Label(
        container,
        text="DeepSeek API Key",
        font=("Segoe UI", 10, "bold"),
        bg=bg,
        fg=fg,
        anchor="w",
    ).pack(fill="x")

    key_row = tk.Frame(container, bg=bg)
    key_row.pack(fill="x", pady=(4, 12))

    key_var = tk.StringVar(value=current.api_key)
    key_entry = tk.Entry(
        key_row,
        textvariable=key_var,
        show="*",
        font=("Consolas", 10),
        bg="#FFFFFF",
        fg=fg,
        relief="solid",
        bd=1,
        width=36,
    )
    key_entry.pack(side="left", fill="x", expand=True, ipady=4)

    showing = {"value": False}

    def toggle_show() -> None:
        showing["value"] = not showing["value"]
        key_entry.configure(show="" if showing["value"] else "*")
        show_btn.configure(text="Hide" if showing["value"] else "Show")

    def paste_key() -> None:
        try:
            clip = root.clipboard_get()
        except Exception:
            return
        cleaned = _sanitize_env_value(clip)
        if cleaned:
            key_var.set(cleaned)

    def clear_key() -> None:
        key_var.set("")
        key_entry.focus_set()

    show_btn = tk.Button(
        key_row,
        text="Show",
        command=toggle_show,
        bg=surface,
        fg=fg,
        relief="flat",
        padx=8,
        pady=4,
        cursor="hand2",
    )
    show_btn.pack(side="left", padx=(6, 0))

    tk.Button(
        key_row,
        text="Paste",
        command=paste_key,
        bg=surface,
        fg=fg,
        relief="flat",
        padx=8,
        pady=4,
        cursor="hand2",
    ).pack(side="left", padx=(4, 0))

    tk.Button(
        key_row,
        text="Clear",
        command=clear_key,
        bg=surface,
        fg=fg,
        relief="flat",
        padx=8,
        pady=4,
        cursor="hand2",
    ).pack(side="left", padx=(4, 0))

    # --- Model & Reasoning Effort ---
    options_row = tk.Frame(container, bg=bg)
    options_row.pack(fill="x", pady=(0, 12))

    model_col = tk.Frame(options_row, bg=bg)
    model_col.pack(side="left", fill="x", expand=True, padx=(0, 10))
    tk.Label(
        model_col,
        text="Model",
        font=("Segoe UI", 9, "bold"),
        bg=bg,
        fg=fg,
        anchor="w",
    ).pack(fill="x")
    model_var = tk.StringVar(value=current.model)
    model_box = ttk.Combobox(
        model_col,
        textvariable=model_var,
        values=DEEPSEEK_MODEL_OPTIONS,
        font=("Segoe UI", 10),
    )
    model_box.pack(fill="x", pady=(4, 0))

    effort_col = tk.Frame(options_row, bg=bg)
    effort_col.pack(side="left", fill="x", expand=True)
    tk.Label(
        effort_col,
        text="Reasoning Effort",
        font=("Segoe UI", 9, "bold"),
        bg=bg,
        fg=fg,
        anchor="w",
    ).pack(fill="x")
    effort_var = tk.StringVar(value=current.reasoning_effort)
    effort_box = ttk.Combobox(
        effort_col,
        textvariable=effort_var,
        values=REASONING_EFFORT_OPTIONS,
        state="readonly",
        font=("Segoe UI", 10),
    )
    effort_box.pack(fill="x", pady=(4, 0))

    # --- Storage path hint ---
    tk.Label(
        container,
        text=f"Saved locally to: {env_file}",
        font=("Segoe UI", 8),
        bg=bg,
        fg=muted,
        anchor="w",
        wraplength=460,
    ).pack(fill="x", pady=(0, 16))

    # --- Buttons ---
    btn_row = tk.Frame(container, bg=bg)
    btn_row.pack(fill="x")

    def on_save() -> None:
        cfg = normalize_config(
            api_key=key_var.get(),
            model=model_var.get(),
            reasoning_effort=effort_var.get(),
        )
        outcome["result"] = SetupResult(action="save", config=cfg)
        root.destroy()

    def on_skip() -> None:
        outcome["result"] = SetupResult(action="skip", config=None)
        root.destroy()

    def on_cancel() -> None:
        outcome["result"] = SetupResult(action="cancel", config=None)
        root.destroy()

    save_label = "Save Settings" if setup_only else "Save & Start TAOAS"
    save_btn = tk.Button(
        btn_row,
        text=save_label,
        command=on_save,
        bg=accent,
        fg="#FFFFFF",
        activebackground=accent_hover,
        activeforeground="#FFFFFF",
        font=("Segoe UI", 10, "bold"),
        relief="flat",
        padx=16,
        pady=8,
        cursor="hand2",
    )
    save_btn.pack(side="right")

    if not setup_only:
        tk.Button(
            btn_row,
            text="Skip (Start without AI)",
            command=on_skip,
            bg=surface,
            fg=fg,
            font=("Segoe UI", 10),
            relief="flat",
            padx=12,
            pady=8,
            cursor="hand2",
        ).pack(side="right", padx=(0, 8))
    else:
        tk.Button(
            btn_row,
            text="Cancel",
            command=on_cancel,
            bg=surface,
            fg=fg,
            font=("Segoe UI", 10),
            relief="flat",
            padx=12,
            pady=8,
            cursor="hand2",
        ).pack(side="right", padx=(0, 8))

    root.protocol("WM_DELETE_WINDOW", on_cancel)
    root.bind("<Return>", lambda _event: on_save())
    root.bind("<Escape>", lambda _event: on_cancel())

    # Center the dialog on screen.
    root.update_idletasks()
    width = max(520, root.winfo_reqwidth())
    height = root.winfo_reqheight()
    x = max(0, (root.winfo_screenwidth() - width) // 2)
    y = max(0, (root.winfo_screenheight() - height) // 3)
    root.geometry(f"{width}x{height}+{x}+{y}")

    key_entry.focus_set()
    root.mainloop()
    return outcome["result"]
