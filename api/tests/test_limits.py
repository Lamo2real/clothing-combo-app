"""Reservations under concurrency: many threads, one limit. Threads are lined up right before the write, after all
their reads, so a check-then-write would overshoot here."""

from __future__ import annotations

import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import pytest

from support import A, B, World, gid, photo
from wardrobe_api import keys, limits
from wardrobe_api.config import Config, Limits, Switches, parse_config

DAY = "2026-12-31"
THREADS = 12


def at_once(world: World, operation: str, work: Callable[[int], Any]) -> list[Any]:
    """Run ``work`` in THREADS threads; none performs ``operation`` until all have reached it."""
    barrier = threading.Barrier(THREADS, timeout=10)
    waited = threading.local()

    def line_up(name: str) -> None:
        if name == operation and not getattr(waited, "done", False):
            waited.done = True
            barrier.wait()

    world.table.hook = line_up
    with ThreadPoolExecutor(THREADS) as pool:
        out = list(pool.map(work, range(THREADS)))
    world.table.hook = None
    return out


@pytest.mark.parametrize(
    "values",
    [{"garmentsPerUser": 5}, {"photosPerUserDay": 5}, {"photosPerDay": 5}],
)
def test_concurrent_registrations_stop_at_the_limit(world: World, values: dict[str, int]) -> None:
    world.config(**values)
    world.ok("GET", "/v1/me")
    results = at_once(world, "transact_write_items", world.register)
    assert sum(r["ok"] for r in results) == 5
    assert {r["code"] for r in results if not r["ok"]} == {"limit"}
    assert world.counter(f"USER#{A}", "PROFILE", "garments") == 5
    assert world.counter(f"USER#{A}", f"USAGE#{DAY}", "photos") == 5
    assert world.counter("SYSTEM", f"DAY#{DAY}", "photos") == 5


def test_the_daily_total_is_shared_between_users(world: World) -> None:
    world.config(photosPerDay=3)
    for user in (A, B):
        world.ok("GET", "/v1/me", user=user)
    results = at_once(world, "transact_write_items", lambda n: world.register(n, user=A if n % 2 else B))
    assert sum(r["ok"] for r in results) == 3
    assert world.counter("SYSTEM", f"DAY#{DAY}", "photos") == 3


def test_concurrent_retries_of_one_registration_make_one_item(world: World) -> None:
    world.ok("GET", "/v1/me")
    results = at_once(world, "transact_write_items", lambda _: world.register(1))
    assert all(r["ok"] for r in results)
    assert len({r["uploads"][0]["post"]["fields"]["key"] for r in results}) == 1
    assert world.counter(f"USER#{A}", "PROFILE", "garments") == 1
    assert world.counter("SYSTEM", f"DAY#{DAY}", "photos") == 1


def test_concurrent_copies_of_one_photo_make_one_item(world: World) -> None:
    world.ok("GET", "/v1/me")
    results = at_once(world, "transact_write_items", lambda n: world.register(n, photo(content="same")))
    assert sum(r["ok"] for r in results) == 1
    assert {r["code"] for r in results if not r["ok"]} == {"duplicate"}
    assert world.counter(f"USER#{A}", "PROFILE", "garments") == 1


def test_concurrent_deletes_free_one_slot(world: World) -> None:
    world.register(1)
    world.register(2)
    statuses = at_once(world, "transact_write_items", lambda _: world.call("DELETE", f"/v1/garments/{gid(1)}")[0])
    assert set(statuses) <= {204, 503}
    assert world.counter(f"USER#{A}", "PROFILE", "garments") == 1


@pytest.mark.parametrize(("name", "allowed"), [("signup", 4), ("export", 1)])
def test_single_counter_reservations(world: World, name: str, allowed: int) -> None:
    daily = Limits(signup_attempts_per_day=4)
    store = world.clients.store

    def work(_: int) -> bool:
        return (
            limits.reserve_signup_attempt(store, daily) if name == "signup" else limits.reserve_export(store, A, daily)
        )

    assert sum(at_once(world, "update_item", work)) == allowed
    world.wait(24 * 3600)
    assert work(0)


def test_nothing_fits_under_a_limit_of_zero(world: World) -> None:
    assert not limits.reserve_signup_attempt(world.clients.store, Limits(signup_attempts_per_day=0))
    assert world.counter(keys.SYSTEM_PK, keys.day_sk(DAY), "signupAttempts") == 0
    assert limits.signups_full(world.clients.store, Limits(signups_per_day=0))
    assert not limits.reserve_bake(world.clients.store, A, gid(1), Limits(bakes_per_garment_day=0))


def test_config_defaults_overrides_and_switches(world: World) -> None:
    assert parse_config({}) == Config(Limits(), Switches())
    assert Limits() == Limits(1500, 800, 5000, 20, 10, 1, 30, 30)
    world.config(garmentsPerUser=7, photosPerDay="many", signupsPerDay=-1, cutEnabled=False, tagEnabled="false")
    from wardrobe_api.config import load_config

    found = load_config(world.clients.store)
    assert found.limits == Limits(garments_per_user=7)
    assert found.switches == Switches(signup=True, cut=False, tag=False)
