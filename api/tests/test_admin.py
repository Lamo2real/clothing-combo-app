"""The admin function. ``Fenced`` is its IAM role: any read or write outside PEOPLE, and any photo, fails the test."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

import pytest

from fakes import client_error
from service_fakes import SERVICE_ENV, FakeLambda, ServiceWorld
from support import event, gid
from wardrobe_api import account, admin, keys
from wardrobe_api.clients import Clients

OWNER = "00000000-0000-4000-8000-000000000001"
ANNA = "00000000-0000-4000-8000-000000000002"
NEW = "00000000-0000-4000-8000-000000000003"


class Directory:
    """The sign-in service as the admin function sees it. Checks the argument names of each call."""

    def __init__(self) -> None:
        self.users: dict[str, dict[str, Any]] = {}
        self.admins = {OWNER}
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.fail: dict[str, str] = {}
        for who, email in ((OWNER, "owner@example.invalid"), (ANNA, "anna@example.invalid")):
            self.add(who, email)

    def add(self, who: str, email: str, status: str = "CONFIRMED") -> dict[str, Any]:
        self.users[who] = {
            "Username": who,
            "Enabled": True,
            "UserStatus": status,
            "UserCreateDate": datetime(2026, 12, 30, tzinfo=UTC),
            "Attributes": [{"Name": "sub", "Value": who}, {"Name": "email", "Value": email}],
        }
        return self.users[who]

    def _note(self, operation: str, args: dict[str, Any]) -> None:
        assert args.pop("UserPoolId") == "pool"
        self.calls.append((operation, args))
        if code := self.fail.get(operation):
            raise client_error(code)

    def _user(self, name: str) -> dict[str, Any]:
        if name not in self.users:
            raise client_error("UserNotFoundException")
        return self.users[name]

    def list_users_in_group(self, **args: Any) -> dict[str, Any]:
        self._note("group", args)
        assert args["GroupName"] == "admin"
        return {"Users": [self.users[a] for a in sorted(self.admins)]}

    def list_users(self, **args: Any) -> dict[str, Any]:
        self._note("list", args)
        return {"Users": list(self.users.values()), "PaginationToken": "more"}

    def admin_get_user(self, **args: Any) -> dict[str, Any]:
        self._note("get", args)
        found = dict(self._user(args["Username"]))
        found["UserAttributes"] = found.pop("Attributes")
        return found

    def admin_create_user(self, **args: Any) -> dict[str, Any]:
        self._note("create", args)
        assert "@" in args["Username"]  # with email as the sign-in name, Cognito refuses an id here
        if args.get("MessageAction") == "RESEND":
            return {}
        return {"User": self.add(NEW, args["Username"], "FORCE_CHANGE_PASSWORD")}

    def admin_disable_user(self, **args: Any) -> dict[str, Any]:
        self._note("disable", args)
        self._user(args["Username"])["Enabled"] = False
        return {}

    def admin_enable_user(self, **args: Any) -> dict[str, Any]:
        self._note("enable", args)
        self._user(args["Username"])["Enabled"] = True
        return {}

    def admin_user_global_sign_out(self, **args: Any) -> dict[str, Any]:
        self._note("sign_out", args)
        return {}

    def admin_delete_user(self, **args: Any) -> dict[str, Any]:
        self._note("delete", args)
        del self.users[args["Username"]]
        return {}


class Fenced:
    """The table behind the role's condition on the leading key."""

    def __init__(self, table: Any) -> None:
        self.table = table
        self.meta = self
        self.client = self
        self.name = table.name

    def get_item(self, **args: Any) -> Any:
        assert args["Key"]["pk"] == keys.PEOPLE_PK
        return self.table.get_item(**args)

    def update_item(self, **args: Any) -> Any:
        assert args["Key"]["pk"] == keys.PEOPLE_PK
        return self.table.update_item(**args)

    def batch_get_item(self, **args: Any) -> Any:
        assert all(k["pk"] == keys.PEOPLE_PK for r in args["RequestItems"].values() for k in r["Keys"])
        return self.table.meta.client.batch_get_item(**args)


