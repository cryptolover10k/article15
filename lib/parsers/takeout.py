#!/usr/bin/env python3
"""Built-in parser: Google Takeout exports (spec section 4.4).

Detects a Takeout/ root with product folders and counts the files per
product. A product folder with no readable files is skipped. Counts are
file counts (not record counts) — the holding label says so honestly.

Usage: python3 takeout.py <export_root>
Prints one JSON object: {"holdings": [...], "notes": [...]}.
"""

import json
import os
import sys


def main(root):
    holdings = []
    notes = []
    rel = lambda p: os.path.relpath(p, root)  # noqa: E731

    takeout_roots = []
    for dirpath, dirnames, _filenames in os.walk(root):
        if "Takeout" in dirnames:
            takeout_roots.append(os.path.join(dirpath, "Takeout"))
    takeout_roots.sort()

    for takeout in takeout_roots:
        try:
            products = sorted(
                name
                for name in os.listdir(takeout)
                if os.path.isdir(os.path.join(takeout, name))
            )
        except OSError:
            continue
        for product in products:
            product_dir = os.path.join(takeout, product)
            files = []
            for dirpath, dirnames, filenames in os.walk(product_dir):
                dirnames.sort()
                for name in sorted(filenames):
                    files.append(os.path.join(dirpath, name))
            if not files:
                continue
            examples = [os.path.basename(p) for p in files[:3]]
            holdings.append(
                {
                    "label": f"files in Google {product}",
                    "count": len(files),
                    "files": [rel(product_dir)],
                    "examples": examples,
                    "parsedBy": "takeout.py",
                }
            )

    print(json.dumps({"holdings": holdings, "notes": notes}))


if __name__ == "__main__":
    main(sys.argv[1])
