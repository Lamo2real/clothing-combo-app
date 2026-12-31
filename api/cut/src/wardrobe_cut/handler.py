"""The ``cut`` function: S3 upload events (and the API's retries) from the cut queue.

Events come at least once, late and in any order, and an upload link can be used again for a few minutes. So a side is
claimed before the paid work, an event for a replaced photo or a finished side changes nothing, and every write checks
the item again. Every model run spends one photo reservation: the one the API made that day (``paid``), or a new one for the
redelivery of a run that ended without a verdict and for a photo reserved on an earlier day, so that the daily limits
hold. A failed photo has neither until the user retries, except one that had not arrived: nothing ran, so its
reservation waits for the upload. A bad photo marks the item ``failed``
at once; anything else goes back to the queue, and the last delivery marks it ``failed``.
"""

from __future__ import annotations

import json
import os
from collections.abc import Callable
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any
from urllib.parse import unquote_plus

from botocore.exceptions import ClientError

from wardrobe_api import clients as clients_mod
from wardrobe_api import config, db, keys, limits, media, models, queues
from wardrobe_api.clients import Clients
from wardrobe_api.errors import ApiError, busy
from wardrobe_api.log import log
from wardrobe_api.tagging import steps

from . import segment
from .colour import dominant_hex, perceptual_hash
from .cutout import cut_out
from .photo import TOO_LARGE, BadPhoto, decode, tag_image, webp

MODEL_PATH = "/opt/model/model.onnx"
# Longer than the function's 60 s timeout, shorter than the queue's visibility timeout.
LEASE_S = 90

PAUSED = "Photo processing is paused. Try again later."
GAVE_UP = "We could not process this photo. Try again."
NOT_STARTED = "It did not start. Try again."
NOT_ARRIVED = models.NOT_ARRIVED

SegmenterSource = Callable[[], segment.Segmenter]


@dataclass(frozen=True)
class CutOut:
    image: bytes
    tag_image: bytes
    hex: str
    phash: str


def process(data: bytes, segmenter: segment.Segmenter) -> CutOut:
    image, own_mask = decode(data)
    cutout = cut_out(image, segmenter.mask(image) if own_mask is None else own_mask)
    return CutOut(webp(cutout), tag_image(cutout), dominant_hex(cutout), perceptual_hash(cutout))


def _output_keys(ref: keys.UploadKey, upload_id: str) -> tuple[str, str]:
    """(cut-out, picture for the tagger). Named after the upload, so a repeat writes the same objects."""
    return (
        keys.image_key(ref.sub, ref.garment_id, ref.side, upload_id),
        keys.image_key(ref.sub, ref.garment_id, f"{ref.side}-tag", upload_id),
    )


def _upload_key(ref: keys.UploadKey) -> str:
    return keys.upload_key(ref.sub, ref.garment_id, ref.side, ref.upload_id)


def _entry(item: db.Item, ref: keys.UploadKey) -> dict[str, Any] | None:
    """What the item remembers about this very upload; None when the photo was replaced since."""
    entry = (item.get("sides") or {}).get(ref.side)
    return entry if entry and entry["uploadId"] == ref.upload_id else None


def _all_done(item: db.Item) -> bool:
    return all(e.get("done") for e in item["sides"].values())


def _settled(entry: dict[str, Any]) -> dict[str, Any]:
    """A verdict ends the claim, the count of tries and the reservation."""
    return {k: v for k, v in entry.items() if k not in {"claim", "tries", "paid"}}


def _fail(store: db.Store, ref: keys.UploadKey, problem: str) -> None:
    def change(item: db.Item) -> db.Item | None:
        entry = _entry(item, ref)
        if entry is None or entry.get("done"):
            return None
        after = _settled(entry)
        if problem == NOT_ARRIVED:  # nothing ran: the reservation is still good when the upload lands
            after |= {"paid": 1, "paidDay": limits.day_of(store.now())}
        sides = {**item["sides"], ref.side: after}
        return {"sides": sides, "status": "failed", "problem": problem}

    db.mutate_garment(store, ref.sub, ref.garment_id, change)


