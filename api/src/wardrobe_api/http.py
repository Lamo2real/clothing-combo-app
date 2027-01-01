"""API Gateway HTTP API (payload 2.0) to router to JSON (docs/CONTRACTS.md section 4).

A route is a function in ``wardrobe_api/routes/`` decorated with ``@route``; every module there is imported on the
first request. The user id is read only from the verified token's ``sub``. Errors leave as
``{"error": {"code", "message", "requestId"}}``; unexpected ones are logged without their message or any input.
"""

from __future__ import annotations

import base64
import binascii
import gzip
import importlib
import json
import os
import pkgutil
import re
import time
import traceback
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any, NoReturn
from urllib.parse import unquote

from . import clients as clients_mod
from . import config, db
from .clients import Clients
from .errors import ApiError, bad_request, busy, forbidden, not_found
from .log import log


@dataclass
class Request:
    method: str
    path: str
    params: dict[str, str]
    query: dict[str, str]
    headers: dict[str, str]  # names lower-cased
    raw_body: bytes
    user_id: str
    claims: dict[str, Any]
    request_id: str

    def json(self) -> Any:
        if len(self.raw_body) > config.MAX_BODY_BYTES:
            raise ApiError(413, "too_large", "The request is too large.")
        try:
            return json.loads(self.raw_body or b"{}", parse_constant=_no_constant)
        except (ValueError, RecursionError) as e:
            raise bad_request("The request is not valid JSON.") from e


def _no_constant(_: str) -> NoReturn:
    raise ValueError("NaN and Infinity are not JSON")


@dataclass(frozen=True)
class Response:
    status: int = 200
    body: Any = None
    headers: dict[str, str] = field(default_factory=dict)
    cookies: list[str] = field(default_factory=list)  # whole Set-Cookie values


def ok(body: Any, status: int = 200) -> Response:
    return Response(status, body)


def no_content() -> Response:
    return Response(204)


Handler = Callable[[Clients, Request], Response]


@dataclass(frozen=True)
class Route:
    method: str
    path: str  # "/v1/garments/{id}": also what gets logged, never the real path
    pattern: re.Pattern[str]
    handler: Handler
    public: bool
    allow_deleting: bool


Registry = dict[tuple[str, str], Route]
_registry: Registry = {}


def route(
    method: str,
    path: str,
    *,
    public: bool = False,
    allow_deleting: bool = False,
    registry: Registry = _registry,
) -> Callable[[Handler], Handler]:
    """``{name}`` matches one path segment. ``allow_deleting``: may write while the account is being deleted."""

    def register(handler: Handler) -> Handler:
        if (method, path) in registry:
            raise RuntimeError(f"route registered twice: {method} {path}")
        regex = re.sub(r"\{(\w+)\}", r"(?P<\1>[^/]+)", path)
        registry[(method, path)] = Route(method, path, re.compile(f"^{regex}$"), handler, public, allow_deleting)
        return handler

    return register


def all_routes() -> list[Route]:
    """Import every module in ``routes/`` and return what they registered, fixed paths before ``{}`` ones."""
    from . import routes as package

    for module in pkgutil.iter_modules(package.__path__):
        importlib.import_module(f"{package.__name__}.{module.name}")
    return fixed_first(_registry)


def fixed_first(registry: Registry) -> list[Route]:
    return sorted(registry.values(), key=lambda r: r.path.count("{"))


def groups(claims: Mapping[str, Any]) -> set[str]:
    """API Gateway hands a list claim over as the text "[a b]"."""
    raw = claims.get("cognito:groups") or ""
    names = raw if isinstance(raw, list) else str(raw).strip("[]").replace(",", " ").split()
    return {str(name) for name in names}


