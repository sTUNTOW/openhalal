"""Validate the shared OpenHalal rules and their regular expressions."""

from __future__ import annotations

import json
import re
import sys
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any

try:
    from jsonschema import Draft202012Validator
except ModuleNotFoundError as error:  # pragma: no cover - exercised before this module loads
    raise SystemExit("Install the validator with: pip install jsonschema") from error


ROOT = Path(__file__).resolve().parents[1]
RULES_PATH = ROOT / "data" / "rules.json"
SCHEMA_PATH = ROOT / "data" / "rules.schema.json"
PATTERN_COLLECTIONS = ("rules", "rewrites", "exceptions", "flavourings")


def load_json(path: Path) -> Any:
    with path.open(encoding="utf-8") as source:
        return json.load(source)


def format_path(parts: Iterable[str | int]) -> str:
    path = "$"
    for part in parts:
        path += f"[{part}]" if isinstance(part, int) else f".{part}"
    return path


def validate_document(document: Any, schema: dict[str, Any]) -> list[str]:
    """Return stable, path-qualified validation errors for one rules document."""
    Draft202012Validator.check_schema(schema)
    validator = Draft202012Validator(schema)
    schema_errors = sorted(
        validator.iter_errors(document),
        key=lambda error: tuple(str(part) for part in error.absolute_path),
    )
    errors = [
        f"{format_path(error.absolute_path)}: {error.message}"
        for error in schema_errors
    ]

    if not isinstance(document, dict):
        return errors

    for collection in PATTERN_COLLECTIONS:
        entries = document.get(collection)
        if not isinstance(entries, Sequence) or isinstance(entries, (str, bytes)):
            continue
        for index, entry in enumerate(entries):
            if not isinstance(entry, dict) or not isinstance(entry.get("pattern"), str):
                continue
            try:
                re.compile(entry["pattern"])
            except re.error as error:
                errors.append(
                    f"$.{collection}[{index}].pattern: invalid regular expression: {error}"
                )

    return errors


def main() -> int:
    try:
        document = load_json(RULES_PATH)
        schema = load_json(SCHEMA_PATH)
        errors = validate_document(document, schema)
    except (json.JSONDecodeError, OSError) as error:
        print(f"rules validation failed: {error}", file=sys.stderr)
        return 1

    if errors:
        print("rules validation failed:", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return 1

    print(f"validated {RULES_PATH.relative_to(ROOT)} against {SCHEMA_PATH.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
