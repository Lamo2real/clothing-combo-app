from __future__ import annotations

from typing import Any
from urllib.parse import quote

import pytest

from support import World, gid

DAY = "2026-12-31"


def outfit(world: World, *numbers: int) -> tuple[list[str], str]:
    ids = [world.garment(n) for n in numbers]
    return ids, "+".join(sorted(ids))


def details(ids: list[str]) -> dict[str, Any]:
    return {"key": "+".join(sorted(ids)), "pieceIds": ids, "score": 91.5, "reason": "Quiet blues"}


def test_marks(world: World) -> None:
    ids, key = outfit(world, 2, 1)
    path = f"/v1/outfits/marks/{key}"
    empty: dict[str, list[Any]] = {"liked": [], "disliked": [], "saved": []}
    assert world.ok("GET", "/v1/outfits/marks") == empty
    assert world.call("PUT", path, {"opinion": "liked"}) == (204, None)
    assert world.ok("GET", "/v1/outfits/marks") == {**empty, "liked": [key]}
    world.ok("PUT", path, {"opinion": "disliked"})
    assert world.ok("GET", "/v1/outfits/marks") == {**empty, "disliked": [key]}
    world.ok("PUT", path, {"saved": True, "outfit": details(ids)})
    assert world.ok("GET", "/v1/outfits/marks") == {**empty, "disliked": [key], "saved": [details(ids)]}
    world.ok("PUT", path, {"opinion": None})
    world.ok("PUT", path, {"opinion": None})
    assert world.ok("GET", "/v1/outfits/marks") == {**empty, "saved": [details(ids)]}
    world.ok("PUT", path, {"saved": False})
    world.ok("PUT", path, {"saved": False})
    assert world.ok("GET", "/v1/outfits/marks") == empty
    assert not [k for k in world.table.items if k[1].startswith("MARK#")], "an empty mark is not kept"


def test_saving_never_removes_a_like(world: World) -> None:
    ids, key = outfit(world, 1, 2)
    path = f"/v1/outfits/marks/{key}"
    world.ok("PUT", path, {"opinion": "liked"})
    world.ok("PUT", path, {"saved": True, "outfit": details(ids)})
    both = {"liked": [key], "disliked": [], "saved": [details(ids)]}
    assert world.ok("GET", "/v1/outfits/marks") == both
    world.ok("PUT", path, {"saved": False})
    assert world.ok("GET", "/v1/outfits/marks") == {**both, "saved": []}
    world.ok("PUT", path, {"opinion": "disliked", "saved": True, "outfit": details(ids)})
    assert world.ok("GET", "/v1/outfits/marks") == {**both, "liked": [], "disliked": [key]}


def test_saved_outfits_are_listed_newest_first_whatever_is_liked_later(world: World) -> None:
    first_ids, first = outfit(world, 1, 2)
    second_ids, second = outfit(world, 3, 4)
    world.ok("PUT", f"/v1/outfits/marks/{first}", {"saved": True, "outfit": details(first_ids)})
    world.wait(1)
    world.ok("PUT", f"/v1/outfits/marks/{second}", {"saved": True, "outfit": details(second_ids)})
    world.wait(1)
    world.ok("PUT", f"/v1/outfits/marks/{first}", {"opinion": "liked"})
    assert [o["key"] for o in world.ok("GET", "/v1/outfits/marks")["saved"]] == [second, first]


@pytest.mark.parametrize("body", [{"opinion": "liked"}, {"opinion": "disliked"}, {"saved": True}])
def test_a_reason_may_be_empty(world: World, body: dict[str, Any]) -> None:
    ids, key = outfit(world, 1, 2)
    sent = {**details(ids), "reason": ""}
    assert world.call("PUT", f"/v1/outfits/marks/{key}", {**body, "outfit": sent}) == (204, None)
    if "saved" in body:
        assert world.ok("GET", "/v1/outfits/marks")["saved"] == [sent]


def test_an_encoded_plus_in_the_path(world: World) -> None:
    _, key = outfit(world, 1, 2)
    world.ok("PUT", f"/v1/outfits/marks/{quote(key, safe='')}", {"opinion": "liked"})
    assert world.ok("GET", "/v1/outfits/marks")["liked"] == [key]


