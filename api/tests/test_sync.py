from __future__ import annotations

from typing import Any

import pytest

from support import B, World, gid
from wardrobe_api import config


def sync(world: World, cursor: str | None = None, **kw: Any) -> Any:
    return world.ok("GET", "/v1/garments", query={"cursor": cursor} if cursor else None, **kw)


def drain(world: World, cursor: str | None = None) -> tuple[list[str], list[str], str, int]:
    seen: list[str] = []
    deleted: list[str] = []
    for pages in range(1, 50):
        page = sync(world, cursor)
        seen += [g["id"] for g in page["garments"]]
        deleted += page["deleted"]
        cursor = page["cursor"]
        if not page["more"]:
            return seen, deleted, cursor, pages
    raise AssertionError("the sync never finished")


def test_first_sync_then_only_changes(world: World) -> None:
    for n in range(3):
        world.garment(n)
        world.wait(1)
    seen, deleted, cursor, _ = drain(world)
    assert (seen, deleted) == ([gid(0), gid(1), gid(2)], [])
    world.wait(60)
    seen, deleted, cursor, _ = drain(world, cursor)
    # One last read of the seconds before the previous answer, then nothing.
    seen, deleted, cursor, _ = drain(world, cursor)
    assert (seen, deleted) == ([], [])

    world.ok("PATCH", f"/v1/garments/{gid(1)}", {"version": 2, "favourite": True})
    world.ok("DELETE", f"/v1/garments/{gid(0)}")
    seen, deleted, cursor, _ = drain(world, cursor)
    assert (seen, deleted) == ([gid(1)], [gid(0)])


@pytest.mark.parametrize("page_size", [None, 1])
def test_paging_reaches_every_item_once(world: World, monkeypatch: pytest.MonkeyPatch, page_size: int | None) -> None:
    monkeypatch.setattr(config, "SYNC_PAGE", 3)
    for n in range(7):
        world.garment(n)  # the same millisecond: order then comes from the id
    world.ok("DELETE", f"/v1/garments/{gid(4)}")
    world.table.page_size = page_size  # DynamoDB may answer in smaller pages than asked
    seen, deleted, _, pages = drain(world)
    assert pages == 3
    assert sorted(seen) == [gid(n) for n in (0, 1, 2, 3, 5, 6)]
    assert deleted == [gid(4)]


def test_exactly_one_full_page_says_there_is_no_more(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "SYNC_PAGE", 2)
    world.garment(1)
    world.garment(2)
    page = sync(world)
    assert (len(page["garments"]), page["more"]) == (2, False)


def test_a_late_index_entry_is_still_picked_up(world: World) -> None:
    world.garment(1)
    cursor = sync(world)["cursor"]
    # Written just before that sync but not yet in the index: its position is in the overlap.
    world.wait(-2)
    world.garment(2)
    world.wait(3)
    assert gid(2) in [g["id"] for g in sync(world, cursor)["garments"]]


def test_users_have_separate_syncs(world: World) -> None:
    world.garment(1)
    world.garment(2, user=B)
    assert [g["id"] for g in sync(world)["garments"]] == [gid(1)]
    mine = sync(world)["cursor"]
    assert [g["id"] for g in sync(world, mine, user=B)["garments"]] == [gid(2)]


@pytest.mark.parametrize("cursor", ["!!", "aGVsbG8", "VSMy", "a"])
def test_bad_cursor(world: World, cursor: str) -> None:
    assert world.call("GET", "/v1/garments", query={"cursor": cursor})[0] == 400


def test_sync_shape(world: World) -> None:
    world.register(1)
    (garment,) = sync(world)["garments"]
    assert set(garment) == {
        "id", "name", "slot", "sub", "hex", "formality", "warmth", "fit", "pattern", "texture",
        "status", "unavailable", "favourite", "createdAt", "updatedAt", "version",
    }  # fmt: skip
    assert isinstance(garment["version"], int)


def test_a_profile_with_no_garments_syncs_as_empty(world: World) -> None:
    world.ok("GET", "/v1/me")  # an item in the table, none in the sync index
    page = world.ok("GET", "/v1/garments")
    assert (page["garments"], page["deleted"], page["more"]) == ([], [], False)
