"""The Python mirror of web/src/shared/{types,api}.ts: enums, the taxonomy (docs/research/style.md section 2),
validation of everything a client sends, and the JSON a stored item becomes.

A test compares the enums and the taxonomy with those files.
"""

from __future__ import annotations

import math
import re
import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from typing import Any

from . import config, keys
from .errors import bad_request

SLOTS = ("base", "mid", "outer", "coat", "bottom", "shoes", "belt", "watch", "accessory", "socks")
FITS = ("skinny", "slim", "straight", "relaxed", "wide", "oversized")
PATTERNS = ("solid", "stripe", "check", "herringbone", "dot", "print", "other")
SCALES = ("small", "medium", "large")
TEXTURES = (
    "smooth", "pique", "knit", "heavy knit", "hopsack", "linen", "flannel", "tweed",
    "corduroy", "denim", "wool", "heavy wool", "suede", "leather", "silk",
)  # fmt: skip
OCCASIONS = ("everyday", "work", "dinner", "event", "travel")
STATUSES = ("queued", "processing", "review", "ready", "failed")
PHOTO_SIDES = keys.SIDES
STYLE_IDS = ("old-money", "smart-casual", "relaxed-tailoring")
THEMES = ("auto", "dusk", "linen")
OPINIONS = ("liked", "disliked")  # "saved" is kept apart and never removes a like
UPLOAD_TYPES = ("image/jpeg", "image/png")

# sub: (slot, formality, warmth)
TAXONOMY: dict[str, tuple[str, int, int]] = {
    sub: (slot, formality, warmth)
    for slot, subs in {
        "base": [
            ("t-shirt", 1, 1), ("knit polo", 3, 1), ("pique polo", 2, 1), ("long-sleeve knit polo", 3, 2),
            ("oxford shirt", 3, 1), ("dress shirt", 4, 1), ("linen shirt", 2, 0), ("flannel shirt", 2, 2),
        ],
        "mid": [
            ("fine knit sweater", 3, 2), ("heavy knit sweater", 2, 3), ("cardigan", 3, 2), ("waistcoat", 4, 1),
            ("overshirt", 2, 2), ("hoodie", 1, 3),
        ],
        "outer": [
            ("unstructured blazer", 3, 2), ("sport coat", 3, 2), ("suit jacket", 4, 2), ("linen suit jacket", 3, 1),
            ("casual suit jacket", 3, 2), ("blouson", 2, 2),
        ],
        "coat": [("trench coat", 3, 2), ("mac", 3, 2), ("wool overcoat", 4, 4), ("parka", 1, 5)],
        "bottom": [
            ("jeans", 2, 2), ("chinos", 3, 2), ("flannel trousers", 4, 3), ("suit trousers", 4, 2),
            ("linen trousers", 3, 0), ("casual suit trousers", 3, 2), ("corduroy trousers", 2, 3),
            ("tailored shorts", 2, 0), ("joggers", 1, 2),
        ],
        "shoes": [
            ("oxford shoes", 5, 2), ("derby", 4, 2), ("leather loafers", 3, 1), ("suede loafers", 3, 1),
            ("chelsea boots", 3, 3), ("suede chukka", 2, 2), ("minimal leather sneakers", 2, 1),
            ("running shoes", 1, 1),
        ],
        "belt": [("leather belt", 3, 0), ("suede belt", 2, 0)],
        "watch": [("dress watch", 4, 0), ("sports watch", 2, 0)],
        "accessory": [("tie", 4, 0), ("knit tie", 3, 0), ("scarf", 3, 2), ("baseball cap", 1, 0)],
        "socks": [("socks", 3, 0), ("athletic socks", 1, 0)],
    }.items()
    for sub, formality, warmth in subs
}  # fmt: skip

PIECE_FIELDS = (
    "name", "slot", "sub", "hex", "formality", "warmth", "fit", "pattern", "scale", "texture", "setId",
)  # fmt: skip
# What a PATCH may change; the first group, and landmarks, the tagger may then no longer overwrite.
PATCH_FIELDS = (*PIECE_FIELDS, "unavailable", "favourite", "landmarks")
LOCKABLE = (*PIECE_FIELDS, "landmarks")

_ULID = re.compile(r"[0-7][0-9A-HJKMNP-TV-Z]{25}", re.IGNORECASE)
_SHA256 = re.compile(r"[0-9a-f]{64}")
_HEX = re.compile(r"#[0-9a-fA-F]{6}")
_SET_ID = re.compile(r"[A-Za-z0-9_-]{1,40}")
_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")
_POINT_NAME = re.compile(r"[A-Za-z0-9_.-]{1,40}")
_BAKE_ID = re.compile(r"[0-9a-f]{24}")


