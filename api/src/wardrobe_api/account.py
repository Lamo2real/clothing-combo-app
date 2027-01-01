"""The account Lambda: export and account deletion, started by the API as an async invoke.

The event is ``{"job": "export"|"purge"|"close", "userId", "username", "exportId"?}``. ``close``
is the admin deleting someone: it blocks the account first, which the API does itself for ``purge``. All jobs are safe to run again: a
failure raises, Lambda retries, and then the event waits in the dead-letter queue.
"""

from __future__ import annotations

import json
import time
import zipfile
from datetime import datetime
from typing import Any

from botocore.exceptions import ClientError

from . import clients as clients_mod
from . import config, db, keys, media
from .clients import Clients
from .log import log

EXPORT_NAME = "wardrobe-export.zip"
PART_BYTES = 8 * 1024 * 1024  # S3 wants at least 5 MB for every part but the last
LATE_UPLOAD_MARGIN_S = 30
_INTERNAL = frozenset({"pk", "sk", "gsi1pk", "gsi1sk", "ttl"})

sleep = time.sleep


def start(clients: Clients, job: dict[str, str]) -> None:
    clients.lambda_.invoke(
        FunctionName=clients.env["ACCOUNT_FUNCTION"], InvocationType="Event", Payload=json.dumps(job).encode()
    )


# --- deletion --------------------------------------------------------------------------------------------------------


def block(store: db.Store, sub: str) -> None:
    """From now on every write by this user is refused. The first time is kept: the purge counts from it."""
    store.update(
        keys.user_pk(sub),
        keys.PROFILE_SK,
        {"deleting": db.iso(store.now())},
        condition="attribute_not_exists(#d)",
        names={"#d": "deleting"},
    )
    # So the admin's list says so, and a paused account on its way out is not switched on again.
    store.update(keys.PEOPLE_PK, keys.person_sk(sub), {"closing": db.iso(store.now())})


def _cognito(clients: Clients, operation: str, username: str) -> Any:
    """None when the user is already gone."""
    try:
        return getattr(clients.cognito, operation)(UserPoolId=clients.env["USER_POOL_ID"], Username=username)
    except ClientError as e:
        if db.error_code(e) != "UserNotFoundException":
            raise
        return None


def lock_out(clients: Clients, username: str) -> None:
    """Ends every session and stops new sign-ins."""
    _cognito(clients, "admin_user_global_sign_out", username)
    _cognito(clients, "admin_disable_user", username)


def _sweep(clients: Clients, sub: str) -> None:
    for prefix in keys.user_prefixes(sub):
        media.delete_prefix(clients, prefix)
    for item in clients.store.query(keys.user_pk(sub)):
        if item["sk"] != keys.PROFILE_SK:
            clients.store.delete(item["pk"], item["sk"])


def purge(clients: Clients, sub: str, username: str) -> None:
    store = clients.store
    profile = db.get_profile(store, sub) or {}
    since = profile.get("deleting")
    if not since:
        log("error", "account.not_blocked")  # only an account the API has blocked is ever purged
        return
    lock_out(clients, username)
    _sweep(clients, sub)
    # An upload link signed just before the block still works for a while, so look once more after it has ended.
    wait = (
        datetime.fromisoformat(since).timestamp()
        + config.UPLOAD_EXPIRES_S
        + LATE_UPLOAD_MARGIN_S
        - clients.now().timestamp()
    )
    if wait > 0:
        sleep(wait)
        _sweep(clients, sub)
    _cognito(clients, "admin_delete_user", username)
    store.delete(keys.PEOPLE_PK, keys.person_sk(sub))
    # What stays: a random id and two dates. It also refuses a token that has not expired yet.
    store.put(
        {
            "pk": keys.user_pk(sub),
            "sk": keys.PROFILE_SK,
            "deleting": since,
            "purgedAt": db.iso(store.now()),
        }
    )


# --- export ----------------------------------------------------------------------------------------------------------


class _Multipart:
    """A write-only file that sends what it is given to S3 in parts, so a large export never sits in memory."""

    def __init__(self, clients: Clients, key: str) -> None:
        self.s3 = clients.s3
        self.target = {"Bucket": clients.env["MEDIA_BUCKET"], "Key": key}
        self.upload_id = self.s3.create_multipart_upload(**self.target, ContentType="application/zip")["UploadId"]
        self.parts: list[dict[str, Any]] = []
        self.buffer = bytearray()

    def write(self, data: bytes) -> int:
        self.buffer += data
        while len(self.buffer) >= PART_BYTES:
            self._send(PART_BYTES)
        return len(data)

    def flush(self) -> None:
        """zipfile asks for it; parts are sent by size."""

    def close(self) -> None:
        """``complete`` or ``abort`` ends the upload, not this."""

    def _send(self, size: int) -> None:
        number = len(self.parts) + 1
        out = self.s3.upload_part(
            **self.target, UploadId=self.upload_id, PartNumber=number, Body=bytes(self.buffer[:size])
        )
        self.parts.append({"PartNumber": number, "ETag": out["ETag"]})
        del self.buffer[:size]

    def complete(self) -> None:
        if self.buffer or not self.parts:
            self._send(len(self.buffer))
        self.s3.complete_multipart_upload(**self.target, UploadId=self.upload_id, MultipartUpload={"Parts": self.parts})

    def abort(self) -> None:
        self.s3.abort_multipart_upload(**self.target, UploadId=self.upload_id)


