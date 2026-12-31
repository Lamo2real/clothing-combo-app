"""Registering photos, syncing, correcting, baking, retrying and deleting garments."""

from __future__ import annotations

import base64
import binascii
import re
import secrets
from datetime import timedelta
from typing import Any

from .. import config, db, keys, limits, media, models, queues
from ..clients import Clients
from ..config import Config, load_config
from ..errors import ApiError, bad_request, busy, conflict, limit_reached, not_found, paused
from ..http import Request, Response, no_content, ok, route
from ..log import log

DUPLICATE_MESSAGE = "You have already added this photo."
ID_USED_MESSAGE = "This item was already added with different photos."
FULL_MESSAGE = "Your wardrobe is full ({} items). Delete one to add another."
STALE_MESSAGE = "This item changed on another device. Check it and save again."
NOT_READY_MESSAGE = "This item is not ready for that yet."
NOT_STARTED_MESSAGE = "It did not start. Try again."
# Longer than an upload link lives (config.UPLOAD_EXPIRES_S): after this a missing photo may be given up.
WAIT_S = 900


def _garment_id(request: Request) -> str:
    return models.ulid(request.params["id"])


def _new_id() -> str:
    return secrets.token_hex(12)


def _today(store: db.Store) -> str:
    return limits.day_of(store.now())


def _side_entry(side: models.Side, day: str) -> dict[str, Any]:
    """What the item remembers per photo. The cut-out step sets ``done`` and ignores events for another uploadId.

    The caller reserves the photo in the same transaction that stores this."""
    return {
        "uploadId": _new_id(),
        "sha256": side.sha256,
        "bytes": side.bytes,
        "contentType": side.content_type,
        "done": False,
        "paid": 1,  # model runs reserved and not yet used; the cut step spends one before each run
        "paidDay": day,  # a reservation is good on the day it was counted, so that the daily limits hold
    }


def _stuck(entry: dict[str, Any]) -> bool:
    """A photo that failed: no reservation left and no run under way. Only a new reservation starts it."""
    return not (entry.get("done") or entry.get("paid") or entry.get("tries"))


def _unspent(entry: dict[str, Any], day: str) -> bool:
    """Its reservation was made on ``day`` and never used: no model run was started for it."""
    return bool(not entry.get("done") and entry.get("paid") and not entry.get("tries") and entry.get("paidDay") == day)


def _spare(item: db.Item, day: str) -> int:
    """Reservations of this item's dropped photos that can still pay for a new one."""
    return int(item.get("spare", 0)) if item.get("spareDay") == day else 0


def _photos_mark(sides: dict[str, Any]) -> str:
    return "+".join(sorted(e["uploadId"] for e in sides.values()))


def _arrived(clients: Clients, sub: str, garment_id: str, side: str, entry: dict[str, Any]) -> bool:
    return media.exists(clients, keys.upload_key(sub, garment_id, side, entry["uploadId"]))


def _uploads(clients: Clients, sub: str, garment_id: str, item: db.Item, wanted: tuple[models.Side, ...]) -> list[Any]:
    out = []
    for side in wanted:
        entry = item["sides"][side.side]
        key = keys.upload_key(sub, garment_id, side.side, entry["uploadId"])
        post = media.presigned_post(clients, key, entry["contentType"], config.MAX_UPLOAD_BYTES)
        out.append({"side": side.side, "post": post})
    return out


def _hash_owner(clients: Clients, sub: str, sha256: str) -> str | None:
    item = clients.store.get(keys.user_pk(sub), keys.hash_sk(sha256))
    return None if item is None else str(item["garmentId"])


def _hash_deletes(clients: Clients, sub: str, hashes: set[str], garment_id: str) -> list[db.Item]:
    """Free the photos this item gives up. Only its own records: one may belong to another item by now."""
    return [
        clients.store.delete_action(keys.user_pk(sub), keys.hash_sk(h))
        for h in sorted(hashes)
        if _hash_owner(clients, sub, h) == garment_id
    ]


