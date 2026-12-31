"""Shared by the cut-out and tagging steps: partial batch failures and a bounded number of tries.

The cut-out container imports this too.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import Any

from ..db import error_code
from ..log import log

# Paid attempts per photo or garment. One less than the queues' maxReceiveCount, so the last delivery of a message whose
# worker keeps dying (out of memory, timeout) marks the item failed instead of paying again.
MAX_TRIES = 2
# maxReceiveCount of both queues (infra/modules/pipeline).
MAX_RECEIVES = 3


def consume(event: Mapping[str, Any], work: Callable[[str], None], give_up: Callable[[str], None]) -> dict[str, Any]:
    """Run ``work`` on each message body. A message that fails goes back to the queue on its own; on its last delivery
    ``give_up`` first marks the item, and the message still goes to the dead-letter queue, which raises the alarm."""
    failures = []
    for record in event.get("Records") or []:
        try:
            work(record["body"])
        except Exception as e:
            log("error", "step.failed", error=type(e).__name__, code=error_code(e), messageId=record["messageId"])
            if int((record.get("attributes") or {}).get("ApproximateReceiveCount", 1)) >= MAX_RECEIVES:
                try:
                    give_up(record["body"])
                except Exception as again:
                    log("error", "step.give_up_failed", error=type(again).__name__, messageId=record["messageId"])
            failures.append({"itemIdentifier": record["messageId"]})
    return {"batchItemFailures": failures}
