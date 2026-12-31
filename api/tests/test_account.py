from __future__ import annotations

import json
from typing import Any

import pytest

from service_fakes import ServiceWorld
from support import A, B, gid, photo
from wardrobe_api import account, config, keys

USERNAME = "name-of-a"
PHOTOS = [keys.upload_key(A, gid(1), "front", "u1"), keys.image_key(A, gid(1), "thumb", "1")]


@pytest.fixture
def waits(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """Records the purge's wait instead of sleeping."""
    seen: list[float] = []
    monkeypatch.setattr(account, "sleep", seen.append)
    return seen


@pytest.fixture
def world() -> ServiceWorld:
    made = ServiceWorld()
    made.cognito.users = {USERNAME: "enabled", B: "enabled"}
    for user in (A, B):
        made.garment(1, user=user)
        made.garment(2, user=user)
        made.ok("DELETE", f"/v1/garments/{gid(2)}", user=user)  # leaves a tombstone
        made.ok("PUT", "/v1/wear/2026-12-30", {"pieceIds": [gid(1)]}, user=user)
        made.ok("PATCH", "/v1/me", {"settings": {"place": {"lat": 59.9, "lon": 10.8}}}, user=user)
        for key in (keys.upload_key(user, gid(1), "front", "u1"), keys.image_key(user, gid(1), "thumb", "1")):
            made.s3.objects[key] = b"x"
        made.s3.objects[keys.export_key(user, "e1", account.EXPORT_NAME)] = b"zip"
    return made


def delete(world: ServiceWorld, *, age: float = 0, user: str = A) -> dict[str, Any]:
    claims = {
        "auth_time": int(world.now().timestamp() - age),
        "iat": int(world.now().timestamp()),
        "username": USERNAME if user == A else user,
    }
    return world.signed_in("DELETE", "/v1/account", user=user, **claims)


def of(world: ServiceWorld, user: str) -> tuple[dict[Any, Any], dict[str, bytes]]:
    items = {k: v for k, v in world.table.items.items() if k[0] == keys.user_pk(user)}
    return items, {k: v for k, v in world.s3.objects.items() if f"/{user}/" in k}


def marker(world: ServiceWorld) -> dict[str, Any]:
    found = world.table.item(keys.user_pk(A), keys.PROFILE_SK)
    assert found is not None
    return found


def purge(world: ServiceWorld) -> None:
    account.run(world.lambda_.jobs[-1], world.clients)


def assert_gone(world: ServiceWorld) -> None:
    items, objects = of(world, A)
    assert objects == {}
    assert list(items) == [(keys.user_pk(A), keys.PROFILE_SK)]
    assert set(marker(world)) == {"pk", "sk", "deleting", "purgedAt"}
    assert USERNAME not in world.cognito.users


def test_delete_blocks_first_then_starts_the_purge(world: ServiceWorld) -> None:
    out = delete(world)
    assert (out["statusCode"], out["body"]) == (202, "{}")
    assert marker(world)["deleting"]
    assert world.lambda_.jobs == [{"job": "purge", "userId": A, "username": USERNAME}]
    assert world.cognito.calls == [("sign_out", USERNAME), ("disable", USERNAME)]


@pytest.mark.parametrize("age", [301, 3600, -120])
def test_an_older_token_is_refused_and_nothing_happens(world: ServiceWorld, age: float) -> None:
    before = of(world, A)
    out = delete(world, age=age)
    assert out["statusCode"] == 403
    assert json.loads(out["body"])["error"]["code"] == "sign_in_again"
    assert of(world, A) == before
    assert (world.lambda_.jobs, world.cognito.calls) == ([], [])


@pytest.mark.parametrize("auth_time", [None, "", "soon", "nan"])
def test_a_token_without_a_usable_sign_in_time_is_refused(world: ServiceWorld, auth_time: str | None) -> None:
    claims: dict[str, Any] = {"iat": int(world.now().timestamp())}  # a token just issued is not a sign-in
    claims.update({} if auth_time is None else {"auth_time": auth_time})
    assert world.signed_in("DELETE", "/v1/account", **claims)["statusCode"] == 403
    assert world.lambda_.jobs == []


def test_a_token_five_minutes_old_is_still_accepted(world: ServiceWorld) -> None:
    assert delete(world, age=300)["statusCode"] == 202


def test_the_purge_removes_everything_of_this_user_and_nobody_elses(
    world: ServiceWorld, waits: list[float], capsys: pytest.CaptureFixture[str]
) -> None:
    others = of(world, B)
    delete(world)
    world.wait(5)
    purge(world)
    assert_gone(world)
    assert of(world, B) == others
    assert world.cognito.users == {B: "enabled"}
    assert waits == [config.UPLOAD_EXPIRES_S + account.LATE_UPLOAD_MARGIN_S - 5]
    logged = capsys.readouterr().out
    assert USERNAME not in logged
    assert A not in logged


def test_an_upload_that_lands_during_the_wait_is_removed_too(
    world: ServiceWorld, monkeypatch: pytest.MonkeyPatch
) -> None:
    late = keys.image_key(A, gid(1), "atlas", "late")

    def arrives(seconds: float) -> None:
        world.s3.objects[late] = b"x"
        world.wait(seconds)

    monkeypatch.setattr(account, "sleep", arrives)
    delete(world)
    purge(world)
    assert late not in world.s3.objects
    assert_gone(world)


def break_s3(world: ServiceWorld) -> None:
    world.s3.fail_deletes = True


def break_table(world: ServiceWorld) -> None:
    deleted: list[str] = []

    def fail_on_third(operation: str) -> None:
        if operation == "delete_item":
            deleted.append(operation)
            if len(deleted) == 3:
                raise RuntimeError("table is down")

    world.table.hook = fail_on_third


def break_sign_out(world: ServiceWorld) -> None:
    world.cognito.failing = {"sign_out"}


def break_user_delete(world: ServiceWorld) -> None:
    world.cognito.failing = {"delete"}


def repair(world: ServiceWorld) -> None:
    world.s3.fail_deletes = False
    world.table.hook = None
    world.cognito.failing = set()


@pytest.mark.parametrize("fault", [break_s3, break_table, break_sign_out, break_user_delete])
def test_a_purge_that_fails_half_way_stays_blocked_and_finishes_when_run_again(
    world: ServiceWorld, waits: list[float], fault: Any
) -> None:
    others = of(world, B)
    delete(world)
    since = marker(world)["deleting"]
    fault(world)
    with pytest.raises(RuntimeError, match="the account job failed"):
        purge(world)
    repair(world)
    assert USERNAME in world.cognito.users  # the last thing to go
    assert "purgedAt" not in marker(world)
    assert world.call("GET", "/v1/me")[0] == 403
    assert world.call("PATCH", "/v1/me", {"onboarded": True})[0] == 403

    world.wait(60)
    purge(world)
    assert_gone(world)
    assert of(world, B) == others
    assert marker(world)["deleting"] == since


def test_running_a_finished_purge_again_changes_nothing_and_does_not_wait(
    world: ServiceWorld, waits: list[float]
) -> None:
    delete(world)
    purge(world)
    world.wait(3600)
    waits.clear()
    purge(world)
    assert_gone(world)
    assert waits == []


def test_an_unblocked_account_is_never_purged(world: ServiceWorld, waits: list[float]) -> None:
    before = of(world, A)
    account.run({"job": "purge", "userId": A, "username": USERNAME}, world.clients)
    account.run({"job": "other", "userId": A}, world.clients)
    account.run({}, world.clients)
    assert of(world, A) == before
    assert world.cognito.calls == []


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "/v1/me", None),
        ("PATCH", "/v1/me", {"onboarded": True}),
        ("POST", "/v1/garments/batch", {"garments": [{"id": gid(9), "sides": [photo(content="nine")]}]}),
        ("PUT", "/v1/wear/2026-12-31", {"pieceIds": [gid(1)]}),
        ("POST", "/v1/session/media", None),
        ("POST", "/v1/export", None),
    ],
)
def test_a_token_that_outlives_the_account_is_refused_and_recreates_nothing(
    world: ServiceWorld, waits: list[float], method: str, path: str, body: Any
) -> None:
    delete(world)
    purge(world)
    before = of(world, A)
    assert world.call(method, path, body)[0] == 403
    assert of(world, A) == before


def test_delete_can_be_asked_again_when_the_purge_did_not_start(world: ServiceWorld) -> None:
    world.lambda_.fail = True
    assert delete(world)["statusCode"] == 503
    assert marker(world)["deleting"]
    assert world.cognito.users[USERNAME] == "enabled"  # they can still sign in and ask again
    world.lambda_.fail = False
    assert delete(world)["statusCode"] == 202
    assert len(world.lambda_.jobs) == 1


def test_a_sign_out_that_fails_does_not_stop_the_deletion(world: ServiceWorld) -> None:
    world.cognito.failing = {"sign_out"}
    assert delete(world)["statusCode"] == 202
    assert len(world.lambda_.jobs) == 1


def test_deleting_blocks_only_the_caller(world: ServiceWorld) -> None:
    delete(world)
    assert world.call("PATCH", "/v1/me", {"onboarded": True}, user=B)[0] == 200