def _hash_put(clients: Clients, sub: str, sha256: str, garment_id: str) -> db.Item:
    return clients.store.put_action(
        {"pk": keys.user_pk(sub), "sk": keys.hash_sk(sha256), "garmentId": garment_id},
        condition="attribute_not_exists(pk)",
    )


# --- registering -----------------------------------------------------------------------------------------------------


def _failed(garment_id: str, code: str, message: str, duplicate_of: str | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {"id": garment_id, "ok": False, "code": code, "message": message}
    if duplicate_of:
        out["duplicateOf"] = duplicate_of
    return out


def _register_again(clients: Clients, sub: str, new: models.NewGarment, item: db.Item) -> dict[str, Any]:
    """The same id again: sign the same keys again, reserve nothing, create nothing."""
    stored = item.get("sides") or {}
    same = not item.get("deletedAt") and all(
        side.side in stored and stored[side.side]["sha256"] == side.sha256 for side in new.sides
    )
    if not same:
        return _failed(new.id, "invalid", ID_USED_MESSAGE)
    return {"id": new.id, "ok": True, "uploads": _uploads(clients, sub, new.id, item, new.sides)}


def _register(clients: Clients, sub: str, new: models.NewGarment, cfg: Config) -> dict[str, Any]:
    store = clients.store
    pk, sk = keys.user_pk(sub), keys.garment_sk(new.id)
    existing = store.get(pk, sk)
    if existing is not None:
        return _register_again(clients, sub, new, existing)
    for side in new.sides:
        owner = _hash_owner(clients, sub, side.sha256)
        if owner:
            return _failed(new.id, "duplicate", DUPLICATE_MESSAGE, owner)

    now = db.iso(store.now())
    item: db.Item = {
        **models.starting_piece(new.given),
        "pk": pk,
        "sk": sk,
        "id": new.id,
        "status": "queued",
        "unavailable": False,
        "favourite": False,
        "createdAt": now,
        "version": 1,
        "sides": {side.side: _side_entry(side, _today(store)) for side in new.sides},
        "given": sorted(models.given_names(new.given)),
        "retries": 0,
    }
    item = db.stamp_garment(store, sub, item)
    actions = [
        limits.garment_slot_action(store, sub, cfg.limits),
        *limits.photo_actions(store, sub, len(new.sides), cfg.limits),
        store.put_action(item, condition="attribute_not_exists(pk)"),
        *[_hash_put(clients, sub, side.sha256, new.id) for side in new.sides],
    ]
    try:
        store.transact(actions)
    except db.TransactionFailed as e:
        # Positions: 0 wardrobe slot, 1 the user's day, 2 everyone's day, 3 the garment, 4+ the photo hashes.
        if 3 in e.failed:
            winner = store.get(pk, sk)
            if winner is not None:
                return _register_again(clients, sub, new, winner)
        for position in sorted(e.failed):
            if position >= 4:
                owner = _hash_owner(clients, sub, new.sides[position - 4].sha256)
                return _failed(new.id, "duplicate", DUPLICATE_MESSAGE, owner)
        if 0 in e.failed:
            db.ensure_profile(store, sub)  # raises if the account is being deleted
            return _failed(new.id, "limit", FULL_MESSAGE.format(cfg.limits.garments_per_user))
        return _failed(new.id, "limit", limits.photo_message(min(e.failed) - 1, cfg.limits))
    return {"id": new.id, "ok": True, "uploads": _uploads(clients, sub, new.id, item, new.sides)}


@route("POST", "/v1/garments/batch")
def post_batch(clients: Clients, request: Request) -> Response:
    sub = request.user_id
    entries = models.batch(request.json())
    db.ensure_profile(clients.store, sub)
    cfg = load_config(clients.store)
    results = []
    for entry in entries:
        try:
            new = models.new_garment(entry)
        except ApiError as e:
            raw_id = entry.get("id") if isinstance(entry, dict) else None
            results.append(_failed(raw_id[:64] if isinstance(raw_id, str) else "", "invalid", e.message))
            continue
        results.append(_register(clients, sub, new, cfg))
    return ok({"results": results})


@route("POST", "/v1/garments/{id}/uploads")
def post_uploads(clients: Clients, request: Request) -> Response:
    """Sign a photo again, or add or replace a side. Only a changed photo is reserved and sends the item back
    to the start."""
    sub, garment_id, store = request.user_id, _garment_id(request), clients.store
    wanted = models.upload_request(request.json())
    for _ in range(4):
        item = db.require_garment(store, sub, garment_id)
        stored: dict[str, Any] = item.get("sides") or {}
        changed = []
        for s in wanted:
            old = stored.get(s.side)
            # The same photo counts as new when it was given up as never arrived: only a reservation runs it.
            if (
                old is None
                or old["sha256"] != s.sha256
                or (_stuck(old) and not _arrived(clients, sub, garment_id, s.side, old))
            ):
                changed.append(s)
        if not changed:
            return ok({"uploads": _uploads(clients, sub, garment_id, item, wanted)})
        after = {**stored}
        today = _today(store)
        unspent = _spare(item, today)
        for s in changed:
            after[s.side] = _side_entry(s, today)
            if old := stored.get(s.side):
                unspent += _unspent(old, today)  # the replaced upload can never run now, so its reservation moves on
                # What to go back to if the new photo is removed or never arrives.
                previous = old if old.get("done") else old.get("previous")
                if previous:
                    after[s.side]["previous"] = previous
        old_hashes = {e["sha256"] for e in stored.values()}
        new_hashes = [e["sha256"] for e in after.values()]
        if len(set(new_hashes)) != len(new_hashes):
            raise bad_request("Two sides have the same photo.")
        added = sorted(set(new_hashes) - old_hashes)
        if any(_hash_owner(clients, sub, h) not in {None, garment_id} for h in added):
            raise conflict(DUPLICATE_MESSAGE, code="duplicate")

        cfg = load_config(store)
        charged = max(len(changed) - unspent, 0)
        replaced = {**item, "sides": after, "spare": max(unspent - len(changed), 0), "spareDay": today}
        replaced.pop("pendingBake", None)
        if all(e.get("done") for e in stored.values()):
            # ``before`` is how the item stood with these photos. While they wait for tags, an older one is wrong.
            replaced.pop("before", None)
            if item["status"] in {"review", "ready", "failed"}:
                replaced["before"] = {
                    "status": item["status"],
                    "problem": item.get("problem") or "",
                    "mark": _photos_mark(stored),
                }
        new_sides = {s.side for s in changed}
        # Another photo that failed gets no new event: the item stays failed, so that it can be retried.
        if not (item["status"] == "failed" and any(_stuck(e) for s, e in stored.items() if s not in new_sides)):
            replaced["status"] = "queued"
            replaced.pop("problem", None)
        reserve = limits.photo_actions(store, sub, charged, cfg.limits) if charged else []
        actions = [
            *reserve,
            db.put_garment_action(store, sub, replaced, seen=int(item["version"])),
            *[_hash_put(clients, sub, h, garment_id) for h in added],
            *_hash_deletes(clients, sub, old_hashes - set(new_hashes), garment_id),
        ]
        try:
            store.transact(actions)
        except db.TransactionFailed as e:
            if reserve and e.failed & {0, 1}:
                raise limit_reached(limits.photo_message(min(e.failed), cfg.limits)) from None
            continue  # the garment or a hash changed underneath: read again
        if item.get("pendingBake"):
            _sweep_bakes(clients, sub, garment_id, request.request_id)
        _drop_uncut(clients, sub, garment_id, {s.side: stored[s.side] for s in changed if s.side in stored}, request)
        return ok({"uploads": _uploads(clients, sub, garment_id, replaced, wanted)})
    raise busy()


def _drop_uncut(clients: Clients, sub: str, garment_id: str, replaced: dict[str, Any], request: Request) -> None:
    """Delete the replaced originals that were never cut: nothing goes back to them. A cut one is kept until the new
    photo is cut. Best effort: deleting the item removes what is left."""
    try:
        media.delete_keys(
            clients,
            [
                keys.upload_key(sub, garment_id, side, entry["uploadId"])
                for side, entry in replaced.items()
                if not entry.get("done")
            ],
        )
    except Exception as e:
        log("warning", "garment.old_originals", error=type(e).__name__, requestId=request.request_id)


# --- sync and corrections --------------------------------------------------------------------------------------------

_POSITION = re.compile(r"U#\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z(#[0-9A-Za-z]{26})?")


def _encode_cursor(position: str) -> str:
    return base64.urlsafe_b64encode(position.encode()).decode().rstrip("=")


def _decode_cursor(cursor: str) -> str:
    try:
        position = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)).decode("ascii")
    except (ValueError, binascii.Error) as e:
        raise bad_request("The sync position is not valid.") from e
    if not _POSITION.fullmatch(position):
        raise bad_request("The sync position is not valid.")
    return position


