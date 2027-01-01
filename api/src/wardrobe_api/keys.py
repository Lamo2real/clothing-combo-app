"""Every DynamoDB and S3 key is built here and nowhere else (docs/CONTRACTS.md section 4.2).

The cut-out container imports this module too, so it depends on nothing but the standard library.
"""

from __future__ import annotations

from dataclasses import dataclass

SIDES = ("front", "back", "side")
GSI1 = "gsi1"

SYSTEM_PK = "SYSTEM"
# One small item a person, apart from everything they own: all the admin function may read.
PEOPLE_PK = "PEOPLE"
PROFILE_SK = "PROFILE"
CONFIG_SK = "CONFIG"
GARMENT_PREFIX = "GARMENT#"
MARK_PREFIX = "MARK#"
WEAR_PREFIX = "WEAR#"


def _segment(value: str) -> str:
    """One path or key segment. A value that could climb out of its owner's prefix is a bug, not input to accept."""
    if not value or value in {".", ".."} or "/" in value or "#" in value:
        raise ValueError("unsafe key segment")
    return value


def user_pk(sub: str) -> str:
    return f"USER#{_segment(sub)}"


def person_sk(sub: str) -> str:
    """Under PEOPLE."""
    return _segment(sub)


def garment_sk(garment_id: str) -> str:
    return f"{GARMENT_PREFIX}{_segment(garment_id)}"


def hash_sk(sha256: str) -> str:
    return f"HASH#{_segment(sha256)}"


def mark_sk(outfit_key: str) -> str:
    return f"{MARK_PREFIX}{_segment(outfit_key)}"


def wear_sk(day: str) -> str:
    return f"{WEAR_PREFIX}{_segment(day)}"


def usage_sk(day: str) -> str:
    """Per-user daily counters."""
    return f"USAGE#{_segment(day)}"


def bake_usage_sk(day: str, garment_id: str) -> str:
    """One garment's bake uploads on one day. Its own item, so the user's day counter stays small."""
    return f"{usage_sk(day)}#{_segment(garment_id)}"


def export_sk(export_id: str) -> str:
    return f"EXPORT#{_segment(export_id)}"


def day_sk(day: str) -> str:
    """Daily counters for the whole app, under SYSTEM."""
    return f"DAY#{_segment(day)}"


def weather_sk(lat: float, lon: float) -> str:
    return f"WEATHER#{lat:.1f},{lon:.1f}"


def sync_sk(updated_at: str, garment_id: str) -> str:
    return f"U#{updated_at}#{_segment(garment_id)}"


def sync_floor(at: str) -> str:
    """A sync position just before everything updated at or after ``at``."""
    return f"U#{at}"


@dataclass(frozen=True)
class UploadKey:
    sub: str
    garment_id: str
    side: str
    upload_id: str


def upload_key(sub: str, garment_id: str, side: str, upload_id: str) -> str:
    """An original photo. Never served."""
    return f"in/{_segment(sub)}/{_segment(garment_id)}/{_segment(side)}/{_segment(upload_id)}"


def parse_upload_key(key: str) -> UploadKey | None:
    parts = key.split("/")
    if len(parts) != 5 or parts[0] != "in" or parts[3] not in SIDES or not all(parts):
        return None
    return UploadKey(sub=parts[1], garment_id=parts[2], side=parts[3], upload_id=parts[4])


def upload_prefix(sub: str, garment_id: str) -> str:
    return f"in/{_segment(sub)}/{_segment(garment_id)}/"


def image_key(sub: str, garment_id: str, name: str, version: str) -> str:
    """A served image. The version is in the file name, so the object never changes."""
    return f"img/{_segment(sub)}/{_segment(garment_id)}/{_segment(name)}-{_segment(version)}.webp"


def image_prefix(sub: str, garment_id: str) -> str:
    return f"img/{_segment(sub)}/{_segment(garment_id)}/"


def image_name_prefix(sub: str, garment_id: str, name: str) -> str:
    """Every version of one image of a garment."""
    return f"{image_prefix(sub, garment_id)}{_segment(name)}-"


def image_path(key: str) -> str:
    """The same-origin path CloudFront serves an image key at."""
    return f"/{key}"


def media_path_prefix(sub: str) -> str:
    """What the signed cookies allow: this user's images and nothing else."""
    return f"/img/{_segment(sub)}/"


def export_key(sub: str, export_id: str, name: str) -> str:
    return f"export/{_segment(sub)}/{_segment(export_id)}/{_segment(name)}"


def user_prefixes(sub: str) -> tuple[str, str, str]:
    """Everything a user owns in the media bucket, for account deletion."""
    return (f"in/{_segment(sub)}/", f"img/{_segment(sub)}/", f"export/{_segment(sub)}/")