def test_a_mark_outlives_its_pieces_and_can_be_cleared(world: World) -> None:
    ids, key = outfit(world, 1, 2)
    world.ok("PUT", f"/v1/outfits/marks/{key}", {"opinion": "liked"})
    world.ok("DELETE", f"/v1/garments/{ids[0]}")
    assert world.call("PUT", f"/v1/outfits/marks/{key}", {"opinion": "disliked"})[0] == 404
    world.ok("PUT", f"/v1/outfits/marks/{key}", {"opinion": None})
    assert world.ok("GET", "/v1/outfits/marks")["liked"] == []


def test_bad_marks(world: World) -> None:
    ids, key = outfit(world, 1, 2)
    other = gid(3)
    saved = {"saved": True}
    cases: list[tuple[str, dict[str, Any]]] = [
        ("+".join(reversed(key.split("+"))), {"opinion": "liked"}),
        (f"{ids[0]}+{ids[0]}", {"opinion": "liked"}),
        ("abc", {"opinion": "liked"}),
        (key, {}),
        (key, {"mark": "liked"}),
        (key, {"opinion": "loved"}),
        (key, {"opinion": "saved"}),
        (key, {"saved": "yes"}),
        (key, {"saved": None}),
        (key, {"outfit": details(ids)}),
        (key, saved),
        (key, {**saved, "outfit": {**details(ids), "key": other}}),
        (key, {**saved, "outfit": {**details(ids), "pieceIds": [ids[0], other]}}),
        (key, {**saved, "outfit": {**details(ids), "score": 101}}),
        (key, {**saved, "outfit": {**details(ids), "reason": "x" * 201}}),
        (key, {**saved, "outfit": {**details(ids), "reason": None}}),
    ]
    for path_key, body in cases:
        assert world.call("PUT", f"/v1/outfits/marks/{path_key}", body)[0] == 400, body
    assert world.ok("GET", "/v1/outfits/marks") == {"liked": [], "disliked": [], "saved": []}


def test_wear(world: World) -> None:
    ids, _ = outfit(world, 1, 2)
    assert world.ok("PUT", f"/v1/wear/{DAY}", {"pieceIds": ids}) == {"day": DAY, "pieceIds": ids}
    world.ok("PUT", "/v1/wear/2026-12-01", {"pieceIds": ids[:1]})
    world.ok("PUT", f"/v1/wear/{DAY}", {"pieceIds": ids[1:]})  # the day is replaced
    assert world.ok("GET", "/v1/wear") == {
        "events": [{"day": "2026-12-01", "pieceIds": ids[:1]}, {"day": DAY, "pieceIds": ids[1:]}]
    }
    assert world.ok("GET", "/v1/wear", query={"from": "2026-12-02"}) == {"events": [{"day": DAY, "pieceIds": ids[1:]}]}
    assert world.call("DELETE", f"/v1/wear/{DAY}") == (204, None)
    assert world.call("DELETE", f"/v1/wear/{DAY}") == (204, None)
    assert [e["day"] for e in world.ok("GET", "/v1/wear")["events"]] == ["2026-12-01"]


def test_wear_reads_every_page(world: World) -> None:
    ids, _ = outfit(world, 1)
    for n in range(1, 6):
        world.ok("PUT", f"/v1/wear/2026-12-0{n}", {"pieceIds": ids})
    world.table.page_size = 2
    assert len(world.ok("GET", "/v1/wear")["events"]) == 5


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("PUT", "/v1/wear/2026-13-01", {"pieceIds": [gid(1)]}),
        ("PUT", "/v1/wear/today", {"pieceIds": [gid(1)]}),
        ("PUT", f"/v1/wear/{DAY}", {"pieceIds": []}),
        ("PUT", f"/v1/wear/{DAY}", {"pieceIds": [gid(1), gid(1)]}),
        ("PUT", f"/v1/wear/{DAY}", {"pieceIds": [gid(n) for n in range(17)]}),
        ("DELETE", "/v1/wear/20261231", None),
    ],
)
def test_bad_wear(world: World, method: str, path: str, body: dict[str, Any] | None) -> None:
    world.garment(1)
    assert world.call(method, path, body)[0] == 400


def test_bad_from(world: World) -> None:
    assert world.call("GET", "/v1/wear", query={"from": "yesterday"})[0] == 400
