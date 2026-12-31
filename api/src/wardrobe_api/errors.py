"""The API's one error type. Its message is shown to the user, so it is always a plain sentence."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any


class ApiError(Exception):
    """``extra`` adds fields next to ``error`` in the body (the current garment on a 409)."""

    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        *,
        extra: Mapping[str, Any] | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.extra = dict(extra or {})
        self.headers = dict(headers or {})


def bad_request(message: str) -> ApiError:
    return ApiError(400, "bad_request", message)


def forbidden(message: str) -> ApiError:
    return ApiError(403, "forbidden", message)


def not_found(message: str = "We could not find that.") -> ApiError:
    return ApiError(404, "not_found", message)


def conflict(message: str, *, code: str = "conflict", extra: Mapping[str, Any] | None = None) -> ApiError:
    return ApiError(409, code, message, extra=extra)


# The web app repeats a 429 or 5xx and holds its later changes meanwhile. A daily limit or a switch will not clear in a
# moment, so these two are 409: the change is dropped and the message shown.


def limit_reached(message: str) -> ApiError:
    return ApiError(409, "limit", message)


def paused(message: str) -> ApiError:
    """A switch in SYSTEM/CONFIG stopped this."""
    return ApiError(409, "paused", message)


def busy(message: str = "Busy right now. Try again in a moment.") -> ApiError:
    return ApiError(503, "busy", message, headers={"retry-after": "5"})