@route("GET", "/v1/garments")
def get_garments(clients: Clients, request: Request) -> Response:
    cursor = request.query.get("cursor")
    after = _decode_cursor(cursor) if cursor else None
    found = clients.store.query(keys.user_pk(request.user_id), after=after, index=True, limit=config.SYNC_PAGE + 1)
    more = len(found) > config.SYNC_PAGE
    page = found[: config.SYNC_PAGE]
    if more:
        position = page[-1]["gsi1sk"]
    else:
        # The index can lag a write by a moment, so the next sync reads the last few seconds again.
        position = keys.sync_floor(db.iso(clients.now() - timedelta(seconds=config.SYNC_OVERLAP_S)))
    return ok(
        {
            "garments": [models.garment_json(i) for i in page if not i.get("deletedAt")],
            "deleted": [i["id"] for i in page if i.get("deletedAt")],
            "cursor": _encode_cursor(position),
            "more": more,
        }
    )


@route("PATCH", "/v1/garments/{id}")
def patch_garment(clients: Clients, request: Request) -> Response:
    sub, garment_id = request.user_id, _garment_id(request)
    version, changes = models.patch(request.json())

    def apply(item: db.Item) -> db.Item:
        if int(item["version"]) != version:
            raise conflict(STALE_MESSAGE, extra={"garment": models.garment_json(item)})
        if "slot" in changes or "sub" in changes:
            after = {**item, **changes}
            models.check_slot_sub(after["slot"], after["sub"])
        edited = sorted(set(item.get("edited") or []) | models.locked_names(changes))
        return {**changes, **({"edited": edited} if edited else {})}

    return ok(models.garment_json(db.mutate_garment(clients.store, sub, garment_id, apply)))


