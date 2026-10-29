"""Check that the Alembic migrations form one straight chain.

These tests only read the files in alembic/versions/; no database is needed.
They catch the problem where two people add a migration at the same time.
"""

import ast
import re
from collections import Counter
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory

BACKEND_DIR = Path(__file__).resolve().parents[2]
VERSIONS_DIR = BACKEND_DIR / "alembic" / "versions"

# For example 0003_budget_estimate.py: four digits, an underscore, then a name.
FILE_NAME_PATTERN = re.compile(r"^(\d{4})_\w+\.py$")


def load_script_directory() -> ScriptDirectory:
    """Read the migration files the same way the alembic command does."""
    return ScriptDirectory.from_config(Config(str(BACKEND_DIR / "alembic.ini")))


def migration_files() -> list[Path]:
    """Return every migration file in alembic/versions/."""
    return sorted(VERSIONS_DIR.glob("*.py"))


def read_revision_settings(path: Path) -> dict[str, object]:
    """Return the revision and down_revision values written in a migration file.

    The file is read as text, not run, so this works even when Alembic itself
    cannot load the chain (for example because a down_revision is wrong).
    """
    settings: dict[str, object] = {}
    for statement in ast.parse(path.read_text(encoding="utf-8")).body:
        # Handles both `revision = "..."` and `revision: str = "..."`.
        if isinstance(statement, ast.Assign) and len(statement.targets) == 1:
            target = statement.targets[0]
        elif isinstance(statement, ast.AnnAssign) and statement.value is not None:
            target = statement.target
        else:
            continue
        if isinstance(target, ast.Name) and target.id in ("revision", "down_revision"):
            settings[target.id] = ast.literal_eval(statement.value)
    return settings


def test_there_is_exactly_one_head() -> None:
    """Every migration must build on the previous one, leaving a single head."""
    try:
        heads = load_script_directory().get_heads()
    except Exception as error:  # Alembic raises several error types here.
        raise AssertionError(
            f"Alembic could not read the migration chain ({error!r}). "
            "Check that every down_revision names an existing revision id."
        ) from error

    assert len(heads) == 1, (
        f"Alembic has {len(heads)} head revisions: {', '.join(sorted(heads))}. "
        "This usually happens when two people created a migration from the same "
        "revision. To fix it, open your new migration file and set its "
        "down_revision to the latest revision on origin/dev (the newest one that "
        "is not yours), then run the tests again. If you are unsure which "
        "revision that is, ask the integration lead. "
        "See 'Adding a migration when several people work at the same time' "
        "in backend/README.md."
    )


def test_revision_ids_are_unique() -> None:
    """Two migration files must never use the same revision id."""
    revision_ids = []
    for path in migration_files():
        settings = read_revision_settings(path)
        assert "revision" in settings, f"{path.name} has no 'revision = \"...\"' line."
        revision_ids.append(settings["revision"])

    duplicates = [rev for rev, count in Counter(revision_ids).items() if count > 1]
    assert not duplicates, (
        f"These revision ids are used by more than one file: {', '.join(duplicates)}. "
        "Give your migration a new, unique revision id."
    )


def test_every_down_revision_exists() -> None:
    """Each down_revision must name a migration that really exists."""
    all_settings = {path.name: read_revision_settings(path) for path in migration_files()}
    known_ids = {settings.get("revision") for settings in all_settings.values()}

    for file_name, settings in all_settings.items():
        down_revisions = settings.get("down_revision")
        if down_revisions is None:
            continue  # Only the very first migration has no down_revision.
        if isinstance(down_revisions, str):
            down_revisions = (down_revisions,)
        for down_revision in down_revisions:
            assert down_revision in known_ids, (
                f"{file_name} has down_revision '{down_revision}', but no "
                "migration has that revision id. Set it to the latest revision "
                "on origin/dev."
            )


def test_file_names_start_with_unique_four_digit_numbers() -> None:
    """File names look like 0003_budget_estimate.py and numbers never repeat."""
    numbers = []
    for path in migration_files():
        match = FILE_NAME_PATTERN.match(path.name)
        assert match, (
            f"{path.name} must start with a 4-digit number and an underscore, "
            "for example 0003_budget_estimate.py."
        )
        numbers.append(match.group(1))

    duplicates = [number for number, count in Counter(numbers).items() if count > 1]
    assert not duplicates, (
        f"More than one migration file starts with {', '.join(duplicates)}. "
        "Rename your file to use the next free number."
    )
