"""User B calls every route with user A's ids. A's data never changes and never shows."""

from __future__ import annotations

import copy
from typing import Any

import pytest

from support import A, B, World, gid, photo
from wardrobe_api import http

MINE = (gid(1), gid(2))
KEY = "+".join(MINE)
DAY = "2026-12-31"
MODULES = tuple(f"wardrobe_api.routes.{name}" for name in ("me", "garments", "marks", "wear"))

# route -> (path, body, what B gets)
CASES: dict[tuple[str, str], tuple[str, Any, int]] = {
    ("GET", "/v1/health"): ("/v1/health", None, 200),
    ("GET", "/v1/me"): ("/v1/me", None, 200),
    ("PATCH", "/v1/me"): ("/v1/me", {"onboarded": True}, 200),
    ("POST", "/v1/garments/batch"): (
        "/v1/garments/batch",
        {"garments": [{"id": MINE[0], "sides": [photo(content="photo-1")]}]},
        200,
    ),
    ("GET", "/v1/garments"): ("/v1/garments", None, 200),
    ("PATCH", "/v1/garments/{id}"): (f"/v1/garments/{MINE[0]}", {"version": 3, "name": "Taken"}, 404),
    ("DELETE", "/v1/garments/{id}"): (f"/v1/garments/{MINE[0]}", None, 404),
    ("POST", "/v1/garments/{id}/uploads"): (f"/v1/garments/{MINE[0]}/uploads", {"sides": [photo(content="x")]}, 404),
    ("DELETE", "/v1/garments/{id}/uploads"): (f"/v1/garments/{MINE[0]}/uploads", None, 404),
    ("POST", "/v1/garments/{id}/bake"): (f"/v1/garments/{MINE[0]}/bake", None, 404),
    ("POST", "/v1/garments/{id}/baked"): (
        f"/v1/garments/{MINE[0]}/baked",
        {"bakeId": "0" * 24, "landmarks": {}, "hex": "#000000"},
        404,
    ),
    ("POST", "/v1/garments/{id}/retry"): (f"/v1/garments/{MINE[0]}/retry", None, 404),
    ("GET", "/v1/outfits/marks"): ("/v1/outfits/marks", None, 200),
    ("PUT", "/v1/outfits/marks/{key}"): (f"/v1/outfits/marks/{KEY}", {"opinion": "liked"}, 404),
    ("GET", "/v1/wear"): ("/v1/wear", None, 200),
    ("PUT", "/v1/wear/{day}"): (f"/v1/wear/{DAY}", {"pieceIds": list(MINE)}, 404),
    ("DELETE", "/v1/wear/{day}"): (f"/v1/wear/{DAY}", None, 204),
}


def test_every_route_of_these_modules_has_a_case() -> None:
    registered = {(r.method, r.path) for r in http.all_routes() if r.handler.__module__ in MODULES}
    assert registered == set(CASES)


def of_user_a(world: World) -> Any:
    items = {k: v for k, v in world.table.items.items() if k[0] == f"USER#{A}"}
    objects = {k: v for k, v in world.s3.objects.items() if f"/{A}/" in k}
    return copy.deepcopy((items, objects))


def populate(world: World) -> None:
    for n in (1, 2):
        world.garment(n)
    world.set_status(1, "failed")
    world.s3.put_object(Bucket="media", Key=f"img/{A}/{MINE[0]}/thumb-1.webp", Body=b"x")
    world.ok("PUT", f"/v1/outfits/marks/{KEY}", {"opinion": "liked"})
    world.ok("PUT", f"/v1/wear/{DAY}", {"pieceIds": list(MINE)})


@pytest.mark.parametrize("case", list(CASES), ids=lambda c: f"{c[0]} {c[1]}")
def test_user_b_cannot_touch_or_see_user_a(world: World, case: tuple[str, str]) -> None:
    populate(world)
    before = of_user_a(world)
    sent = len(world.sqs.sent)
    path, body, expected = CASES[case]
    out = world.raw(case[0], path, body, user=B)
    status, answer = world.call(case[0], path, body, user=B)
    assert out["statusCode"] == expected
    assert status in {expected, 204}
    assert of_user_a(world) == before
    assert len(world.sqs.sent) == sent
    text = str(answer)
    assert A not in text
    if case != ("POST", "/v1/garments/batch"):  # there B made an item of their own with the same id
        assert not any(piece in text for piece in MINE)


def test_the_same_id_and_photo_give_b_their_own_item(world: World) -> None:
    populate(world)
    result = world.register(1, photo(content="photo-1"), user=B)
    assert result["ok"]
    assert result["uploads"][0]["post"]["fields"]["key"].startswith(f"in/{B}/")
    assert world.ok("GET", "/v1/outfits/marks", user=B) == {"liked": [], "disliked": [], "saved": []}
    assert world.ok("GET", "/v1/wear", user=B) == {"events": []}


def test_clearing_a_mark_on_someone_elses_outfit_is_404(world: World) -> None:
    populate(world)
    for clear in ({"opinion": None}, {"saved": False}):
        assert world.call("PUT", f"/v1/outfits/marks/{KEY}", clear, user=B)[0] == 404
    assert world.ok("GET", "/v1/outfits/marks")["liked"] == [KEY]
