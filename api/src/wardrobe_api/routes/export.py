"""Ask for a copy of everything, and fetch it when it is ready. One export a day."""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta
from typing import Any

from .. import account, db, keys, limits
from ..clients import Clients
from ..config import load_config
from ..errors import busy, limit_reached, not_found
from ..http import Request, Response, ok, route
from ..log import log

LINK_EXPIRES_S = 15 * 60
KEPT = timedelta(days=1)  # the bucket deletes export/ after a day
# Longer than the account function and its two retries take.
GIVE_UP = timedelta(hours=1)
_ID = re.compile(r"[0-9a-f]{32}")


def _status(clients: Clients, item: db.Item) -> str:
    stuck = item["status"] == "working" and clients.now() - datetime.fromisoformat(item["startedAt"]) > GIVE_UP
    return "failed" if stuck else str(item["status"])


def _job(clients: Clients, sub: str, item: db.Item) -> dict[str, Any]:
    out: dict[str, Any] = {"id": item["id"], "status": _status(clients, item)}
    if out["status"] == "ready":
        out["url"] = clients.s3.generate_presigned_url(
            "get_object",
            Params={
                "Bucket": clients.env["MEDIA_BUCKET"],
                "Key": keys.export_key(sub, item["id"], account.EXPORT_NAME),
                "ResponseContentDisposition": f'attachment; filename="{account.EXPORT_NAME}"',
            },
            ExpiresIn=LINK_EXPIRES_S,
        )
    return out


def _todays(store: db.Store, sub: str) -> db.Item | None:
    pk = keys.user_pk(sub)
    usage = store.get(pk, keys.usage_sk(limits.day_of(store.now()))) or {}
    return store.get(pk, keys.export_sk(usage["exportId"])) if "exportId" in usage else None


def _working(store: db.Store, sub: str, export_id: str) -> db.Item:
    now = store.now()
    item = {
        "pk": keys.user_pk(sub),
        "sk": keys.export_sk(export_id),
        "id": export_id,
        "status": "working",
        "startedAt": db.iso(now),
        "ttl": int((now + 2 * KEPT).timestamp()),
    }
    store.put(item)
    return item


@route("POST", "/v1/export")
def start_export(clients: Clients, request: Request) -> Response:
    store, sub = clients.store, request.user_id
    found = _todays(store, sub)
    if found and _status(clients, found) != "failed":
        return ok(_job(clients, sub, found))  # asked twice: the same export
    if found:
        item = _working(store, sub, found["id"])  # a failed one starts over without using another export
    else:
        if not limits.reserve_export(store, sub, load_config(store).limits):
            raise limit_reached("You can export once a day. Try again tomorrow.")
        item = _working(store, sub, uuid.uuid4().hex)
        store.update(keys.user_pk(sub), keys.usage_sk(limits.day_of(store.now())), {"exportId": item["id"]})
    job = {"job": "export", "userId": sub, "username": str(request.claims.get("username") or sub)}
    try:
        account.start(clients, {**job, "exportId": item["id"]})
    except Exception as e:
        log("warning", "export.not_started", error=type(e).__name__, requestId=request.request_id)
        store.update(item["pk"], item["sk"], {"status": "failed"})
        raise busy("The export did not start. Try again in a moment.") from None
    return ok(_job(clients, sub, item))


@route("GET", "/v1/export/{id}")
def get_export(clients: Clients, request: Request) -> Response:
    sub, export_id = request.user_id, request.params["id"]
    if not _ID.fullmatch(export_id):
        raise not_found()
    item = clients.store.get(keys.user_pk(sub), keys.export_sk(export_id))
    if item is None:
        raise not_found()
    if item["status"] == "ready" and clients.now() - datetime.fromisoformat(item["readyAt"]) >= KEPT:
        raise not_found("That export has expired. Make a new one.")
    return ok(_job(clients, sub, item))