class AdminWorld(ServiceWorld):
    def __init__(self) -> None:
        super().__init__()
        self.directory = Directory()
        self.lambda_ = FakeLambda()
        self.admin_clients = Clients(
            env=SERVICE_ENV,
            now=self.now,
            table=Fenced(self.table),
            cognito=self.directory,
            lambda_=self.lambda_,
            s3=None,
        )

    def ask(
        self, method: str, path: str, body: Any = None, *, user: str | None = OWNER, query: Any = None, **claims: Any
    ) -> tuple[int, Any]:
        sent = event(method, f"/v1/admin{path}", body, user=user, query=query)
        if user:
            held = {"username": user, "cognito:groups": "[admin]", "auth_time": str(int(self.now().timestamp()))}
            sent["requestContext"]["authorizer"]["jwt"]["claims"].update({**held, **claims})
        out = admin.respond(sent, self.admin_clients)
        return out["statusCode"], json.loads(out["body"]) if out["body"] else None

    def did(self) -> list[str]:
        return [name for name, _ in self.directory.calls if name not in {"group", "get"}]


@pytest.fixture
def world() -> AdminWorld:
    made = AdminWorld()
    made.ok("GET", "/v1/me", user=ANNA)
    made.garment(1, user=ANNA)
    made.ok("PATCH", "/v1/me", {"settings": {"place": {"lat": 59.9, "lon": 10.8}}}, user=ANNA)
    return made


EVERY = [
    ("GET", "/people", None),
    ("POST", "/people", {"email": "new@example.invalid"}),
    ("POST", f"/people/{ANNA}/pause", None),
    ("POST", f"/people/{ANNA}/resume", None),
    ("POST", f"/people/{ANNA}/invite", None),
    ("DELETE", f"/people/{ANNA}", None),
]


def test_every_route_is_listed_above() -> None:
    assert len(admin._routes) == 4
    assert all(path.startswith("/v1/admin/") for _, path in admin._routes)


@pytest.mark.parametrize(("method", "path", "body"), EVERY)
def test_only_a_current_admin_gets_in(world: AdminWorld, method: str, path: str, body: Any) -> None:
    for groups in ("", "[]", "[administrators]", "[not-admin other]"):
        assert world.ask(method, path, body, user=ANNA, **{"cognito:groups": groups})[0] == 403
    assert world.directory.calls == []  # refused on the token alone
    assert world.ask(method, path, body, user=None)[0] == 401
    # A token from before they were removed from the group, and an admin whose account is paused.
    assert world.ask(method, path, body, user=ANNA)[0] == 403
    world.directory.users[OWNER]["Enabled"] = False
    assert world.ask(method, path, body)[0] == 403
    assert (world.did(), world.lambda_.jobs) == ([], [])


def test_the_list_says_who_and_when_and_nothing_they_added(world: AdminWorld) -> None:
    status, page = world.ask("GET", "/people")
    assert status == 200
    assert page["cursor"] == "more"
    assert page["people"] == [
        {
            "id": OWNER,
            "email": "owner@example.invalid",
            "status": "active",
            "admin": True,
            "joinedAt": "2026-12-30T00:00:00.000Z",
            "seenOn": None,
        },
        {
            "id": ANNA,
            "email": "anna@example.invalid",
            "status": "active",
            "admin": False,
            "joinedAt": "2026-12-30T00:00:00.000Z",
            "seenOn": "2026-12-31",
        },
    ]


def test_the_people_partition_never_holds_more_than_dates(world: AdminWorld) -> None:
    account.block(world.clients.store, ANNA)
    items = [v for (pk, _), v in world.table.items.items() if pk == keys.PEOPLE_PK]
    assert items
    assert all(set(item) <= {"pk", "sk", "seenOn", "closing"} for item in items)


def test_search_and_pages_are_passed_on_and_quotes_cannot_escape(world: AdminWorld) -> None:
    world.ask("GET", "/people", query={"cursor": "abc", "email": ' An"na\\ '})
    args = world.directory.calls[-1][1]
    assert args["PaginationToken"] == "abc"
    assert args["Filter"] == 'email ^= "an\\"na\\\\"'
    world.directory.fail["list"] = "InvalidParameterException"
    assert world.ask("GET", "/people", query={"cursor": "made-up"})[0] == 400


def test_an_invitation(world: AdminWorld) -> None:
    status, person = world.ask("POST", "/people", {"email": "  New@Example.invalid "})
    assert (status, person["email"], person["status"]) == (201, "new@example.invalid", "invited")
    assert world.ask("POST", f"/people/{NEW}/invite")[0] == 200
    resent = [args for name, args in world.directory.calls if name == "create"][-1]
    assert (resent["Username"], resent["MessageAction"]) == ("new@example.invalid", "RESEND")
    assert world.ask("POST", f"/people/{ANNA}/invite")[0] == 409


@pytest.mark.parametrize(
    "email", ["", "anna", "a@b", "a b@c.de", 'a"@b.co', "a@b.co,c@d.co@", None, 1, "a" * 250 + "@b.co"]
)
def test_an_address_that_is_not_one_is_refused(world: AdminWorld, email: Any) -> None:
    assert world.ask("POST", "/people", {"email": email})[0] == 400
    assert world.did() == []