def _claim(clients: Clients, ref: keys.UploadKey) -> bool:
    """Whether this worker may run the model. It takes the claim and spends a reservation in one write."""
    store = clients.store
    for _ in range(6):
        item = db.require_garment(store, ref.sub, ref.garment_id)
        entry = _entry(item, ref)
        now = int(clients.now().timestamp())
        if entry is None or entry.get("done") or entry.get("claim", 0) > now:
            return False
        tries, paid = entry.get("tries", 0), entry.get("paid", 0)
        if tries >= steps.MAX_TRIES:
            _fail(store, ref, GAVE_UP)
            return False
        if not paid and not tries:
            return False  # the photo failed: only a retry, which reserves again, runs it
        held = {**entry, "claim": now + LEASE_S, "tries": tries + 1, "paid": max(paid - 1, 0)}
        claimed = {**item, "sides": {**item["sides"], ref.side: held}}
        if item["status"] == "queued":
            claimed["status"] = "processing"
        actions = [db.put_garment_action(store, ref.sub, claimed, seen=int(item["version"]))]
        allowed = config.load_config(store).limits
        # Another run after one that died or failed in passing, or a reservation counted on an earlier day.
        if not paid or entry.get("paidDay") != limits.day_of(store.now()):
            actions += limits.photo_actions(store, ref.sub, 1, allowed)
        try:
            store.transact(actions)
        except db.TransactionFailed as e:
            if 0 in e.failed:
                continue  # the item changed underneath: read again
            _fail(store, ref, limits.photo_message(min(e.failed) - 1, allowed))
            return False
        return True
    raise busy()


def _release(store: db.Store, ref: keys.UploadKey) -> None:
    def change(item: db.Item) -> db.Item | None:
        entry = _entry(item, ref)
        if entry is None or entry.get("done"):
            return None
        return {"sides": {**item["sides"], ref.side: {**entry, "claim": 0}}}

    db.mutate_garment(store, ref.sub, ref.garment_id, change)


def _read(clients: Clients, key: str) -> bytes:
    try:
        found = clients.s3.get_object(Bucket=clients.env["MEDIA_BUCKET"], Key=key)
    except ClientError as e:
        if db.error_code(e) in {"NoSuchKey", "404"}:
            raise BadPhoto(NOT_ARRIVED) from e
        raise
    if found["ContentLength"] > config.MAX_UPLOAD_BYTES:
        raise BadPhoto(TOO_LARGE)
    return bytes(found["Body"].read())


def _write(clients: Clients, key: str, body: bytes) -> None:
    clients.s3.put_object(
        Bucket=clients.env["MEDIA_BUCKET"], Key=key, Body=body, ContentType="image/webp", CacheControl=media.IMMUTABLE
    )


def _discard(clients: Clients, ref: keys.UploadKey) -> None:
    """The item or the account is gone. A presigned post works for minutes after a delete, so clean up what came."""
    media.delete_keys(clients, [_upload_key(ref), *_output_keys(ref, ref.upload_id)])


def _pass_on(clients: Clients, sub: str, item: db.Item) -> None:
    """Ask for tags once every side is done. Asking twice is harmless: the tag step claims the item."""
    if item["status"] == "processing" and _all_done(item):
        queues.send_tag(clients, sub, item["id"])


def _finish(clients: Clients, ref: keys.UploadKey, result: CutOut) -> None:
    cut_key, tag_key = _output_keys(ref, ref.upload_id)
    stale = False
    replaced: list[str] = []

    def change(item: db.Item) -> db.Item | None:
        nonlocal stale
        stale = False
        replaced.clear()
        entry = _entry(item, ref)
        if entry is None:
            stale = True
            return None
        if entry.get("done"):
            return None
        kept = {k: v for k, v in _settled(entry).items() if k != "previous"}  # the new photo is good
        done = {**kept, "done": True, "tagImage": tag_key, "hex": result.hex, "phash": result.phash}
        images = dict(item.get("images") or {})
        if (old := images.get(ref.side)) and old != cut_key:
            old_upload = old.rsplit("-", 1)[-1].removesuffix(".webp")
            original = keys.upload_key(ref.sub, ref.garment_id, ref.side, old_upload)
            replaced.extend((old, _output_keys(ref, old_upload)[1], original))
        changes: db.Item = {"sides": {**item["sides"], ref.side: done}, "images": {**images, ref.side: cut_key}}
        # The front gives the item its colour, unless the user chose one.
        if ref.side == "front" or "front" not in item["sides"]:
            changes.update(models.unlocked_tags(item, {"hex": result.hex}))
        if item["status"] == "queued":
            changes["status"] = "processing"
        # It was given up as lost and has arrived after all. Another failed photo still needs its retry.
        elif (
            item["status"] == "failed"
            and item.get("problem") == models.NOT_ARRIVED
            and all(e.get("done") or e.get("paid") or e.get("tries") for e in changes["sides"].values())
        ):
            changes.update(status="processing", problem=None)
        return changes

    updated = db.mutate_garment(clients.store, ref.sub, ref.garment_id, change)
    if stale:
        media.delete_keys(clients, [cut_key, tag_key])
        return
    if replaced:
        try:
            media.delete_keys(clients, replaced)
        except Exception as e:  # the new picture is saved; the old one goes with the item
            log("warning", "cut.old_images", error=type(e).__name__)
    _pass_on(clients, ref.sub, updated)


