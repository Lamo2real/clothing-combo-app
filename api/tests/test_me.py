from __future__ import annotations

from typing import Any

import pytest

from support import World


def test_profile_is_created_on_first_use(world: World) -> None:
    me = world.ok("GET", "/v1/me")
    assert me == {
        "userId": "user-a",
        "style": None,
        "onboarded": False,
        "settings": {
            "theme": "auto",
            "sounds": True,
            "haptics": True,
            "occasion": "everyday",
            "place": None,
        },
        "usage": {"garments": 0, "photosToday": 0},
        "limits": {"garments": 1500, "photosPerDay": 800},
    }
    assert world.ok("GET", "/v1/me") == me
    assert list(world.table.items) == [("USER#user-a", "PROFILE")]


def test_patch_merges_settings_and_rounds_the_place(world: World) -> None:
    world.ok("PATCH", "/v1/me", {"style": "old-money", "settings": {"theme": "dusk"}})
    me = world.ok("PATCH", "/v1/me", {"onboarded": True, "settings": {"place": {"lat": 59.32938, "lon": 18.06871}}})
    assert me["style"] == "old-money"
    assert me["onboarded"] is True
    assert me["settings"]["theme"] == "dusk"
    assert me["settings"]["place"] == {"lat": 59.3, "lon": 18.1}
    assert "59.32" not in str(world.table.items)
    me = world.ok("PATCH", "/v1/me", {"style": None, "settings": {"place": None}})
    assert me["style"] is None
    assert me["settings"]["place"] is None
    assert me["settings"]["theme"] == "dusk"


def test_patch_does_not_overwrite_a_change_made_meanwhile(world: World) -> None:
    world.ok("GET", "/v1/me")

    def other_device(operation: str) -> None:
        if operation == "update_item":
            world.table.hook = None
            world.ok("PATCH", "/v1/me", {"settings": {"haptics": False}})

    world.table.hook = other_device
    me = world.ok("PATCH", "/v1/me", {"settings": {"sounds": True}})
    assert (me["settings"]["sounds"], me["settings"]["haptics"]) == (True, False)


@pytest.mark.parametrize(
    "body",
    [
        {"style": "streetwear"},
        {"onboarded": "yes"},
        {"settings": {"theme": "neon"}},
        {"settings": {"sounds": 1}},
        {"settings": {"place": {"lat": 100, "lon": 0}}},
        {"settings": {"place": {"lat": True, "lon": 0}}},
        {"settings": {"unknown": 1}},
        {"garments": 0},
    ],
)
def test_patch_rejects_bad_input(world: World, body: dict[str, Any]) -> None:
    assert world.call("PATCH", "/v1/me", body)[0] == 400


def test_usage_and_configured_limits(world: World) -> None:
    world.config(garmentsPerUser=5, photosPerUserDay=9)
    world.register(1)
    me = world.ok("GET", "/v1/me")
    assert me["usage"] == {"garments": 1, "photosToday": 1}
    assert me["limits"] == {"garments": 5, "photosPerDay": 9}
    world.wait(24 * 3600)
    assert world.ok("GET", "/v1/me")["usage"] == {"garments": 1, "photosToday": 0}
