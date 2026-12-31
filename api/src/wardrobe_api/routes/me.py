"""Health, and the signed-in user's profile and settings."""

from __future__ import annotations

from typing import Any

from .. import db, keys, limits, models
from ..clients import Clients
from ..config import load_config
from ..errors import busy
from ..http import Request, Response, ok, route


@route("GET", "/v1/health", public=True)
def health(clients: Clients, _request: Request) -> Response:
    return ok({"ok": True, "version": clients.env.get("APP_VERSION", "dev")})


def _me(clients: Clients, sub: str, profile: db.Item) -> dict[str, Any]:
    allowed = load_config(clients.store).limits
    return {
        "userId": sub,
        "style": profile.get("style"),
        "onboarded": bool(profile.get("onboarded")),
        "settings": {**db.DEFAULT_SETTINGS, **(profile.get("settings") or {})},
        "usage": {
            "garments": int(profile.get("garments", 0)),
            "photosToday": limits.photos_today(clients.store, sub),
        },
        "limits": {"garments": allowed.garments_per_user, "photosPerDay": allowed.photos_per_user_day},
    }


@route("GET", "/v1/me")
def get_me(clients: Clients, request: Request) -> Response:
    sub = request.user_id
    return ok(_me(clients, sub, db.ensure_profile(clients.store, sub)))


@route("PATCH", "/v1/me")
def patch_me(clients: Clients, request: Request) -> Response:
    sub = request.user_id
    top, settings = models.me_patch(request.json())
    for _ in range(5):
        profile = db.ensure_profile(clients.store, sub)
        changes = dict(top)
        if settings:
            changes["settings"] = {**(profile.get("settings") or {}), **settings}
        if not changes:
            return ok(_me(clients, sub, profile))
        # Settings are merged here, so write only if nobody changed the profile since it was read.
        seen = int(profile.get("rev", 0))
        changes["rev"] = seen + 1
        updated = clients.store.update(
            keys.user_pk(sub),
            keys.PROFILE_SK,
            changes,
            condition="attribute_exists(pk) AND (attribute_not_exists(#r) OR #r = :seen)",
            names={"#r": "rev"},
            values={":seen": seen},
        )
        if updated is not None:
            return ok(_me(clients, sub, updated))
    raise busy()