def _cut(clients: Clients, segmenter: SegmenterSource, ref: keys.UploadKey) -> None:
    store = clients.store
    item = db.get_garment(store, ref.sub, ref.garment_id)
    if item is None or db.is_deleting(store, ref.sub):
        _discard(clients, ref)
        return
    entry = _entry(item, ref)
    if entry is None:
        # The link of a replaced photo still works for a while. Keep only what the item can go back to.
        previous = ((item.get("sides") or {}).get(ref.side) or {}).get("previous") or {}
        if previous.get("uploadId") != ref.upload_id:
            media.delete_keys(clients, [_upload_key(ref)])
        return
    if entry.get("done"):
        _pass_on(clients, ref.sub, item)  # in case the message to the tagger was lost
        return
    if not config.load_config(store).switches.cut:
        _fail(store, ref, PAUSED)
        return
    if not _claim(clients, ref):
        return
    try:
        result = process(_read(clients, _upload_key(ref)), segmenter())
        if db.is_deleting(store, ref.sub):
            _discard(clients, ref)
            return
        for key, body in zip(_output_keys(ref, ref.upload_id), (result.image, result.tag_image), strict=True):
            _write(clients, key, body)
        _finish(clients, ref, result)
    except BadPhoto as e:
        log("info", "cut.bad_photo", side=ref.side)
        _fail(store, ref, e.problem)
    except ApiError:
        raise
    except Exception:
        _release(store, ref)
        raise
    else:
        log("info", "cut.done", side=ref.side)


def cut_upload(clients: Clients, segmenter: SegmenterSource, ref: keys.UploadKey) -> None:
    try:
        _cut(clients, segmenter, ref)
    except ApiError as e:
        if e.status != 404:
            raise
        _discard(clients, ref)  # deleted while we worked


def _give_up(clients: Clients, ref: keys.UploadKey) -> None:
    item = db.get_garment(clients.store, ref.sub, ref.garment_id)
    if item is None or (entry := _entry(item, ref)) is None:
        return
    if not entry.get("done"):
        _fail(clients.store, ref, GAVE_UP)
    elif item["status"] == "processing" and _all_done(item):
        db.mutate_garment(
            clients.store, ref.sub, ref.garment_id, lambda _: {"status": "failed", "problem": NOT_STARTED}
        )


def uploads(body: str) -> list[keys.UploadKey]:
    """The uploads one queue message is about. S3's test message has no records."""
    found = []
    for record in json.loads(body).get("Records", []):
        ref = keys.parse_upload_key(unquote_plus(record["s3"]["object"]["key"]))
        if ref is not None:
            found.append(ref)
    return found


def run(event: dict[str, Any], clients: Clients, segmenter: SegmenterSource) -> dict[str, Any]:
    def work(body: str) -> None:
        for ref in uploads(body):
            cut_upload(clients, segmenter, ref)

    def give_up(body: str) -> None:
        for ref in uploads(body):
            _give_up(clients, ref)

    return steps.consume(event, work, give_up)


@cache
def _segmenter() -> segment.Segmenter:
    return segment.load(Path(os.environ.get("MODEL_PATH", MODEL_PATH)))


def handler(event: dict[str, Any], context: object = None) -> dict[str, Any]:
    return run(event, clients_mod.default(), _segmenter)