def _suffix(data: bytes) -> str:
    """Originals are stored without an extension."""
    if data.startswith(b"\xff\xd8"):
        return ".jpg"
    return ".png" if data.startswith(b"\x89PNG") else ""


def _records(clients: Clients, sub: str, username: str) -> dict[str, Any]:
    """Everything the table holds about this user, and the email address of the sign-in."""
    out: dict[str, Any] = {"exportedAt": db.iso(clients.now()), "email": None, "profile": None}
    found = _cognito(clients, "admin_get_user", username) or {}
    for attribute in found.get("UserAttributes", []):
        if attribute["Name"] == "email":
            out["email"] = attribute["Value"]
    out.update(garments=[], marks=[], wear=[], other=[])
    groups = ((keys.GARMENT_PREFIX, "garments"), (keys.MARK_PREFIX, "marks"), (keys.WEAR_PREFIX, "wear"))
    for item in clients.store.query(keys.user_pk(sub)):
        record = {k: v for k, v in item.items() if k not in _INTERNAL}
        if item["sk"] == keys.PROFILE_SK:
            out["profile"] = record
            continue
        for prefix, name in groups:
            if item["sk"].startswith(prefix):
                out[name].append(record)
                break
        else:
            out["other"].append({"record": item["sk"], **record})
    return out


def _write_zip(clients: Clients, sub: str, username: str, key: str) -> None:
    """wardrobe.json, photos/ (the originals) and images/ (what the app shows)."""
    records = json.dumps(_records(clients, sub, username), ensure_ascii=False, indent=2)
    originals, served, _ = keys.user_prefixes(sub)
    sink = _Multipart(clients, key)
    try:
        with zipfile.ZipFile(sink, "w") as out:  # stored, not deflated: the images are compressed already
            out.writestr("wardrobe.json", records, compress_type=zipfile.ZIP_DEFLATED)
            for prefix, folder in ((originals, "photos/"), (served, "images/")):
                for name in media.list_keys(clients, prefix):
                    try:
                        data = clients.s3.get_object(Bucket=clients.env["MEDIA_BUCKET"], Key=name)["Body"].read()
                    except ClientError as e:
                        if db.error_code(e) != "NoSuchKey":
                            raise
                        continue  # deleted while we were exporting
                    suffix = _suffix(data) if folder == "photos/" else ""
                    out.writestr(folder + name.removeprefix(prefix) + suffix, data)
        sink.complete()
    except BaseException:
        sink.abort()
        raise


def export(clients: Clients, sub: str, username: str, export_id: str) -> None:
    store = clients.store
    pk, sk = keys.user_pk(sub), keys.export_sk(export_id)
    job = store.get(pk, sk)
    if job is None or job["status"] == "ready" or db.is_deleting(store, sub):
        return
    key = keys.export_key(sub, export_id, EXPORT_NAME)
    _write_zip(clients, sub, username, key)
    if db.is_deleting(store, sub):  # the account was deleted while the zip was being written
        media.delete_keys(clients, [key])
        return
    store.update(pk, sk, {"status": "ready", "readyAt": db.iso(store.now())}, condition="attribute_exists(pk)")


# --- the handler -----------------------------------------------------------------------------------------------------


def run(event: dict[str, Any], clients: Clients) -> None:
    job = str(event.get("job") or "")
    sub = str(event.get("userId") or "")
    username = str(event.get("username") or sub)
    try:
        if job == "purge" and sub:
            purge(clients, sub, username)
        elif job == "close" and sub:
            block(clients.store, sub)
            purge(clients, sub, username)
        elif job == "export" and sub:
            export(clients, sub, username, str(event.get("exportId") or ""))
        else:
            log("error", "account.unknown_job")
    except Exception as e:
        log("error", "account.failed", job=job[:20], error=type(e).__name__, awsCode=db.error_code(e)[:80])
        # Lambda logs what is raised, and a service's message can name things that do not belong in a log.
        raise RuntimeError("the account job failed") from None


def handler(event: dict[str, Any], _context: Any = None) -> None:
    run(event, clients_mod.default())
