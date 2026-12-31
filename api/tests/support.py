"""A whole API in memory, and short ways to call it."""

from __future__ import annotations

import base64
import gzip
import hashlib
import json
from datetime import UTC, datetime, timedelta
from typing import Any

from fakes import FakeS3, FakeSQS, FakeTable
from wardrobe_api import db, keys
from wardrobe_api.clients import Clients
from wardrobe_api.http import dispatch

A = "user-a"
B = "user-b"
ENV = {
    "MEDIA_BUCKET": "media",
    "CUT_QUEUE_URL": "cut-queue",
    "TAG_QUEUE_URL": "tag-queue",
    "APP_VERSION": "test",
}


def gid(n: int) -> str:
    """A valid ULID that sorts by ``n``."""
    return f"01J{n:023d}"


def sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def photo(side: str = "front", content: str = "one", size: int = 1000) -> dict[str, Any]:
    return {"side": side, "sha256": sha(content), "bytes": size, "contentType": "image/jpeg"}


def event(
    method: str,
    path: str,
    body: Any = None,
    *,
    user: str | None = A,
    query: dict[str, str] | None = None,
    headers: dict[str, str] | None = None,
    raw: str | None = None,
) -> dict[str, Any]:
    context: dict[str, Any] = {"http": {"method": method}, "requestId": "req-1"}
    if user:
        context["authorizer"] = {"jwt": {"claims": {"sub": user}}}
    return {
        "rawPath": path,
        "requestContext": context,
        "queryStringParameters": query,
        "headers": headers or {},
        "body": raw if raw is not None else (None if body is None else json.dumps(body)),
    }


class World:
    def __init__(self) -> None:
        self.at = datetime(2026, 12, 31, 10, 0, tzinfo=UTC)
        self.table = FakeTable()
        self.s3 = FakeS3()
        self.sqs = FakeSQS()
        self.clients = Clients(env=ENV, now=self.now, table=self.table, s3=self.s3, sqs=self.sqs)

    def now(self) -> datetime:
        return self.at

    def wait(self, seconds: float) -> None:
        self.at += timedelta(seconds=seconds)

    def raw(self, method: str, path: str, body: Any = None, **kw: Any) -> dict[str, Any]:
        return dispatch(event(method, path, body, **kw), self.clients)

    def call(self, method: str, path: str, body: Any = None, **kw: Any) -> tuple[int, Any]:
        out = self.raw(method, path, body, **kw)
        text = out["body"]
        if out.get("isBase64Encoded"):
            text = gzip.decompress(base64.b64decode(text)).decode()
        return out["statusCode"], json.loads(text) if text else None

    def ok(self, method: str, path: str, body: Any = None, **kw: Any) -> Any:
        status, data = self.call(method, path, body, **kw)
        assert status in {200, 204}, (status, data)
        return data

    # --- shortcuts ---

    def config(self, **values: Any) -> None:
        self.table.put_item(Item={"pk": keys.SYSTEM_PK, "sk": keys.CONFIG_SK, **values})

    def register(self, n: int, *sides: dict[str, Any], user: str = A, given: dict[str, Any] | None = None) -> Any:
        """One item through the batch route; returns its result entry."""
        entry: dict[str, Any] = {"id": gid(n), "sides": list(sides) or [photo(content=f"photo-{n}")]}
        if given is not None:
            entry["given"] = given
        return self.ok("POST", "/v1/garments/batch", {"garments": [entry]}, user=user)["results"][0]

    def item(self, n: int, user: str = A) -> dict[str, Any]:
        found = self.table.item(keys.user_pk(user), keys.garment_sk(gid(n)))
        assert found is not None
        return found

    def set_status(self, n: int, status: str, user: str = A, **changes: Any) -> None:
        """What the pipeline would do between two API calls."""
        db.mutate_garment(self.clients.store, user, gid(n), lambda _: {"status": status, **changes})

    def garment(self, n: int, user: str = A, status: str = "review") -> str:
        """A garment that has been cut and tagged."""
        assert self.register(n, user=user)["ok"]
        self.set_status(n, status, user=user)
        return gid(n)

    def upload(self, post: dict[str, Any], content: bytes = b"x") -> None:
        self.s3.put_object(Bucket="media", Key=post["fields"]["key"], Body=content)

    def counter(self, pk: str, sk: str, name: str) -> int:
        return int((self.table.item(pk, sk) or {}).get(name, 0))
