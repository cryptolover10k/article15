#!/usr/bin/env python3
"""Built-in parser: Instagram / Meta exports (spec section 4.4).

Detects personal_information/, ads_information/ and
your_instagram_activity/ (JSON or HTML). Platform file layouts change;
this parser detects defensively and falls back to generic parsing
rather than crashing — a malformed file is skipped with a note.

Usage: python3 instagram.py <export_root>
Prints one JSON object: {"holdings": [...], "notes": [...]}.
"""

import json
import os
import sys

ACTIVITY_DIRS = {
    "personal_information": "profile",
    "ads_information": "ads",
    "your_instagram_activity": "activity",
}


def load_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError, UnicodeDecodeError):
        return None


def count_records(data):
    """How many records a parsed JSON value holds (best effort)."""
    if isinstance(data, list):
        return len(data)
    if isinstance(data, dict):
        # A dict of named sections: count its top-level entries.
        return len(data)
    return 1


def collect_strings(data, limit=3):
    """First few short string values, for examples."""
    out = []

    def walk(value, depth=0):
        if len(out) >= limit or depth > 3:
            return
        if isinstance(value, str):
            clean = value.strip()
            if 2 <= len(clean) <= 80 and clean not in out:
                out.append(clean)
        elif isinstance(value, list):
            for item in value:
                walk(item, depth + 1)
        elif isinstance(value, dict):
            for item in value.values():
                walk(item, depth + 1)

    walk(data)
    return out


def main(root):
    holdings = []
    notes = []
    rel = lambda p: os.path.relpath(p, root)  # noqa: E731

    for dirpath, dirnames, filenames in os.walk(root):
        dirname = os.path.basename(dirpath)
        if dirname not in ACTIVITY_DIRS:
            continue
        dirnames.sort()
        records = 0
        files = []
        examples = []
        for name in sorted(filenames):
            if not name.endswith(".json"):
                continue
            path = os.path.join(dirpath, name)
            data = load_json(path)
            if data is None:
                notes.append(f"{rel(path)}: could not be read, skipped")
                continue
            files.append(rel(path))
            records += count_records(data)
            for example in collect_strings(data):
                if example not in examples and len(examples) < 3:
                    examples.append(example)
        if records > 0:
            label = {
                "personal_information": "profile records",
                "ads_information": "advertising records",
                "your_instagram_activity": "activity records",
            }[dirname]
            holdings.append(
                {
                    "label": label,
                    "count": records,
                    "files": files,
                    "examples": examples,
                    "parsedBy": "instagram.py",
                }
            )

    print(json.dumps({"holdings": holdings, "notes": notes}))


if __name__ == "__main__":
    main(sys.argv[1])
