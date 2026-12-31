"""The ``tag`` function: SQS ``{"userId", "garmentId"}`` to the taxonomy fields and status ``review``
(docs/CONTRACTS.md section 4.1).

One worker at a time claims a garment before the model is called. An answer is written only if the garment still waits
for tags and still has the same photos. Every failure ends in ``review`` or ``failed`` with a plain problem.
"""

from __future__ import annotations

import json
from typing import Any

from botocore.exceptions import ClientError

from . import clients as clients_mod
from . import db, models
from .clients import Clients
from .config import load_config
from .errors import ApiError
from .log import log
from .tagging import request, steps
from .tagging.palette import colour_name

# Longer than the function's 150 s timeout, shorter than the queue's visibility timeout.
LEASE_S = 180
# Errors that may pass on their own. Anything else Bedrock or S3 answers will answer the same way again.
TRANSIENT = frozenset(
    {
        "ThrottlingException", "ServiceUnavailableException", "InternalServerException", "InternalServerError",
        "ModelTimeoutException", "ModelNotReadyException", "ModelErrorException", "ServiceQuotaExceededException",
        "SlowDown", "InternalError",
    }
)  # fmt: skip

PAUSED = "Tagging is paused. Try again later."
GAVE_UP = "We could not tag this item. Try again."
NOT_WORKING = "Tagging did not work. Try again later."
UNREADABLE = "We could not read the tags. Try again."
REFUSED = "We could not tag this one. Add the details yourself."
NOT_CLOTHING = "This does not look like clothing. Check it or delete it."
UNSURE = "We are not sure about this one. Check the details."


def _ready(item: db.Item) -> bool:
    """Waiting for tags, with every photo cut out."""
    sides = item.get("sides") or {}
    return item["status"] == "processing" and bool(sides) and all(e.get("done") for e in sides.values())


def _photos_mark(item: db.Item) -> str:
    """Changes when a photo is added or replaced."""
    return "+".join(sorted(e["uploadId"] for e in item["sides"].values()))


def _fail(store: db.Store, sub: str, garment_id: str, problem: str) -> None:
    def change(item: db.Item) -> db.Item | None:
        if item["status"] != "processing":
            return None
        return {"status": "failed", "problem": problem, "tagWork": None}

    db.mutate_garment(store, sub, garment_id, change)


def _claim(clients: Clients, sub: str, garment_id: str) -> tuple[db.Item | None, bool]:
    """(the claimed item or None, whether it has been tried too often)."""
    claimed = exhausted = False

    def change(item: db.Item) -> db.Item | None:
        nonlocal claimed, exhausted
        claimed = exhausted = False
        if not _ready(item):
            return None
        work = item.get("tagWork") or {}
        mark = _photos_mark(item)
        if work.get("for") != mark:
            work = {}
        now = int(clients.now().timestamp())
        if work.get("until", 0) > now:
            return None
        if work.get("tries", 0) >= steps.MAX_TRIES:
            exhausted = True
            return None
        claimed = True
        return {"tagWork": {"for": mark, "until": now + LEASE_S, "tries": work.get("tries", 0) + 1}}

    item = db.mutate_garment(clients.store, sub, garment_id, change)
    return (item if claimed else None), exhausted


def _freed(item: db.Item, mark: str) -> db.Item | None:
    """The change that ends this claim and keeps its count of tries; None when the claim is another one."""
    work = item.get("tagWork") or {}
    return {"tagWork": {**work, "until": 0}} if work.get("for") == mark else None


def _release(store: db.Store, sub: str, garment_id: str, mark: str) -> None:
    db.mutate_garment(store, sub, garment_id, lambda item: _freed(item, mark))


def _ask(clients: Clients, item: db.Item) -> str | dict[str, Any]:
    """The answer, or the problem to show when there is none."""
    sides = item["sides"]
    chosen = [s for s in models.PHOTO_SIDES if s in sides][:2]  # front and back when there are both
    photos = []
    for side in chosen:
        found = clients.s3.get_object(Bucket=clients.env["MEDIA_BUCKET"], Key=sides[side]["tagImage"])
        photos.append((side, found["Body"].read()))
    arguments = request.build(clients.env["TAG_MODEL_ID"], photos)
    for _ in range(2):  # one more go at a cut-off or malformed answer, then give up
        response = clients.bedrock.converse(**arguments)
        if response.get("stopReason") in request.REFUSALS:
            log("info", "tag.refused")
            return REFUSED
        answer = request.parse(response)
        if answer is not None:
            usage = response.get("usage") or {}
            log("info", "tag.answered", unitsIn=usage.get("inputTokens"), unitsOut=usage.get("outputTokens"))
            return answer
        log("warning", "tag.unreadable", stopReason=str(response.get("stopReason")))
    return UNREADABLE


