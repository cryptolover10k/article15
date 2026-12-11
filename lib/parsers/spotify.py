#!/usr/bin/env python3
"""Built-in parser: Spotify-shaped exports (spec section 4.4).

Tunewave's seed export reuses Spotify's file shapes (StreamingHistory,
SearchQueries, Inferences, Playlists, Payments), so this parser also
covers the Tunewave seed. Defensive: a malformed file is skipped with a
note instead of crashing the run.

Usage: python3 spotify.py <export_root>
Prints one JSON object: {"holdings": [...], "notes": [...]}.
Each holding: {"label", "count", "files", "examples", "parsedBy"}.
"""

import csv
import json
import os
import sys


def load_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError, UnicodeDecodeError):
        return None


def find_by_basename(root, predicate):
    found = []
    for dirpath, _dirnames, filenames in os.walk(root):
        for name in sorted(filenames):
            if predicate(name):
                found.append(os.path.join(dirpath, name))
    found.sort()
    return found


def first_examples(items, key, limit=3):
    out = []
    for item in items:
        if not isinstance(item, dict):
            continue
        value = item.get(key)
        if isinstance(value, str) and value and value not in out:
            out.append(value)
        if len(out) >= limit:
            break
    return out


def main(root):
    holdings = []
    notes = []
    rel = lambda p: os.path.relpath(p, root)  # noqa: E731

    # Listening history: the canonical StreamingHistory files only.
    # Monthly history shards (history/shard-*.json) are the same data in
    # monthly files; the headline count uses the canonical file so the
    # report matches the export's own summary (spec section 8).
    history_files = find_by_basename(
        root, lambda n: n.startswith("StreamingHistory") and n.endswith(".json")
    )
    plays = []
    for path in history_files:
        data = load_json(path)
        if isinstance(data, list):
            plays.extend(data)
        elif data is not None:
            notes.append(f"{rel(path)}: expected a JSON list, skipped")
    if plays:
        examples = []
        for play in plays:
            track = play.get("master_metadata_track_name")
            artist = play.get("master_metadata_album_artist_name")
            if isinstance(track, str) and track:
                label = f"{track} — {artist}" if isinstance(artist, str) and artist else track
                if label not in examples:
                    examples.append(label)
            if len(examples) >= 3:
                break
        holdings.append(
            {
                "label": "plays in your listening history",
                "count": len(plays),
                "files": [rel(p) for p in history_files],
                "examples": examples,
                "parsedBy": "spotify.py",
            }
        )

    # Searches.
    search_files = find_by_basename(root, lambda n: n == "SearchQueries.json")
    searches = []
    for path in search_files:
        data = load_json(path)
        if isinstance(data, list):
            searches.extend(data)
        elif data is not None:
            notes.append(f"{rel(path)}: expected a JSON list, skipped")
    if searches:
        holdings.append(
            {
                "label": "searches",
                "count": len(searches),
                "files": [rel(p) for p in search_files],
                "examples": first_examples(searches, "query"),
                "parsedBy": "spotify.py",
            }
        )

    # Taste profile (inferences).
    inference_files = find_by_basename(root, lambda n: n == "Inferences.json")
    traits = []
    for path in inference_files:
        data = load_json(path)
        if isinstance(data, dict) and isinstance(data.get("inferences"), list):
            traits.extend(data["inferences"])
        elif isinstance(data, list):
            traits.extend(data)
        elif data is not None:
            notes.append(f"{rel(path)}: unexpected shape, skipped")
    if traits:
        holdings.append(
            {
                "label": "traits in your taste profile",
                "count": len(traits),
                "files": [rel(p) for p in inference_files],
                "examples": first_examples(traits, "trait"),
                "parsedBy": "spotify.py",
            }
        )

    # Playlists.
    playlist_files = find_by_basename(root, lambda n: n == "Playlists.json")
    playlists = []
    for path in playlist_files:
        data = load_json(path)
        if isinstance(data, dict) and isinstance(data.get("playlists"), list):
            playlists.extend(data["playlists"])
        elif isinstance(data, list):
            playlists.extend(data)
        elif data is not None:
            notes.append(f"{rel(path)}: unexpected shape, skipped")
    if playlists:
        holdings.append(
            {
                "label": "playlists",
                "count": len(playlists),
                "files": [rel(p) for p in playlist_files],
                "examples": first_examples(playlists, "name"),
                "parsedBy": "spotify.py",
            }
        )

    # Payment receipts (CSV with a header row).
    payment_files = find_by_basename(root, lambda n: n == "Payments.csv")
    payments = []
    for path in payment_files:
        try:
            with open(path, newline="", encoding="utf-8") as f:
                rows = list(csv.DictReader(f))
            payments.extend(rows)
        except (OSError, csv.Error, UnicodeDecodeError):
            notes.append(f"{rel(path)}: could not be read, skipped")
    if payments:
        holdings.append(
            {
                "label": "payment receipts",
                "count": len(payments),
                "files": [rel(p) for p in payment_files],
                "examples": first_examples(payments, "description"),
                "parsedBy": "spotify.py",
            }
        )

    print(json.dumps({"holdings": holdings, "notes": notes}))


if __name__ == "__main__":
    main(sys.argv[1])