# --- baking ----------------------------------------------------------------------------------------------------------


BAKED = ("atlas", "thumb")


def _baked_keys(sub: str, garment_id: str, bake_id: str) -> dict[str, str]:
    return {name: keys.image_key(sub, garment_id, name, bake_id) for name in BAKED}


def _sweep_bakes(clients: Clients, sub: str, garment_id: str, request_id: str) -> None:
    """Delete the atlases and thumbnails of bakes that were never confirmed or have been replaced.

    Listed first and the item read second, so a picture that becomes current meanwhile is never deleted. Best effort:
    the next bake, or deleting the item, removes what is left.
    """
    try:
        found = [
            key for name in BAKED for key in media.list_keys(clients, keys.image_name_prefix(sub, garment_id, name))
        ]
        item = db.get_garment(clients.store, sub, garment_id)
        if item is None:
            return
        current = set((item.get("images") or {}).values())
        if pending := item.get("pendingBake"):
            current |= set(_baked_keys(sub, garment_id, pending).values())
        media.delete_keys(clients, [key for key in found if key not in current])
    except Exception as e:
        log("warning", "garment.old_images", error=type(e).__name__, requestId=request_id)


def _require_cut_out(item: db.Item) -> None:
    if item["status"] not in {"review", "ready"}:
        raise conflict(NOT_READY_MESSAGE)


