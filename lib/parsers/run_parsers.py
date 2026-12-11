#!/usr/bin/env python3
"""Dispatcher: run the built-in parsers over an export (spec section 4.4).

Usage: python3 run_parsers.py <export_root> <output_json>
Writes: {"holdings": [...], "unknownFiles": [{"path", "size", "reason"}],
         "notes": [...]}.
Paths in the output are relative to the export root (the same paths the
inventory uses).

Order: Spotify-shaped files first, then Instagram, then Takeout, then
the generic parser for anything still unclaimed. Files no parser could
read are listed as unknownFiles so the agent loop can write a parser
for them (spec section 4.3).
"""

import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))

# Monthly history shards are the same listening history in monthly
# files; the headline count uses the canonical StreamingHistory file,
# so the generic parser must not turn each shard into its own holding.
SKIP_DIRS = {"history"}
# Cover letters are read by reply_scan.py, not counted as data.
COVER_NAMES = {"readme.txt", "readme.md", "readme", "cover.txt", "cover.md"}
GENERIC_EXTS = {".json", ".csv", ".sqlite", ".db", ".txt", ".md", ".html", ".htm"}


def run_parser(name, root):
    proc = subprocess.run(
        [sys.executable, os.path.join(HERE, name), root],
        capture_output=True,
        text=True,
        timeout=120,
    )
    if proc.returncode != 0:
        return {"holdings": [], "notes": [f"{name} failed: {proc.stderr.strip()[:200]}"]}
    try:
        return json.loads(proc.stdout)
    except ValueError:
        return {"holdings": [], "notes": [f"{name} printed unparseable output"]}


def is_binary(path):
    try:
        with open(path, "rb") as f:
            sample = f.read(512)
        return b"\x00" in sample
    except OSError:
        return True


def main(root, out_path):
    holdings = []
    notes = []
    for name in ("spotify.py", "instagram.py", "takeout.py"):
        result = run_parser(name, root)
        holdings.extend(result.get("holdings", []))
        notes.extend(result.get("notes", []))

    claimed = set()
    for holding in holdings:
        claimed.update(holding.get("files", []))

    generic_files = []
    unknown_files = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames.sort()
        for name in sorted(filenames):
            path = os.path.join(dirpath, name)
            rel = os.path.relpath(path, root)
            if rel in claimed:
                continue
            if any(part in SKIP_DIRS for part in rel.split(os.sep)):
                continue
            if name.lower() in COVER_NAMES or name.lower().startswith("readme"):
                continue
            ext = os.path.splitext(name)[1].lower()
            if ext in GENERIC_EXTS:
                generic_files.append((path, rel))
            elif is_binary(path):
                unknown_files.append(
                    {
                        "path": rel,
                        "size": os.path.getsize(path),
                        "reason": "unknown binary format",
                    }
                )
            else:
                generic_files.append((path, rel))

    if generic_files:
        proc = subprocess.run(
            [sys.executable, os.path.join(HERE, "generic.py")]
            + [p for p, _ in generic_files],
            capture_output=True,
            text=True,
            timeout=120,
        )
        try:
            result = json.loads(proc.stdout)
        except ValueError:
            result = {"holdings": [], "unknown": []}
        for holding in result.get("holdings", []):
            # generic.py reports absolute paths; rewrite to export-relative.
            holding["files"] = [
                os.path.relpath(f, root) for f in holding.get("files", [])
            ]
            holdings.append(holding)
        for item in result.get("unknown", []):
            rel = os.path.relpath(item["path"], root)
            unknown_files.append(
                {"path": rel, "size": os.path.getsize(item["path"]), "reason": item["reason"]}
            )

    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(
            {"holdings": holdings, "unknownFiles": unknown_files, "notes": notes},
            f,
        )
    print(f"{len(holdings)} holdings, {len(unknown_files)} unknown files")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
