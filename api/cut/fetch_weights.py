"""Image build only: download the pinned model file and keep it only if its SHA-256 is the expected one.

python fetch_weights.py <url> <sha256> <target>
"""

from __future__ import annotations

import hashlib
import re
import sys
import urllib.request
from pathlib import Path


def fetch(url: str, expected: str, target: Path) -> None:
    if not re.fullmatch(r"[0-9a-f]{64}", expected):
        raise SystemExit(
            "MODEL_SHA256 is not set. Pass --build-arg MODEL_SHA256=<sha256 of the model file>; "
            "see the top of api/cut/Dockerfile."
        )
    if not url.startswith(("https://", "file://")):
        raise SystemExit("MODEL_URL must start with https://")
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(".part")
    digest = hashlib.sha256()
    with urllib.request.urlopen(url, timeout=600) as response, partial.open("wb") as out:  # noqa: S310
        while chunk := response.read(1 << 20):
            digest.update(chunk)
            out.write(chunk)
    if digest.hexdigest() != expected:
        partial.unlink()
        raise SystemExit(f"The model file does not match MODEL_SHA256. It is {digest.hexdigest()}.")
    partial.rename(target)


if __name__ == "__main__":
    fetch(sys.argv[1], sys.argv[2], Path(sys.argv[3]))