@route("POST", "/v1/garments/{id}/bake")
def post_bake(clients: Clients, request: Request) -> Response:
    sub, garment_id = request.user_id, _garment_id(request)
    item = db.require_garment(clients.store, sub, garment_id)
    _require_cut_out(item)
    if not limits.reserve_bake(clients.store, sub, garment_id, load_config(clients.store).limits):
        raise limit_reached("This item's picture was made too many times today. Try again tomorrow.")
    bake_id = _new_id()
    # Not a change the other devices need to see, so the version stays.
    noted = clients.store.update(
        item["pk"],
        item["sk"],
        {"pendingBake": bake_id},
        condition="#v = :seen AND attribute_not_exists(#gone)",
        names={"#v": "version", "#gone": "deletedAt"},
        values={":seen": item["version"]},
    )
    if noted is None:
        raise busy()
    _sweep_bakes(clients, sub, garment_id, request.request_id)
    targets = _baked_keys(sub, garment_id, bake_id)
    posts = {
        name: media.presigned_post(clients, key, "image/webp", largest, cache_control=media.IMMUTABLE)
        for (name, key), largest in zip(targets.items(), (config.MAX_ATLAS_BYTES, config.MAX_THUMB_BYTES), strict=True)
    }
    return ok({"bakeId": bake_id, **posts})


@route("POST", "/v1/garments/{id}/baked")
def post_baked(clients: Clients, request: Request) -> Response:
    sub, garment_id = request.user_id, _garment_id(request)
    body = models.baked(request.json())
    targets = _baked_keys(sub, garment_id, body.bake_id)
    item = db.get_garment(clients.store, sub, garment_id)
    if item is None:
        # A bake link outlives its item and nothing watches img/: remove what was uploaded after the delete.
        media.delete_prefix(clients, keys.image_prefix(sub, garment_id))
        raise not_found()
    if item.get("bakedId") == body.bake_id:  # the answer to an earlier call was lost
        return ok(models.garment_json(item))
    _require_cut_out(item)
    if item.get("pendingBake") != body.bake_id:
        raise conflict("A newer picture is being made. Try again.")
    if not all(media.exists(clients, key) for key in targets.values()):
        raise conflict("The upload did not finish. Try again.")

    def apply(current: db.Item) -> db.Item:
        _require_cut_out(current)
        if current.get("pendingBake") != body.bake_id:
            raise conflict("A newer picture is being made. Try again.")
        images = dict(current.get("images") or {})
        locked = set(current.get("edited") or []) | set(current.get("given") or [])
        return {
            "images": {**images, **targets},
            "landmarks": body.landmarks,
            **({} if "hex" in locked else {"hex": body.hex}),
            "status": "ready",
            "problem": None,
            "pendingBake": None,
            "bakedId": body.bake_id,
        }

    updated = db.mutate_garment(clients.store, sub, garment_id, apply)
    _sweep_bakes(clients, sub, garment_id, request.request_id)
    return ok(models.garment_json(updated))


# --- retry and delete ------------------------------------------------------------------------------------------------


