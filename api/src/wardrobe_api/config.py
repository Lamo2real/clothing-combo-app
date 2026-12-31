"""Limits and switches. Defaults live here; the SYSTEM/CONFIG item can change them (docs/CONTRACTS.md 4.3, 4.4).

Item attributes: the camelCase names in ``_LIMIT_NAMES`` (numbers) and ``signupEnabled``, ``cutEnabled``,
``tagEnabled`` (booleans).
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field, fields
from decimal import Decimal
from typing import Any

from . import keys
from .db import Store

BATCH_MAX = 25
MAX_BODY_BYTES = 64 * 1024
GZIP_MIN_BYTES = 1024
MAX_UPLOAD_BYTES = 3 * 1024 * 1024
MAX_ATLAS_BYTES = 2 * 1024 * 1024
MAX_THUMB_BYTES = 512 * 1024
UPLOAD_EXPIRES_S = 600
SYNC_PAGE = 500
# The sync index is eventually consistent, so a finished sync steps back this far and reads recent changes again.
SYNC_OVERLAP_S = 10
TOMBSTONE_DAYS = 90
COUNTER_DAYS = 40
OUTFIT_MAX_PIECES = 16


@dataclass(frozen=True)
class Limits:
    garments_per_user: int = 1500
    photos_per_user_day: int = 800
    photos_per_day: int = 5000
    signups_per_day: int = 20
    retries_per_garment: int = 10
    exports_per_day: int = 1
    # Unconfirmed SignUp calls. Larger, so strangers who never confirm an address do not use up the real places.
    signup_attempts_per_day: int = 30
    bakes_per_garment_day: int = 30


@dataclass(frozen=True)
class Switches:
    signup: bool = True
    cut: bool = True
    tag: bool = True


@dataclass(frozen=True)
class Config:
    limits: Limits = field(default_factory=Limits)
    switches: Switches = field(default_factory=Switches)


_LIMIT_NAMES = {
    "garments_per_user": "garmentsPerUser",
    "photos_per_user_day": "photosPerUserDay",
    "photos_per_day": "photosPerDay",
    "signups_per_day": "signupsPerDay",
    "retries_per_garment": "retriesPerGarment",
    "exports_per_day": "exportsPerDay",
    "signup_attempts_per_day": "signupAttemptsPerDay",
    "bakes_per_garment_day": "bakesPerGarmentDay",
}


def parse_config(item: Mapping[str, Any]) -> Config:
    limits: dict[str, int] = {}
    for f in fields(Limits):
        value = item.get(_LIMIT_NAMES[f.name])
        if isinstance(value, int | Decimal) and not isinstance(value, bool) and value >= 0:
            limits[f.name] = int(value)
    # A switch that is present and not exactly true is off: a typo must not leave paid work running.
    switches = {name: item.get(f"{name}Enabled", True) is True for name in ("signup", "cut", "tag")}
    return Config(Limits(**limits), Switches(**switches))


def load_config(store: Store) -> Config:
    return parse_config(store.get(keys.SYSTEM_PK, keys.CONFIG_SK) or {})
