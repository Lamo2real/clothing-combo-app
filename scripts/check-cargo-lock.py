#!/usr/bin/env python3
"""Fails when Cargo.lock names a crate that the committed one did not: Cargo may drop entries, never add or move one.
Usage: check-cargo-lock.py COMMITTED RESOLVED"""

import re
import sys


def packages(path):
    with open(path, encoding="utf-8") as file:
        blocks = file.read().split("[[package]]")[1:]
    found = set()
    for block in blocks:
        fields = dict(re.findall(r'^(name|version|source|checksum) = "([^"]*)"', block, re.MULTILINE))
        found.add(tuple(fields.get(key, "") for key in ("name", "version", "source", "checksum")))
    return found


def main():
    committed, resolved = packages(sys.argv[1]), packages(sys.argv[2])
    if not committed or not resolved:
        sys.exit("check-cargo-lock: a lock file has no packages")
    new = sorted(resolved - committed)
    for name, version, *_ in new:
        print(f"::error::Cargo.lock would add {name} {version}, which the committed lock does not pin.")
    if new:
        sys.exit(1)
    print(f"Cargo.lock: {len(resolved)} crates, all pinned by the committed file ({len(committed - resolved)} unused).")


if __name__ == "__main__":
    main()