@pytest.mark.parametrize(
    ("code", "status"),
    [("UsernameExistsException", 409), ("CodeDeliveryFailureException", 502), ("LimitExceededException", 409)],
)
def test_an_invitation_that_fails_says_why(world: AdminWorld, code: str, status: int) -> None:
    world.directory.fail["create"] = code
    assert world.ask("POST", "/people", {"email": "new@example.invalid"})[0] == status


def test_pausing_and_resuming(world: AdminWorld) -> None:
    status, person = world.ask("POST", f"/people/{ANNA}/pause")
    assert (status, person["status"]) == (200, "paused")
    assert world.did() == ["disable", "sign_out"]
    assert world.ask("POST", f"/people/{ANNA}/resume")[1]["status"] == "active"


@pytest.mark.parametrize(("method", "path"), [("POST", "/pause"), ("POST", "/resume"), ("DELETE", "")])
def test_an_admin_is_never_locked_out_or_deleted_here(world: AdminWorld, method: str, path: str) -> None:
    assert world.ask(method, f"/people/{OWNER}{path}")[0] == 409
    assert (world.did(), world.lambda_.jobs) == ([], [])


@pytest.mark.parametrize("who", ["anna@example.invalid", "x", ANNA.replace("2", "9")])
def test_someone_unknown_is_not_found(world: AdminWorld, who: str) -> None:
    assert world.ask("POST", f"/people/{who}/pause")[0] == 404
    assert world.ask("POST", f"/people/{ANNA}/promote")[0] == 404


def test_deleting_needs_a_recent_sign_in(world: AdminWorld) -> None:
    status, out = world.ask("DELETE", f"/people/{ANNA}", auth_time=str(int(world.now().timestamp()) - 301))
    assert (status, out["error"]["code"]) == (403, "sign_in_again")
    assert (world.did(), world.lambda_.jobs) == ([], [])


def test_deleting_locks_them_out_at_once_and_then_removes_everything(
    world: AdminWorld, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(account, "sleep", lambda _: None)
    world.s3.objects[keys.image_key(ANNA, gid(1), "thumb", "1")] = b"x"
    assert world.ask("DELETE", f"/people/{ANNA}")[0] == 202
    assert world.did() == ["disable", "sign_out"]
    assert world.ask("GET", "/people")[1]["people"][1]["status"] == "deleting"
    assert world.ask("POST", f"/people/{ANNA}/resume")[0] == 409

    world.clients = Clients(
        env=SERVICE_ENV, now=world.now, table=world.table, s3=world.s3, cognito=world.directory, lambda_=world.lambda_
    )
    account.run(world.lambda_.jobs[-1], world.clients)
    assert ANNA not in world.directory.users
    assert [k for k in world.table.items if ANNA in "".join(k)] == [(keys.user_pk(ANNA), keys.PROFILE_SK)]
    assert not [k for k in world.s3.objects if ANNA in k]
    logged = capsys.readouterr().out
    assert "anna@" not in logged
    assert ANNA not in logged


def test_a_deletion_that_did_not_start_is_not_listed_as_one_and_can_be_asked_again(world: AdminWorld) -> None:
    def status() -> str:
        return str(world.ask("GET", "/people")[1]["people"][1]["status"])

    world.directory.fail["disable"] = "TooManyRequestsException"
    assert world.ask("DELETE", f"/people/{ANNA}")[0] == 429
    assert (status(), world.lambda_.jobs) == ("active", [])
    world.directory.fail.clear()
    world.lambda_.fail = True
    assert world.ask("DELETE", f"/people/{ANNA}")[0] == 503
    assert status() == "paused"
    world.lambda_.fail = False
    for _ in range(2):  # again too, for a job that gave up
        assert world.ask("DELETE", f"/people/{ANNA}")[0] == 202
    assert status() == "deleting"


def test_the_ordinary_api_has_no_admin_routes(world: AdminWorld) -> None:
    out = world.signed_in("GET", "/v1/admin/people", user=OWNER, **{"cognito:groups": "[admin]"})
    assert out["statusCode"] == 404


def test_me_says_who_is_an_admin(world: AdminWorld) -> None:
    def me(groups: str) -> Any:
        return json.loads(world.signed_in("GET", "/v1/me", user=OWNER, **{"cognito:groups": groups})["body"])["admin"]

    assert (me("[admin]"), me("[other admin]"), me("[admins]"), me("")) == (True, True, False, False)