# --- primitives ------------------------------------------------------------------------------------------------------


def as_object(value: Any, allowed: tuple[str, ...], what: str = "request") -> dict[str, Any]:
    if not isinstance(value, dict):
        raise bad_request(f"The {what} must be an object.")
    if set(value) - set(allowed):
        raise bad_request(f"The {what} has a field that is not allowed.")
    return value


def one_of(value: Any, options: tuple[str, ...], what: str) -> str:
    if not isinstance(value, str) or value not in options:
        raise bad_request(f"Choose a valid {what}.")
    return value


def integer(value: Any, low: int, high: int, what: str) -> int:
    if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high:
        raise bad_request(f"The {what} must be a whole number from {low} to {high}.")
    return value


def number(value: Any, low: float, high: float, what: str) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float) or not low <= value <= high:
        raise bad_request(f"The {what} must be a number from {low:g} to {high:g}.")
    return float(value)


def boolean(value: Any, what: str) -> bool:
    if not isinstance(value, bool):
        raise bad_request(f"The {what} must be true or false.")
    return value


def matching(value: Any, pattern: re.Pattern[str], what: str) -> str:
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise bad_request(f"The {what} is not valid.")
    return value


def ulid(value: Any, what: str = "id") -> str:
    return matching(value, _ULID, what)


def hex_colour(value: Any) -> str:
    return matching(value, _HEX, "colour").lower()


def label(value: Any, what: str, longest: int, *, shortest: int = 1) -> str:
    if not isinstance(value, str):
        raise bad_request(f"The {what} must be text.")
    text = value.strip()
    if not shortest <= len(text) <= longest or any(unicodedata.category(c) in {"Cc", "Cs"} for c in text):
        raise bad_request(f"The {what} must be {shortest} to {longest} characters.")
    return text


def day(value: Any) -> str:
    text = matching(value, _DAY, "day")
    try:
        parsed = date.fromisoformat(text)
    except ValueError as e:
        raise bad_request("The day is not a real date.") from e
    if not 2000 <= parsed.year <= 2100:
        raise bad_request("The day is out of range.")
    return text


# --- garments --------------------------------------------------------------------------------------------------------


def landmarks(value: Any) -> dict[str, dict[str, dict[str, float]]]:
    sides = as_object(value, ("front", "back"), "landmarks")
    out: dict[str, dict[str, dict[str, float]]] = {}
    for side, points in sides.items():
        if not isinstance(points, dict) or len(points) > 100:
            raise bad_request("The landmarks are not valid.")
        out[side] = {}
        for name, point in points.items():
            xy = as_object(point, ("x", "y"), "landmark")
            out[side][matching(name, _POINT_NAME, "landmark name")] = {
                "x": number(xy.get("x"), 0, 1, "landmark position"),
                "y": number(xy.get("y"), 0, 1, "landmark position"),
            }
    return out


def _field(name: str, value: Any) -> Any:
    """One garment field. None clears ``scale`` and ``setId``, the two that are optional."""
    match name:
        case "name":
            return label(value, "name", 80)
        case "slot":
            return one_of(value, SLOTS, "slot")
        case "sub":
            return one_of(value, tuple(TAXONOMY), "type of clothing")
        case "hex":
            return hex_colour(value)
        case "formality":
            return integer(value, 1, 5, "formality")
        case "warmth":
            return integer(value, 0, 5, "warmth")
        case "fit":
            return one_of(value, FITS, "fit")
        case "pattern":
            return one_of(value, PATTERNS, "pattern")
        case "texture":
            return one_of(value, TEXTURES, "texture")
        case "scale":
            return None if value is None else one_of(value, SCALES, "pattern size")
        case "setId":
            return None if value is None else matching(value, _SET_ID, "set")
        case "unavailable" | "favourite":
            return boolean(value, name)
        case "landmarks":
            return landmarks(value)
    raise bad_request("That field cannot be changed.")


def _fields(values: Mapping[str, Any]) -> dict[str, Any]:
    return {name: _field(name, value) for name, value in values.items()}


def check_slot_sub(slot: str, sub: str) -> None:
    if TAXONOMY[sub][0] != slot:
        raise bad_request("That type of clothing does not belong in that slot.")


def locked_names(changed: Mapping[str, Any]) -> set[str]:
    """Slot and type lock together, so the tagger can never separate them."""
    names = {n for n in changed if n in LOCKABLE}
    if names & {"slot", "sub"}:
        names |= {"slot", "sub"}
    return names


