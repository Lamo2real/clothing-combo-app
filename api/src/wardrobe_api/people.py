"""Who uses the app and when they last did: one item a person under PEOPLE, apart from their profile and wardrobe.

The admin function can read this partition and no other (infra/modules/admin), so nothing a person adds belongs here.
"""

from __future__ import annotations

from . import db, keys
from .log import log

ADMIN_GROUP = "admin"  # the Cognito group (infra/modules/auth)


def seen(store: db.Store, sub: str, profile: db.Item) -> None:
    """Keeps the day, not the time, and writes once a day. The profile's copy saves asking again on every sync."""
    today = db.iso(store.now())[:10]
    if profile.get("seenOn") == today:
        return
    try:
        marked = store.update(
            keys.user_pk(sub),
            keys.PROFILE_SK,
            {"seenOn": today},
            condition="attribute_exists(pk) AND attribute_not_exists(#d)",
            names={"#d": "deleting"},
        )
        if marked is not None:
            store.update(keys.PEOPLE_PK, keys.person_sk(sub), {"seenOn": today})
    except Exception as e:  # never in the way of opening the app
        log("warning", "people.seen", error=type(e).__name__)