def _stop_waiting(clients: Clients, sub: str, garment_id: str) -> bool:
    """Stop waiting for photos that are not in storage: go back to the side's previous photo, or drop the side, and
    carry on. The front (or the only side) is never dropped: without it the item fails and asks for the photo again.

    Free: nothing is reserved, and what was never used moves to the next photo of this item. False: nothing to change.
    """
    store = clients.store
    for _ in range(4):
        item = db.require_garment(store, sub, garment_id)
        sides: dict[str, Any] = item.get("sides") or {}
        missing = {n for n, e in sides.items() if not e.get("done") and not _arrived(clients, sub, garment_id, n, e)}
        if not missing:
            return False
        needed = "front" if "front" in sides else next(iter(sides))
        after = {n: e for n, e in sides.items() if n not in missing or n == needed}
        after |= {n: sides[n]["previous"] for n in missing if sides[n].get("previous")}
        undone = {n for n, e in after.items() if not e.get("done")}
        lost = bool(undone & missing)
        if after == sides and item["status"] == "failed" and item.get("problem") == models.NOT_ARRIVED:
            return False
        today = _today(store)
        spare = _spare(item, today) + sum(_unspent(e, today) for n, e in sides.items() if after.get(n) != e)
        changed = {**item, "sides": after, "spare": spare, "spareDay": today}
        changed.pop("pendingBake", None)
        before = item.get("before") or {}
        if lost:
            changed.update(status="failed", problem=models.NOT_ARRIVED)
        elif not any(_stuck(after[n]) for n in undone):  # a photo that failed keeps the item failed, for a retry
            changed.pop("problem", None)
            if undone:
                changed["status"] = "processing" if len(undone) < len(after) else "queued"
            elif before.get("mark") == _photos_mark(after):  # nothing new: as it was, with no model run
                changed["status"] = before["status"]
                if before["problem"]:
                    changed["problem"] = before["problem"]
            else:
                changed["status"] = "processing"
        hex_locked = "hex" in {*(item.get("edited") or []), *(item.get("given") or [])}
        if "front" not in after and not hex_locked:
            changed["hex"] = next((e["hex"] for e in after.values() if e.get("hex")), item["hex"])
        old_hashes = {e["sha256"] for e in sides.values()}
        new_hashes = {e["sha256"] for e in after.values()}
        actions = [
            db.put_garment_action(store, sub, changed, seen=int(item["version"])),
            # A photo that was used again for another item since stays that item's.
            *[
                _hash_put(clients, sub, h, garment_id)
                for h in sorted(new_hashes - old_hashes)
                if _hash_owner(clients, sub, h) is None
            ],
            *_hash_deletes(clients, sub, old_hashes - new_hashes, garment_id),
        ]
        try:
            store.transact(actions)
        except db.TransactionFailed:
            continue  # a photo arrived or the item changed underneath: look again
        if changed["status"] == "processing" and not undone:
            _start(clients, sub, garment_id, [])
        return True
    raise busy()


def _start(clients: Clients, sub: str, garment_id: str, uncut: list[str]) -> None:
    """Ask for these uploads to be cut, or with none for the tags."""
    try:
        if uncut:
            queues.send_cut(clients, uncut)
        else:
            queues.send_tag(clients, sub, garment_id)
    except Exception:
        # Nothing will pick it up, so it must not look busy: back to failed, where it can be retried.
        db.mutate_garment(
            clients.store, sub, garment_id, lambda _: {"status": "failed", "problem": NOT_STARTED_MESSAGE}
        )
        raise


def _garment(clients: Clients, sub: str, garment_id: str) -> Response:
    return ok(models.garment_json(db.require_garment(clients.store, sub, garment_id)))


@route("DELETE", "/v1/garments/{id}/uploads")
def delete_uploads(clients: Clients, request: Request) -> Response:
    """The user removed an upload: stop waiting for whatever of it has not arrived."""
    sub, garment_id = request.user_id, _garment_id(request)
    _stop_waiting(clients, sub, garment_id)
    return _garment(clients, sub, garment_id)


