from __future__ import annotations

import base64
import gzip
import json
from typing import Any

import pytest

from support import World, event, gid
from wardrobe_api import http
from wardrobe_api.log import log


def test_health_needs_no_sign_in(world: World) -> None:
    assert world.call("GET", "/v1/health", user=None) == (200, {"ok": True, "version": "test"})


def test_every_other_route_needs_sign_in(world: World) -> None:
    for found in http.all_routes():
        if found.public:
            continue
        path = found.path.replace("{id}", gid(1)).replace("{key}", gid(1)).replace("{day}", "2026-12-31")
        status, body = world.call(found.method, path, {}, user=None)
        assert (status, body["error"]["code"]) == (401, "unauthorized"), found.path
    assert world.table.items == {}


def test_error_shape_and_request_id(world: World) -> None:
    out = world.raw("GET", "/v1/nowhere")
    assert out["statusCode"] == 404
    assert json.loads(out["body"]) == {
        "error": {"code": "not_found", "message": "That address does not exist.", "requestId": "req-1"}
    }
    assert out["headers"]["x-request-id"] == "req-1"
    assert out["headers"]["cache-control"] == "no-store"
    assert world.call("DELETE", "/v1/me")[0] == 405


@pytest.mark.parametrize("raw", ["{", "[1]", '{"style": NaN}', "[" * 20000, '"text"'])
def test_bad_json_is_a_400(world: World, raw: str) -> None:
    status, body = world.call("PATCH", "/v1/me", raw=raw)
    assert (status, body["error"]["code"]) == (400, "bad_request")


def test_too_large_body(world: World) -> None:
    assert world.call("PATCH", "/v1/me", raw=" " * (70 * 1024))[0] == 413


def test_base64_body(world: World) -> None:
    sent = event("PATCH", "/v1/me", raw=base64.b64encode(b'{"onboarded": true}').decode())
    sent["isBase64Encoded"] = True
    assert json.loads(http.dispatch(sent, world.clients)["body"])["onboarded"] is True


def test_long_answers_are_gzipped_when_asked(world: World) -> None:
    for n in range(5):
        world.garment(n)
    out = world.raw("GET", "/v1/garments", headers={"Accept-Encoding": "gzip, br"})
    assert out["headers"]["content-encoding"] == "gzip"
    assert out["isBase64Encoded"]
    assert len(json.loads(gzip.decompress(base64.b64decode(out["body"])))["garments"]) == 5
    assert "content-encoding" not in world.raw("GET", "/v1/garments")["headers"]
    assert "content-encoding" not in world.raw("GET", "/v1/health", headers={"accept-encoding": "gzip"})["headers"]


def test_unexpected_errors_hide_and_do_not_log_details(world: World, capsys: pytest.CaptureFixture[str]) -> None:
    def boom(operation: str) -> None:
        raise RuntimeError("private detail from a request")

    world.table.hook = boom
    status, body = world.call("GET", "/v1/me")
    assert (status, body["error"]["code"]) == (500, "internal")
    logged = capsys.readouterr().out
    assert "RuntimeError" in logged
    assert "private detail" not in logged + json.dumps(body)


def test_logs_hold_route_patterns_not_ids_or_users(world: World, capsys: pytest.CaptureFixture[str]) -> None:
    piece = world.garment(1)
    capsys.readouterr()
    world.ok(
        "PATCH",
        f"/v1/garments/{piece}",
        {"version": 2, "name": "Secret name"},
        headers={"authorization": "Bearer abc.def"},
    )
    lines = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert [(line["route"], line["status"]) for line in lines] == [("/v1/garments/{id}", 200)]
    text = json.dumps(lines)
    for private in (piece, "user-a", "Secret name", "abc.def"):
        assert private not in text


def test_log_drops_fields_that_could_hold_personal_data(capsys: pytest.CaptureFixture[str]) -> None:
    fields: dict[str, Any] = dict.fromkeys(("email", "token", "sub", "userId", "url", "body", "photo"), "x")
    log("info", "event", count=2, **fields)
    assert set(json.loads(capsys.readouterr().out)) == {"level", "event", "ts", "count"}


def test_a_route_cannot_be_registered_twice() -> None:
    http.all_routes()
    with pytest.raises(RuntimeError, match="twice"):
        http.route("GET", "/v1/me")(lambda _clients, _request: http.no_content())


def test_throttling_is_a_503(world: World) -> None:
    from fakes import client_error

    def throttle(operation: str) -> None:
        raise client_error("ThrottlingException")

    world.table.hook = throttle
    status, body = world.call("GET", "/v1/me")
    assert (status, body["error"]["code"]) == (503, "busy")


def test_writes_are_refused_while_the_account_is_being_deleted(world: World) -> None:
    piece = world.garment(1)
    world.clients.store.update("USER#user-a", "PROFILE", {"deleting": True})
    for method, path, body in [
        ("PATCH", "/v1/me", {"onboarded": True}),
        ("PATCH", f"/v1/garments/{piece}", {"version": 2, "favourite": True}),
        ("PUT", "/v1/wear/2026-12-31", {"pieceIds": [piece]}),
    ]:
        assert world.call(method, path, body)[0] == 403
    assert world.call("GET", "/v1/me")[0] == 403
