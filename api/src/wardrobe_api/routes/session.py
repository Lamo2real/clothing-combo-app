"""The signed cookies that let this browser load its own images."""

from __future__ import annotations

from .. import cookies
from ..clients import Clients
from ..http import Request, Response, route


@route("POST", "/v1/session/media")
def start_media(clients: Clients, request: Request) -> Response:
    return Response(204, cookies=cookies.signed(clients, request.user_id))


# Signing out must work while the account is being deleted.
@route("DELETE", "/v1/session/media", allow_deleting=True)
def stop_media(_clients: Clients, _request: Request) -> Response:
    return Response(204, cookies=cookies.cleared())