@route("POST", "/v1/garments/{id}/retry")
def post_retry(clients: Clients, request: Request) -> Response:
    sub, garment_id, store = request.user_id, _garment_id(request), clients.store
    item = db.require_garment(store, sub, garment_id)
    stale = item["updatedAt"] <= db.iso(store.now() - timedelta(seconds=WAIT_S))
    pending = {n: e for n, e in (item.get("sides") or {}).items() if not e.get("done")}
    # Waiting too long, for a photo or for the tags, whatever happened to the phone or to the message.
    waiting = item["status"] in {"queued", "processing"} and stale
    if item["status"] != "failed" and not waiting:
        raise conflict("This item does not need another try.")
    cfg = load_config(store)
    uncut = [keys.upload_key(sub, garment_id, n, e["uploadId"]) for n, e in pending.items()]
    if (stale or item.get("problem") == models.NOT_ARRIVED) and not all(media.exists(clients, k) for k in uncut):
        if not _stop_waiting(clients, sub, garment_id):
            raise conflict(models.NOT_ARRIVED)
        return _garment(clients, sub, garment_id)
    if waiting:  # the photos are there and nothing picked them up: ask again, on the reservation already made
        if not (cfg.switches.cut if uncut else cfg.switches.tag):
            raise paused("Photo processing is paused. Try again later.")
        db.mutate_garment(store, sub, garment_id, lambda _: {})  # so it is not asked again at once
        _start(clients, sub, garment_id, uncut)
        return _garment(clients, sub, garment_id)
    if not (cfg.switches.cut if uncut else cfg.switches.tag):
        raise paused("Photo processing is paused. Try again later.")
    if int(item.get("retries", 0)) >= cfg.limits.retries_per_garment:
        raise limit_reached("This item has been tried too many times. Delete it and add new photos.")
    # Each photo to be cut again is paid for below, unless it still holds today's unused reservation. A run still under
    # way keeps its claim. A retry costs at least one, unless the last attempt never ran.
    today = _today(store)
    never_ran = bool(uncut) and item.get("problem") in {NOT_STARTED_MESSAGE, models.NOT_ARRIVED}
    charged = sum(not _unspent(e, today) for e in pending.values()) or int(not never_ran)
    paid = {"paid": 1, "paidDay": today}
    sides = {
        side: entry if entry.get("done") else {**{k: v for k, v in entry.items() if k != "tries"}, **paid}
        for side, entry in (item.get("sides") or {}).items()
    }
    again = {
        **item,
        "sides": sides,
        "status": "queued" if uncut else "processing",
        "retries": int(item.get("retries", 0)) + 1,
    }
    again.pop("problem", None)
    # A retry is paid work like a new photo, so it counts towards the daily limits.
    reserve = limits.photo_actions(store, sub, charged, cfg.limits) if charged else []
    try:
        store.transact([*reserve, db.put_garment_action(store, sub, again, seen=int(item["version"]))])
    except db.TransactionFailed as e:
        if len(reserve) in e.failed:
            raise conflict("This item changed. Check it and try again.") from None
        raise limit_reached(limits.photo_message(min(e.failed), cfg.limits)) from None
    _start(clients, sub, garment_id, uncut)
    return _garment(clients, sub, garment_id)


def _tombstone(clients: Clients, sub: str, garment_id: str) -> None:
    """Replace the item with a marker the other devices can sync, and free its slot and photo hashes."""
    store = clients.store
    pk, sk = keys.user_pk(sub), keys.garment_sk(garment_id)
    for _ in range(4):
        item = store.get(pk, sk)
        if item is None:
            raise ApiError(404, "not_found", "We could not find that.")
        if item.get("deletedAt"):
            return
        gone = {
            "pk": pk,
            "sk": sk,
            "id": garment_id,
            "deletedAt": db.iso(store.now()),
            "ttl": int((store.now() + timedelta(days=config.TOMBSTONE_DAYS)).timestamp()),
        }
        hashes = {e["sha256"] for e in (item.get("sides") or {}).values()}
        actions = [
            db.put_garment_action(store, sub, gone, seen=int(item["version"])),
            store.update_action(pk, keys.PROFILE_SK, add={"garments": -1}),
            *_hash_deletes(clients, sub, hashes, garment_id),
        ]
        try:
            store.transact(actions)
        except db.TransactionFailed:
            continue
        return
    raise busy()


@route("DELETE", "/v1/garments/{id}")
def delete_garment(clients: Clients, request: Request) -> Response:
    sub, garment_id = request.user_id, _garment_id(request)
    _tombstone(clients, sub, garment_id)
    # Run again on a repeated DELETE, so a failure half way is finished then.
    media.delete_prefix(clients, keys.image_prefix(sub, garment_id))
    media.delete_prefix(clients, keys.upload_prefix(sub, garment_id))
    return no_content()
