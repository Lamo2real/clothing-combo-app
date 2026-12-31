"""One JSON object per line. Only ids of requests, route patterns, counts and outcomes.

Fields whose names suggest personal data or credentials are dropped, so a careless call cannot leak a token,
an email, a user id or a presigned URL.
"""

from __future__ import annotations

import json
import re
import sys
from datetime import UTC, datetime

LogValue = str | int | float | bool | None

_BANNED = re.compile(
    r"body|content|text|secret|token|password|authorization|cookie|url|email|photo|sub$|user|claims|key$",
    re.IGNORECASE,
)


def log(level: str, event: str, **fields: LogValue) -> None:
    line: dict[str, LogValue] = {"level": level, "event": event, "ts": datetime.now(UTC).isoformat()}
    for name, value in fields.items():
        if not _BANNED.search(name):
            line[name] = value[:300] if isinstance(value, str) else value
    print(json.dumps(line, default=str), file=sys.stdout, flush=True)
