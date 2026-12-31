"""What the API does with the media bucket: sign uploads, check they arrived, delete."""

from __future__ import annotations

from collections.abc import Iterable, Iterator
from datetime import timedelta
from typing import Any

from botocore.exceptions import ClientError

from . import config
from .clients import Clients
from .db import error_code, iso

IMMUTABLE = "public, max-age=31536000, immutable"


def _bucket(clients: Clients) -> str:
    return clients.env["MEDIA_BUCKET"]


def presigned_post(
    clients: Clients, key: str, content_type: str, max_bytes: int, *, cache_control: str | None = None
) -> dict[str, Any]:
    """A ``PresignedPost`` (web/src/shared/api.ts). S3 itself enforces the key, type and size."""
    fields = {"Content-Type": content_type}
    if cache_control:
        fields["Cache-Control"] = cache_control
    conditions: list[Any] = [{name: value} for name, value in fields.items()]
    conditions.append(["content-length-range", 1, max_bytes])
    signed = clients.s3.generate_presigned_post(
        Bucket=_bucket(clients),
        Key=key,
        Fields=fields,
        Conditions=conditions,
        ExpiresIn=config.UPLOAD_EXPIRES_S,
    )
    expires = clients.now() + timedelta(seconds=config.UPLOAD_EXPIRES_S)
    return {"url": signed["url"], "fields": signed["fields"], "expiresAt": iso(expires)}


def exists(clients: Clients, key: str) -> bool:
    try:
        clients.s3.head_object(Bucket=_bucket(clients), Key=key)
    except ClientError as e:
        if error_code(e) in {"404", "NoSuchKey", "NotFound"}:
            return False
        raise
    return True


def list_keys(clients: Clients, prefix: str) -> Iterator[str]:
    args: dict[str, Any] = {"Bucket": _bucket(clients), "Prefix": prefix}
    while True:
        page = clients.s3.list_objects_v2(**args)
        yield from (found["Key"] for found in page.get("Contents", []))
        if not page.get("IsTruncated"):
            return
        args["ContinuationToken"] = page["NextContinuationToken"]


def delete_keys(clients: Clients, keys: Iterable[str]) -> None:
    wanted = list(keys)
    for start in range(0, len(wanted), 1000):
        out = clients.s3.delete_objects(
            Bucket=_bucket(clients),
            Delete={"Objects": [{"Key": k} for k in wanted[start : start + 1000]], "Quiet": True},
        )
        if out.get("Errors"):
            raise RuntimeError("some objects were not deleted")


def delete_prefix(clients: Clients, prefix: str) -> None:
    """Every object under ``prefix``. Safe to run again after a failure."""
    while True:
        page = clients.s3.list_objects_v2(Bucket=_bucket(clients), Prefix=prefix, MaxKeys=1000)
        found = [o["Key"] for o in page.get("Contents", [])]
        if not found:
            return
        delete_keys(clients, found)
        if not page.get("IsTruncated"):
            return