def _response(
    status: int,
    body: Any,
    request_id: str,
    *,
    accept_encoding: str = "",
    headers: Mapping[str, str] | None = None,
    cookies: list[str] | None = None,
) -> dict[str, Any]:
    all_headers = {"content-type": "application/json", "cache-control": "no-store", "x-request-id": request_id}
    all_headers.update(headers or {})
    text = "" if body is None else json.dumps(body, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    out: dict[str, Any] = {"statusCode": status, "headers": all_headers, "body": text}
    if cookies:
        out["cookies"] = cookies
    if len(text) >= config.GZIP_MIN_BYTES and "gzip" in accept_encoding.lower():
        # HTTP APIs do not compress, so the function does.
        all_headers["content-encoding"] = "gzip"
        all_headers["vary"] = "accept-encoding"
        out["body"] = base64.b64encode(gzip.compress(text.encode(), compresslevel=5, mtime=0)).decode("ascii")
        out["isBase64Encoded"] = True
    return out


def _error(e: ApiError, request_id: str) -> dict[str, Any]:
    error = {"code": e.code, "message": e.message, "requestId": request_id}
    return _response(e.status, {"error": error, **e.extra}, request_id, headers=e.headers)


def _body(event: Mapping[str, Any]) -> bytes:
    raw = event.get("body") or ""
    if not event.get("isBase64Encoded"):
        return str(raw).encode("utf-8", "surrogatepass")
    try:
        return base64.b64decode(raw, validate=True)
    except (ValueError, binascii.Error) as e:
        raise bad_request("The request could not be read.") from e


def _claims(context: Mapping[str, Any]) -> dict[str, Any]:
    claims = ((context.get("authorizer") or {}).get("jwt") or {}).get("claims")
    return dict(claims) if isinstance(claims, Mapping) else {}


FRESH_S = 5 * 60
SKEW_S = 60


def require_recent_sign_in(clients: Clients, request: Request, message: str) -> None:
    try:
        # ``auth_time`` is when the password was entered. ``iat`` moves with every silent refresh.
        signed_in = float(request.claims.get("auth_time", ""))
    except (TypeError, ValueError):
        signed_in = 0.0
    if not -SKEW_S <= clients.now().timestamp() - signed_in <= FRESH_S:
        raise ApiError(403, "sign_in_again", message)


def _find(method: str, path: str, routes: list[Route]) -> tuple[Route, dict[str, str]]:
    known = False
    for candidate in routes:
        match = candidate.pattern.match(path)
        if match:
            known = True
            if candidate.method == method:
                # "+" in an outfit key is a plus sign, not a space, so unquote and not unquote_plus.
                return candidate, {k: unquote(v) for k, v in match.groupdict().items()}
    if known:
        raise ApiError(405, "method_not_allowed", "That action is not allowed here.")
    raise not_found("That address does not exist.")


THROTTLED = frozenset(
    {"ThrottlingException", "ProvisionedThroughputExceededException", "RequestLimitExceeded", "SlowDown"}
)


def _where(e: BaseException) -> str:
    """The last frames as ``file:line function``: enough to find the bug, with no values or message text."""
    tail = traceback.extract_tb(e.__traceback__)[-6:]
    return " < ".join(f"{os.path.basename(f.filename)}:{f.lineno} {f.name}" for f in reversed(tail))


def dispatch(
    event: Mapping[str, Any], clients: Clients | None = None, routes: list[Route] | None = None
) -> dict[str, Any]:
    """``routes``: another function's own (admin.py). By default, this API's."""
    started = time.perf_counter()
    context = event.get("requestContext") or {}
    method = str((context.get("http") or {}).get("method") or "GET").upper()
    path = str(event.get("rawPath") or "/").rstrip("/") or "/"
    request_id = str(context.get("requestId") or "")
    headers = {str(k).lower(): str(v) for k, v in (event.get("headers") or {}).items()}
    label = "unmatched"  # the route's pattern once matched: the raw path holds ids
    error_code = None
    try:
        chosen, params = _find(method, path, all_routes() if routes is None else routes)
        label = chosen.path
        claims = _claims(context)
        user_id = str(claims.get("sub") or "")
        if not chosen.public and not user_id:
            raise ApiError(401, "unauthorized", "Please sign in again.")
        resolved = clients or clients_mod.default()
        writes = method not in {"GET", "HEAD"}
        if not chosen.public and writes and not chosen.allow_deleting and db.is_deleting(resolved.store, user_id):
            raise forbidden("This account is being deleted.")
        request = Request(
            method=method,
            path=path,
            params=params,
            query={str(k): str(v) for k, v in (event.get("queryStringParameters") or {}).items()},
            headers=headers,
            raw_body=_body(event),
            user_id=user_id,
            claims=claims,
            request_id=request_id,
        )
        result = chosen.handler(resolved, request)
        out = _response(
            result.status,
            result.body,
            request_id,
            accept_encoding=headers.get("accept-encoding", ""),
            headers=result.headers,
            cookies=result.cookies,
        )
    except ApiError as e:
        error_code = e.code
        out = _error(e, request_id)
    except Exception as e:
        aws = db.error_code(e)
        error_code = "busy" if aws in THROTTLED else "internal"
        log(
            "error",
            "http.internal",
            route=label,
            error=type(e).__name__,
            awsCode=aws[:80],
            where=_where(e),
            requestId=request_id,
        )
        failure = (
            busy() if aws in THROTTLED else ApiError(500, "internal", "Something went wrong. Try again in a moment.")
        )
        out = _error(failure, request_id)
    log(
        "info",
        "http",
        method=method,
        route=label,
        status=out["statusCode"],
        error=error_code,
        ms=round((time.perf_counter() - started) * 1000),
        requestId=request_id,
    )
    return out


def handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    return dispatch(event)
