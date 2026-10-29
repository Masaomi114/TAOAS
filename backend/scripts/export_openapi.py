"""Write the app's OpenAPI schema to contracts/openapi.json.

Run from the backend/ folder (no server needed):

    python scripts/export_openapi.py

Run it again and commit the result whenever a schema or endpoint changes.
"""

import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
OUTPUT_FILE = BACKEND_DIR / "contracts" / "openapi.json"

# Let "import app" work no matter which folder the script is started from.
sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402


def main() -> None:
    """Generate the schema and save it as formatted JSON."""
    schema = app.openapi()
    text = json.dumps(schema, indent=2, ensure_ascii=False) + "\n"
    OUTPUT_FILE.write_text(text, encoding="utf-8")
    print(f"Wrote {OUTPUT_FILE.relative_to(BACKEND_DIR)}")


if __name__ == "__main__":
    main()
