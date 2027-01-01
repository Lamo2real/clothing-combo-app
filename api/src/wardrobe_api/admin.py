"""The admin function: who uses the app, and managing their accounts (docs/CONTRACTS.md section 4.5).

It runs apart from the API so that its role can hold the one rule that matters: an admin never reaches what a person
added. The role reads the sign-in service and the PEOPLE partition; profiles, clothes, outfits and photos are denied by
IAM, whatever this code says. That is also why its routes never ask whether the caller is being deleted (that is on the
profile): a caller must be an enabled member of the admin group right now, not only when the token was issued.

Emails are never logged.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any

from botocore.exceptions import ClientError

from . import account, db, http, keys, models, people
from . import clients as clients_mod
from .clients import Clients
from .errors import ApiError, bad_request, busy, conflict, forbidden, not_found
from .http import Request, Response, ok
from .log import log

PAGE = 60  # the most Cognito lists at once
_EMAIL = re.compile(r"[^@\s\"\\]+@[^@\s\"\\]+\.[^@\s\"\\.]+")
_ID = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
_routes: http.Registry = {}


def _cognito(clients: Clients, operation: str, **args: Any) -> dict[str, Any]:
    try:
        return dict(getattr(clients.cognito, operation)(UserPoolId=clients.env["USER_POOL_ID"], **args) or {})
    except ClientError as e:
        code = db.error_code(e)
        if code == "UserNotFoundException":
            raise not_found("That person no longer has an account.") from None
        if code == "UsernameExistsException":
            raise conflict("That email already has an account.", code="exists") from None
        if code == "CodeDeliveryFailureException":
            raise ApiError(502, "not_sent", "The invitation could not be emailed. Check the address.") from None
        if code == "LimitExceededException":
            raise conflict("No more invitations can be emailed today. Try again tomorrow.", code="limit") from None
        if code == "TooManyRequestsException":
            raise ApiError(429, "busy", "Too many requests. Try again in a moment.") from None
        raise


def _admins(clients: Clients) -> set[str]:
    """Usernames of the enabled members of the group, as the sign-in service has them now."""
    found: set[str] = set()
    token: dict[str, str] = {}
    while True:
        page = _cognito(clients, "list_users_in_group", GroupName=people.ADMIN_GROUP, Limit=PAGE, **token)
        found |= {u["Username"] for u in page.get("Users", []) if u.get("Enabled", True)}
        if not page.get("NextToken"):
            return found
        token = {"NextToken": page["NextToken"]}


Handler = Callable[[Clients, Request, set[str]], Response]


def _route(method: str, path: str) -> Callable[[Handler], Handler]:
    """Every route here goes through this check; there is no other way to register one."""

    def register(handler: Handler) -> Handler:
        def checked(clients: Clients, request: Request) -> Response:
            # The token first: it costs nothing and keeps everyone else away from the sign-in service.
            if people.ADMIN_GROUP not in http.groups(request.claims):
                raise forbidden("Only an admin can do that.")
            admins = _admins(clients)
            if str(request.claims.get("username") or request.user_id) not in admins:
                raise forbidden("Only an admin can do that.")
            return handler(clients, request, admins)

        http.route(method, path, allow_deleting=True, registry=_routes)(checked)
        return handler

    return register


# --- people ----------------------------------------------------------------------------------------------------------


def _attributes(user: dict[str, Any]) -> dict[str, str]:
    return {a["Name"]: a["Value"] for a in user.get("Attributes", user.get("UserAttributes", []))}


def _status(user: dict[str, Any], mark: db.Item) -> str:
    if mark.get("closing"):
        return "deleting"
    if not user.get("Enabled", True):
        return "paused"
    return {"FORCE_CHANGE_PASSWORD": "invited", "UNCONFIRMED": "unconfirmed"}.get(user.get("UserStatus", ""), "active")


def _person(user: dict[str, Any], mark: db.Item, admins: set[str]) -> dict[str, Any]:
    return {
        "id": user["Username"],
        "email": _attributes(user).get("email", ""),
        "status": _status(user, mark),
        "admin": user["Username"] in admins,
        "joinedAt": db.iso(user["UserCreateDate"]),
        "seenOn": mark.get("seenOn"),
    }


def _mark(clients: Clients, sub: str) -> db.Item:
    return clients.store.get(keys.PEOPLE_PK, keys.person_sk(sub)) or {}


def _email(value: Any) -> str:
    email = value.strip().lower() if isinstance(value, str) else ""
    if len(email) > 254 or not _EMAIL.fullmatch(email):
        raise bad_request("Enter a whole email address.")
    return email


@_route("GET", "/v1/admin/people")
def list_people(clients: Clients, request: Request, admins: set[str]) -> Response:
    args: dict[str, Any] = {"Limit": PAGE, "AttributesToGet": ["sub", "email"]}
    if cursor := request.query.get("cursor"):
        args["PaginationToken"] = cursor
    if starts := request.query.get("email", "").strip().lower():
        if len(starts) > 254 or not starts.isprintable():
            raise bad_request("That search is not valid.")
        escaped = starts.replace("\\", "\\\\").replace('"', '\\"')
        args["Filter"] = f'email ^= "{escaped}"'
    try:
        page = _cognito(clients, "list_users", **args)
    except ClientError as e:
        if db.error_code(e) == "InvalidParameterException":  # an old or made-up cursor
            raise bad_request("The list could not be read. Start again.") from None
        raise
    users = page.get("Users", [])
    wanted = [(keys.PEOPLE_PK, keys.person_sk(_attributes(u)["sub"])) for u in users]
    marks = {m["sk"]: m for m in clients.store.batch_get(wanted)} if wanted else {}
    return ok(
        {
            "people": [_person(u, marks.get(_attributes(u)["sub"], {}), admins) for u in users],
            "cursor": page.get("PaginationToken"),
        }
    )


@_route("POST", "/v1/admin/people")
def invite(clients: Clients, request: Request, admins: set[str]) -> Response:
    """Cognito emails the address a temporary password. Terms are agreed to when they choose their own."""
    email = _email(models.as_object(request.json(), ("email",)).get("email"))
    made = _cognito(
        clients,
        "admin_create_user",
        Username=email,
        UserAttributes=[{"Name": "email", "Value": email}, {"Name": "email_verified", "Value": "true"}],
        DesiredDeliveryMediums=["EMAIL"],
    )
    log("info", "admin.action", action="invite", requestId=request.request_id)
    return ok(_person(made["User"], {}, admins), 201)


def _target(clients: Clients, request: Request, admins: set[str]) -> tuple[dict[str, Any], str]:
    """Someone else, who is not an admin: no one locks the last admin out from here."""
    username = request.params["id"]
    if not _ID.fullmatch(username):
        raise not_found("That person no longer has an account.")
    user = _cognito(clients, "admin_get_user", Username=username)
    if user["Username"] in admins:
        raise conflict("An admin's account cannot be changed here.", code="admin")
    return user, _attributes(user)["sub"]


@_route("POST", "/v1/admin/people/{id}/{action}")
def act(clients: Clients, request: Request, admins: set[str]) -> Response:
    action = request.params["action"]
    if action not in {"pause", "resume", "invite"}:
        raise not_found("That address does not exist.")
    user, sub = _target(clients, request, admins)
    username = user["Username"]
    mark = _mark(clients, sub)
    status = _status(user, mark)
    if status == "deleting":
        raise conflict("This account is being deleted.", code="deleting")
    if action == "pause":
        # Disabled first, so nobody signs in again between the two.
        _cognito(clients, "admin_disable_user", Username=username)
        _cognito(clients, "admin_user_global_sign_out", Username=username)
    elif action == "resume":
        _cognito(clients, "admin_enable_user", Username=username)
    elif status != "invited":
        raise conflict("They have already joined.", code="joined")
    else:
        # A new temporary password; the old one stops working. This call wants the email, not the id.
        _cognito(
            clients,
            "admin_create_user",
            Username=_attributes(user)["email"],
            MessageAction="RESEND",
            DesiredDeliveryMediums=["EMAIL"],
        )
    log("info", "admin.action", action=action, requestId=request.request_id)
    return ok(_person(_cognito(clients, "admin_get_user", Username=username), mark, admins))


@_route("DELETE", "/v1/admin/people/{id}")
def remove(clients: Clients, request: Request, admins: set[str]) -> Response:
    """Everything of theirs, for good. Needs a password typed in the last minutes, like deleting your own account."""
    http.require_recent_sign_in(clients, request, "Sign in again, then delete this account.")
    user, sub = _target(clients, request, admins)
    username = user["Username"]
    _cognito(clients, "admin_disable_user", Username=username)
    _cognito(clients, "admin_user_global_sign_out", Username=username)
    try:
        account.start(clients, {"job": "close", "userId": sub, "username": username})
    except Exception as e:
        log("error", "account.not_started", error=type(e).__name__, requestId=request.request_id)
        raise busy("Deletion did not start. Try again in a moment.") from None
    # Only now, so the list never says "being deleted" of someone who is not. Asking again is always allowed.
    clients.store.update(keys.PEOPLE_PK, keys.person_sk(sub), {"closing": db.iso(clients.now())})
    log("info", "admin.action", action="delete", requestId=request.request_id)
    return Response(202, {})


def handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    return respond(event, clients_mod.default())


def respond(event: dict[str, Any], clients: Clients) -> dict[str, Any]:
    return http.dispatch(event, clients, http.fixed_first(_routes))
