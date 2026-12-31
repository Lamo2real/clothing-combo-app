"""Atomic reservations (docs/CONTRACTS.md section 4.4). Reserve before any paid work; never count first and write later.

DynamoDB conditions cannot add, so each one compares the counter with the room left for this request.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from . import config, keys
from .config import Limits
from .db import Item, Store


def day_of(at: datetime) -> str:
    """Daily limits run on the UTC day."""
    return at.strftime("%Y-%m-%d")


def _expires(at: datetime) -> int:
    return int((at + timedelta(days=config.COUNTER_DAYS)).timestamp())


def _counter(name: str, n: int, limit: int) -> tuple[str, dict[str, str], dict[str, int]]:
    room = limit - n
    if room < 0:
        return "attribute_exists(#c) AND attribute_not_exists(#c)", {"#c": name}, {}
    return "attribute_not_exists(#c) OR #c <= :room", {"#c": name}, {":room": room}


def counter_action(store: Store, pk: str, sk: str, *, name: str, n: int, limit: int) -> Item:
    """For a transaction: add ``n`` to a daily counter unless that would pass ``limit``."""
    condition, names, values = _counter(name, n, limit)
    return store.update_action(
        pk, sk, {"ttl": _expires(store.now())}, add={name: n}, condition=condition, names=names, values=values
    )


def reserve(store: Store, pk: str, sk: str, *, name: str, n: int, limit: int) -> bool:
    """The same reservation on its own. False when the limit would be passed."""
    condition, names, values = _counter(name, n, limit)
    out = store.update(
        pk, sk, {"ttl": _expires(store.now())}, add={name: n}, condition=condition, names=names, values=values
    )
    return out is not None


def photo_actions(store: Store, sub: str, n: int, limits: Limits) -> list[Item]:
    """[this user's photos today, everyone's photos today], in that order."""
    day = day_of(store.now())
    return [
        counter_action(
            store, keys.user_pk(sub), keys.usage_sk(day), name="photos", n=n, limit=limits.photos_per_user_day
        ),
        counter_action(store, keys.SYSTEM_PK, keys.day_sk(day), name="photos", n=n, limit=limits.photos_per_day),
    ]


def photo_message(failed_position: int, limits: Limits) -> str:
    """The message for a failed entry of ``photo_actions``."""
    if failed_position == 0:
        return f"You can add {limits.photos_per_user_day} photos a day. Try again tomorrow."
    return "The app has reached its photo limit for today. Try again tomorrow."


def garment_slot_action(store: Store, sub: str, limits: Limits) -> Item:
    """Count one more garment on the profile, unless the wardrobe is full or the account is being deleted."""
    return store.update_action(
        keys.user_pk(sub),
        keys.PROFILE_SK,
        add={"garments": 1},
        condition="attribute_exists(pk) AND attribute_not_exists(#deleting) AND #g < :max",
        names={"#g": "garments", "#deleting": "deleting"},
        values={":max": limits.garments_per_user},
    )


def photos_today(store: Store, sub: str) -> int:
    usage = store.get(keys.user_pk(sub), keys.usage_sk(day_of(store.now())))
    return int((usage or {}).get("photos", 0))


def signups_full(store: Store, limits: Limits) -> bool:
    """Whether today's places are taken by confirmed accounts."""
    day = store.get(keys.SYSTEM_PK, keys.day_sk(day_of(store.now())))
    return int((day or {}).get("signups", 0)) >= limits.signups_per_day


def reserve_signup_attempt(store: Store, limits: Limits) -> bool:
    """One SignUp call that is not confirmed yet."""
    day = day_of(store.now())
    cap = limits.signup_attempts_per_day
    return reserve(store, keys.SYSTEM_PK, keys.day_sk(day), name="signupAttempts", n=1, limit=cap)


def signup_count_action(store: Store) -> Item:
    """For a transaction: one confirmed account today. No condition, because a confirmation cannot be refused."""
    day = day_of(store.now())
    return store.update_action(keys.SYSTEM_PK, keys.day_sk(day), {"ttl": _expires(store.now())}, add={"signups": 1})


def reserve_bake(store: Store, sub: str, garment_id: str, limits: Limits) -> bool:
    day = day_of(store.now())
    sk = keys.bake_usage_sk(day, garment_id)
    return reserve(store, keys.user_pk(sub), sk, name="bakes", n=1, limit=limits.bakes_per_garment_day)


def reserve_export(store: Store, sub: str, limits: Limits) -> bool:
    day = day_of(store.now())
    return reserve(store, keys.user_pk(sub), keys.usage_sk(day), name="exports", n=1, limit=limits.exports_per_day)