def given_names(given: Mapping[str, Any]) -> set[str]:
    """What the user chose when adding the item. A slot alone leaves the type to the tagger, inside that slot."""
    names = locked_names(given)
    return names if "sub" in given else names - {"sub"}


def unlocked_tags(item: Mapping[str, Any], tags: Mapping[str, Any]) -> dict[str, Any]:
    """The tagger's fields it may write: nothing the user edited or gave, and never a type outside its slot."""
    locked = set(item.get("edited") or []) | set(item.get("given") or [])
    out = {k: v for k, v in tags.items() if k not in locked}
    sub = out.get("sub")
    slot = out.get("slot", item.get("slot"))
    if sub is not None and (sub not in TAXONOMY or TAXONOMY[sub][0] != slot):
        out.pop("sub")
        out.pop("slot", None)
    elif sub is None:
        out.pop("slot", None)
    return out


def starting_piece(given: Mapping[str, Any]) -> dict[str, Any]:
    """Every Garment needs the taxonomy fields before it is tagged: what the user gave, plus plain placeholders."""
    slot = given.get("slot", "base")
    sub = given.get("sub") or next(s for s, (where, _, _) in TAXONOMY.items() if where == slot)
    _, formality, warmth = TAXONOMY[sub]
    return {
        "name": "New item",
        "slot": slot,
        "sub": sub,
        "hex": "#75787c",
        "formality": formality,
        "warmth": warmth,
        "fit": "straight",
        "pattern": "solid",
        "texture": "smooth",
        **{k: v for k, v in given.items() if v is not None},
    }


# Shown when a photo never reached storage. A late upload clears it.
NOT_ARRIVED = "The photo did not arrive. Add it again."


@dataclass(frozen=True)
class Side:
    side: str
    sha256: str
    bytes: int
    content_type: str


@dataclass(frozen=True)
class NewGarment:
    id: str
    sides: tuple[Side, ...]
    given: dict[str, Any]


def sides(value: Any) -> tuple[Side, ...]:
    if not isinstance(value, list) or not 1 <= len(value) <= len(PHOTO_SIDES):
        raise bad_request("Send 1 to 3 photos.")
    out = []
    for raw in value:
        entry = as_object(raw, ("side", "sha256", "bytes", "contentType"), "photo")
        size = entry.get("bytes")
        if not isinstance(size, int) or isinstance(size, bool) or size < 1:
            raise bad_request("The photo size is not valid.")
        if size > config.MAX_UPLOAD_BYTES:
            raise bad_request("That photo is too large.")
        out.append(
            Side(
                side=one_of(entry.get("side"), PHOTO_SIDES, "side"),
                sha256=matching(entry.get("sha256"), _SHA256, "photo fingerprint"),
                bytes=size,
                content_type=one_of(entry.get("contentType"), UPLOAD_TYPES, "photo type"),
            )
        )
    if len({s.side for s in out}) != len(out):
        raise bad_request("Each side can have one photo.")
    if len({s.sha256 for s in out}) != len(out):
        raise bad_request("Two sides have the same photo.")
    return tuple(out)


def new_garment(value: Any) -> NewGarment:
    body = as_object(value, ("id", "sides", "given"), "item")
    given_raw = body.get("given")
    given = {} if given_raw is None else _fields(as_object(given_raw, PIECE_FIELDS, "details"))
    given = {k: v for k, v in given.items() if v is not None}
    if "sub" in given:
        given.setdefault("slot", TAXONOMY[given["sub"]][0])
        check_slot_sub(given["slot"], given["sub"])
    return NewGarment(ulid(body.get("id")), sides(body.get("sides")), given)


def batch(value: Any) -> list[Any]:
    entries = as_object(value, ("garments",)).get("garments")
    if not isinstance(entries, list) or not 1 <= len(entries) <= config.BATCH_MAX:
        raise bad_request(f"Send 1 to {config.BATCH_MAX} items at a time.")
    return entries


def upload_request(value: Any) -> tuple[Side, ...]:
    return sides(as_object(value, ("sides",)).get("sides"))


def patch(value: Any) -> tuple[int, dict[str, Any]]:
    """(the version the client saw, the changes)."""
    body = as_object(value, ("version", *PATCH_FIELDS))
    version = integer(body.get("version"), 1, 10**12, "version")
    changes = _fields({k: v for k, v in body.items() if k != "version"})
    if not changes:
        raise bad_request("There is nothing to change.")
    return version, changes


@dataclass(frozen=True)
class Baked:
    bake_id: str
    landmarks: dict[str, dict[str, dict[str, float]]]
    hex: str


