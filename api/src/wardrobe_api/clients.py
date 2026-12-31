"""AWS clients, created on first use and replaceable in tests."""

from __future__ import annotations

import os
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from functools import cached_property
from typing import Any

from .db import Store


def _boto(service: str, *, read_timeout: int = 10, attempts: int = 4, **s3_options: str) -> Any:
    import boto3
    from botocore.config import Config

    options: dict[str, Any] = {
        "retries": {"mode": "standard", "total_max_attempts": attempts},
        "connect_timeout": 3,
        "read_timeout": read_timeout,
    }
    if s3_options:
        options.update(signature_version="s3v4", s3=s3_options)
    return boto3.client(service, config=Config(**options))


class Clients:
    """Pass any client or the environment to replace the real one."""

    def __init__(
        self,
        *,
        env: Mapping[str, str] | None = None,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        **replacements: Any,
    ) -> None:
        self.env = os.environ if env is None else env
        self.now = now
        # A cached_property stored ahead of time is simply returned.
        for name, client in replacements.items():
            if not isinstance(getattr(Clients, name, None), cached_property):
                raise TypeError(f"unknown client {name}")
            self.__dict__[name] = client

    @cached_property
    def table(self) -> Any:
        import boto3

        return boto3.resource("dynamodb").Table(self.env["TABLE_NAME"])

    @cached_property
    def store(self) -> Store:
        return Store(self.table, self.now)

    @cached_property
    def s3(self) -> Any:
        # Virtual addressing keeps presigned uploads on the bucket's regional host, which the page's CSP allows.
        return _boto("s3", addressing_style="virtual")

    @cached_property
    def sqs(self) -> Any:
        return _boto("sqs")

    @cached_property
    def ssm(self) -> Any:
        return _boto("ssm")

    @cached_property
    def lambda_(self) -> Any:
        return _boto("lambda")

    @cached_property
    def cognito(self) -> Any:
        return _boto("cognito-idp")

    @cached_property
    def bedrock(self) -> Any:
        # A new output schema can take up to 90 s to compile. One attempt: a second 120 s one would outlive the tag
        # function (150 s), and the queue already tries again.
        return _boto("bedrock-runtime", read_timeout=120, attempts=1)


_default: Clients | None = None


def default() -> Clients:
    """One set per warm Lambda container."""
    global _default  # noqa: PLW0603
    if _default is None:
        _default = Clients()
    return _default
