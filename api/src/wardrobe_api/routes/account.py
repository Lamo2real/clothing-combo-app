"""Delete the account: block it at once, then purge in the account function."""

from __future__ import annotations

from .. import account
from ..clients import Clients
from ..errors import busy
from ..http import Request, Response, require_recent_sign_in, route
from ..log import log


# Allowed while deleting, so a purge that did not start can be asked for again.
@route("DELETE", "/v1/account", allow_deleting=True)
def delete_account(clients: Clients, request: Request) -> Response:
    require_recent_sign_in(clients, request, "Sign in again, then delete your account.")
    sub = request.user_id
    username = str(request.claims.get("username") or sub)
    account.block(clients.store, sub)
    try:
        account.start(clients, {"job": "purge", "userId": sub, "username": username})
    except Exception as e:
        log("error", "account.not_started", error=type(e).__name__, requestId=request.request_id)
        raise busy("Deletion did not start. Try again in a moment.") from None
    try:
        account.lock_out(clients, username)
    except Exception as e:  # the purge does this again
        log("warning", "account.lock_out", error=type(e).__name__, requestId=request.request_id)
    return Response(202, {})  # the web client reads a body from every answer but a 204
