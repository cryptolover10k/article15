#!/usr/bin/env python3
"""Generic parser: per-file record counts by structure (spec section 4.4).

Fallback for files no platform parser claimed. JSON arrays count their
items, JSON objects count their top-level keys, CSVs count data rows,
SQLite files count rows per table, text files count lines. Anything it
cannot read is reported as unknown so the agent can write a parser.

Usage: python3 generic.py <file> [<file> ...]
Prints one JSON object: {"holdings": [...], "unknown": [...]}.
"""

import csv
import json
import os
import sqlite3
import sys


def parse_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError, UnicodeDecodeError):
        return None
    if isinstance(data, list):
        return len(data), "records"
    if isinstance(data, dict):
        return len(data), "entries"
    return 1, "record"


def parse_csv(path):
    try:
        with open(path, newline="", encoding="utf-8") as f:
            rows = list(csv.reader(f))
    except (OSError, csv.Error, UnicodeDecodeError):
        return None
    if not rows:
        return 0, "rows"
    return max(0, len(rows) - 1), "rows"


def parse_sqlite(path):
    try:
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        tables = [
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        ]
        total = 0
        for table in tables:
            total += conn.execute(
                f'SELECT COUNT(*) FROM "{table}"'  # table names come from sqlite_master, not the file
            ).fetchone()[0]
        conn.close()
        return total, "rows"
    except sqlite3.Error:
        return None


def parse_text(path):
    try:
        with open(path, encoding="utf-8", errors="strict") as f:
            return sum(1 for _ in f), "lines"
    except (OSError, UnicodeDecodeError):
        return None


def main(paths):
    holdings = []
    unknown = []
    for path in paths:
        name = os.path.basename(path)
        ext = os.path.splitext(name)[1].lower()
        result = None
        if ext == ".json":
            result = parse_json(path)
        elif ext == ".csv":
            result = parse_csv(path)
        elif ext in (".sqlite", ".db"):
            result = parse_sqlite(path)
        elif ext in (".txt", ".md", ".html", ".htm"):
            result = parse_text(path)
        if result is None:
            unknown.append({"path": path, "reason": "unreadable by the generic parser"})
            continue
        count, unit = result
        holdings.append(
            {
                "label": f"{unit} in {name}",
                "count": count,
                "files": [path],
                "examples": [],
                "parsedBy": "generic.py",
            }
        )
    print(json.dumps({"holdings": holdings, "unknown": unknown}))


if __name__ == "__main__":
    main(sys.argv[1:])