def baked(value: Any) -> Baked:
    body = as_object(value, ("bakeId", "landmarks", "hex"))
    return Baked(
        matching(body.get("bakeId"), _BAKE_ID, "bake"), landmarks(body.get("landmarks")), hex_colour(body.get("hex"))
    )


def garment_json(item: Mapping[str, Any]) -> dict[str, Any]:
    out = {
        name: item[name]
        for name in (
            "id", "name", "slot", "sub", "hex", "formality", "warmth", "fit", "pattern", "texture",
            "status", "unavailable", "favourite", "createdAt", "updatedAt", "version",
        )
    }  # fmt: skip
    for name in ("scale", "setId", "landmarks", "edited", "problem"):
        if item.get(name):
            out[name] = item[name]
    if item.get("images"):
        out["images"] = {name: keys.image_path(key) for name, key in item["images"].items()}
    return out


# --- profile, marks, wear --------------------------------------------------------------------------------------------


def _place(value: Any) -> dict[str, float] | None:
    if value is None:
        return None
    body = as_object(value, ("lat", "lon"), "place")
    # The phone already rounds; rounding again means a precise position is never stored.
    return {
        "lat": round(number(body.get("lat"), -90, 90, "latitude"), 1),
        "lon": round(number(body.get("lon"), -180, 180, "longitude"), 1),
    }


def me_patch(value: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    """(top-level profile changes, settings changes)."""
    body = as_object(value, ("style", "onboarded", "settings", "consent"))
    top: dict[str, Any] = {}
    if "style" in body:
        top["style"] = None if body["style"] is None else one_of(body["style"], STYLE_IDS, "style")
    if "onboarded" in body:
        top["onboarded"] = boolean(body["onboarded"], "onboarded")
    if "consent" in body:
        if not isinstance(body["consent"], str):
            raise bad_request("The consent is not valid.")
        top["consent"] = body["consent"]
    settings: dict[str, Any] = {}
    if "settings" in body:
        raw = as_object(body["settings"], ("theme", "sounds", "haptics", "occasion", "place"), "settings")
        for name, entry in raw.items():
            if name == "theme":
                settings[name] = one_of(entry, THEMES, "theme")
            elif name == "occasion":
                settings[name] = one_of(entry, OCCASIONS, "occasion")
            elif name == "place":
                settings[name] = _place(entry)
            else:
                settings[name] = boolean(entry, name)
    return top, settings


def outfit_key(value: Any) -> list[str]:
    """Sorted, distinct piece ids joined with "+". Returns the ids."""
    if not isinstance(value, str):
        raise bad_request("The outfit is not valid.")
    ids = value.split("+")
    if len(ids) > config.OUTFIT_MAX_PIECES or ids != sorted(set(ids)):
        raise bad_request("The outfit is not valid.")
    return [ulid(i, "outfit") for i in ids]


def piece_ids(value: Any) -> list[str]:
    if not isinstance(value, list) or not 1 <= len(value) <= config.OUTFIT_MAX_PIECES:
        raise bad_request(f"Send 1 to {config.OUTFIT_MAX_PIECES} pieces.")
    ids = [ulid(i, "piece") for i in value]
    if len(set(ids)) != len(ids):
        raise bad_request("A piece is listed twice.")
    return ids


def outfit(value: Any, key: str) -> dict[str, Any]:
    body = as_object(value, ("key", "pieceIds", "score", "reason"), "outfit")
    ids = piece_ids(body.get("pieceIds"))
    if body.get("key") != key or "+".join(sorted(ids)) != key:
        raise bad_request("The outfit does not match its key.")
    score = number(body.get("score"), 0, 100, "score")
    if not math.isfinite(score):
        raise bad_request("The score is not valid.")
    reason = label(body.get("reason"), "reason", 200, shortest=0)
    return {"key": key, "pieceIds": ids, "score": score, "reason": reason}


def mark(value: Any, key: str) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """(changes, outfit). ``changes`` holds only what was sent: "opinion" and "saved". Saving needs the outfit."""
    body = as_object(value, ("opinion", "saved", "outfit"))
    changes: dict[str, Any] = {}
    if "opinion" in body:
        changes["opinion"] = None if body["opinion"] is None else one_of(body["opinion"], OPINIONS, "mark")
    if "saved" in body:
        changes["saved"] = boolean(body["saved"], "saved mark")
    if not changes:
        raise bad_request("Choose a mark.")
    details = None if body.get("outfit") is None else outfit(body["outfit"], key)
    if changes.get("saved") and details is None:
        raise bad_request("A saved outfit needs its details.")
    return changes, details


def wear(value: Any) -> list[str]:
    return piece_ids(as_object(value, ("pieceIds",)).get("pieceIds"))
