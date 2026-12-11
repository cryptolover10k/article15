#!/usr/bin/env python3
"""Find the reply's cover letter and output its text (spec section 4.1,
step 5).

The Article 15 signal rules live in TypeScript
(lib/checks/reply-signals.ts); this script only finds and reads the
files — it never judges them. The cover text is the reply itself (a few
kilobytes); it is never logged server-side (spec section 7).

Usage: python3 reply_scan.py <export_root>
Prints: {"coverFiles": [{"path", "text"}]} (text capped at 20 KB each,
at most 5 files).
"""

import json
import os
import sys

COVER_NAMES = {"readme.txt", "readme.md", "readme", "cover.txt", "cover.md"}


def main(root):
    found = []
    for dirpath, _dirnames, filenames in os.walk(root):
        for name in sorted(filenames):
            lower = name.lower()
            if lower in COVER_NAMES or lower.startswith("readme"):
                found.append(os.path.join(dirpath, name))
    found.sort()
    cover = []
    for path in found[:5]:
        try:
            with open(path, encoding="utf-8", errors="replace") as f:
                cover.append(
                    {"path": os.path.relpath(path, root), "text": f.read(20_000)}
                )
        except OSError:
            continue
    print(json.dumps({"coverFiles": cover}))


if __name__ == "__main__":
    main(sys.argv[1])
