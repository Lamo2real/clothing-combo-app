"""Liked or disliked outfits, and saved ones, one item per outfit key."""

from __future__ import annotations

from .. import db, keys, models
from ..clients import Clients
from ..errors import not_found
from ..http import Request, Response, no_content, ok, route


def require_pieces(clients: Clients, sub: str, ids: list[str]) -> None:
    """Every id is a live garment of this user, otherwise 404 (someone else's id looks like a missing one)."""
    pk = keys.user_pk(sub)
    found = clients.store.batch_get([(pk, keys.garment_sk(i)) for i in ids])
    if sum(1 for item in found if not item.get("deletedAt")) != len(ids):
        raise not_found()


@route("GET", "/v1/outfits/marks")
def get_marks(clients: Clients, request: Request) -> Response:
    items = clients.store.query(keys.user_pk(request.user_id), prefix=keys.MARK_PREFIX)
    items.sort(key=lambda i: str(i["updatedAt"]), reverse=True)
    saved = sorted((i for i in items if i.get("saved")), key=lambda i: str(i["savedAt"]), reverse=True)
    return ok(
        {
            "liked": [i["key"] for i in items if i.get("opinion") == "liked"],
            "disliked": [i["key"] for i in items if i.get("opinion") == "disliked"],
            "saved": [i["outfit"] for i in saved],
        }
    )


@route("PUT", "/v1/outfits/marks/{key}")
def put_mark(clients: Clients, request: Request) -> Response:
    """One item per outfit holds both the opinion and the saved mark; only what was sent is written."""
    sub, key = request.user_id, request.params["key"]
    ids = models.outfit_key(key)
    changes, outfit = models.mark(request.json(), key)
    pk, sk = keys.user_pk(sub), keys.mark_sk(key)
    now = db.iso(clients.now())
    write: db.Item = {"key": key, "updatedAt": now}
    if "opinion" in changes:
        write["opinion"] = changes["opinion"]
    if "saved" in changes:
        saved = changes["saved"]
        write.update(saved=True if saved else None, savedAt=now if saved else None, outfit=outfit if saved else None)
    if changes.get("opinion") or changes.get("saved"):
        require_pieces(clients, sub, ids)
        item = clients.store.update(pk, sk, write)
    else:
        # A mark whose pieces were deleted since can still be cleared.
        item = clients.store.update(pk, sk, write, condition="attribute_exists(pk)")
        if item is None:
            require_pieces(clients, sub, ids)
    if item is not None and not item.get("opinion") and not item.get("saved"):
        clients.store.delete(
            pk,
            sk,
            condition="attribute_not_exists(#o) AND attribute_not_exists(#s)",
            names={"#o": "opinion", "#s": "saved"},
        )
    return no_content()
