#!/usr/bin/env python3
"""Last-resort sniffer for unknown binary files (spec section 4.4 fallback).

Used ONLY when the agent loop is unavailable (no API key) or declined
to write a parser — the agent-written parser is the real path (spec
section 4.3). This fallback is logged as such and never emits an
agent_parser event, so a live agent run is never faked.

Usage: python3 unknown_sniffer.py <file>
Prints: {"format": "...", "count": N, "labels": [...], "examples": [...]}.
"""

import json
import struct
import sys


def length_prefixed(data):
    """4-byte big-endian length + UTF-8 string, repeated (the Tunewave
    ads_targeting.dat format). Returns the labels, or None when the
    bytes do not fit the format exactly."""
    labels = []
    offset = 0
    while offset + 4 <= len(data):
        (length,) = struct.unpack_from(">I", data, offset)
        offset += 4
        if length == 0 or length > 10_000 or offset + length > len(data):
            return None
        try:
            label = data[offset : offset + length].decode("utf-8")
        except UnicodeDecodeError:
            return None
        if not label or not label.isprintable():
            return None
        labels.append(label)
        offset += length
    if offset != len(data) or not labels:
        return None
    return labels


def main(path):
    with open(path, "rb") as f:
        data = f.read()
    labels = length_prefixed(data)
    if labels is not None:
        print(
            json.dumps(
                {
                    "format": "length-prefixed UTF-8 strings (4-byte big-endian length)",
                    "count": len(labels),
                    "labels": labels,
                    "examples": labels[:3],
                }
            )
        )
        return
    # Newline-delimited UTF-8 strings.
    try:
        text = data.decode("utf-8")
        lines = [line for line in text.splitlines() if line.strip()]
        if lines and all(line.isprintable() for line in lines):
            print(
                json.dumps(
                    {
                        "format": "newline-delimited UTF-8 strings",
                        "count": len(lines),
                        "labels": lines,
                        "examples": lines[:3],
                    }
                )
            )
            return
    except UnicodeDecodeError:
        pass
    print(json.dumps({"format": "unknown", "count": 0, "labels": [], "examples": []}))


if __name__ == "__main__":
    main(sys.argv[1])