def _changes(item: db.Item, answer: dict[str, Any]) -> db.Item:
    """What an accepted answer writes: nothing the user edited or gave."""
    if not answer["isGarment"]:
        return {"status": "review", "problem": NOT_CLOTHING}
    tags = {name: answer[name] for name in ("slot", "sub", "fit", "pattern", "texture", "formality", "warmth")}
    tags["scale"] = None if answer["pattern"] == "solid" or answer["scale"] == "none" else answer["scale"]
    mismatch = models.TAXONOMY[answer["sub"]][0] != answer["slot"]
    locked = set(item.get("edited") or []) | set(item.get("given") or [])
    allowed = models.unlocked_tags(item, {**tags, "name": ""})
    # No usable type: the answer contradicts itself, or names a type outside the slot the user chose.
    untyped = "sub" not in locked and "sub" not in allowed
    if "name" in allowed:
        if untyped:
            del allowed["name"]  # the type is unknown, so keep the old name
        else:
            kind = str(allowed.get("sub") or item["sub"])
            name = f"{colour_name(item['hex'], kind)} {kind}"
            allowed["name"] = name[0].upper() + name[1:]
    unsure = answer["confidence"] == "low" or untyped or (mismatch and "sub" not in locked)
    return {**allowed, "status": "review", "problem": UNSURE if unsure else None}


def _finish(store: db.Store, sub: str, garment_id: str, mark: str, outcome: str | dict[str, Any]) -> None:
    def change(item: db.Item) -> db.Item | None:
        if not _ready(item) or _photos_mark(item) != mark:
            # Deleted photos, new photos or an earlier answer: this one is out of date. The claim ends too, or a
            # message for the same photos (a replacement that was cancelled) would be dropped while it still ran.
            return _freed(item, mark)
        if isinstance(outcome, dict):
            return {**_changes(item, outcome), "tagWork": None}
        status = "review" if outcome == REFUSED else "failed"
        return {"status": status, "problem": outcome, "tagWork": None}

    db.mutate_garment(store, sub, garment_id, change)


def _tag(clients: Clients, sub: str, garment_id: str) -> None:
    store = clients.store
    item = db.get_garment(store, sub, garment_id)
    if item is None or db.is_deleting(store, sub) or not _ready(item):
        return
    if not load_config(store).switches.tag:
        _fail(store, sub, garment_id, PAUSED)
        return
    claimed, exhausted = _claim(clients, sub, garment_id)
    if exhausted:
        _fail(store, sub, garment_id, GAVE_UP)
    if claimed is None:
        return
    mark = _photos_mark(claimed)
    try:
        outcome = _ask(clients, claimed)
    except ClientError as e:
        if db.error_code(e) in TRANSIENT:
            _release(store, sub, garment_id, mark)
            raise
        log("error", "tag.rejected", code=db.error_code(e))
        outcome = NOT_WORKING
    except Exception:
        _release(store, sub, garment_id, mark)
        raise
    if not db.is_deleting(store, sub):
        _finish(store, sub, garment_id, mark, outcome)


def _message(body: str) -> tuple[str, str]:
    data = json.loads(body)
    sub, garment_id = data["userId"], data["garmentId"]
    if not isinstance(sub, str) or not isinstance(garment_id, str):
        raise ValueError("not a tag message")
    return sub, garment_id


def run(event: dict[str, Any], clients: Clients) -> dict[str, Any]:
    def work(body: str) -> None:
        try:
            _tag(clients, *_message(body))
        except ApiError as e:
            if e.status != 404:  # deleted while we worked
                raise

    def give_up(body: str) -> None:
        sub, garment_id = _message(body)
        item = db.get_garment(clients.store, sub, garment_id)
        if item is not None and _ready(item):
            _fail(clients.store, sub, garment_id, GAVE_UP)

    return steps.consume(event, work, give_up)


def handler(event: dict[str, Any], context: object = None) -> dict[str, Any]:
    return run(event, clients_mod.default())
