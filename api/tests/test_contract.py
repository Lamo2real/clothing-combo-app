"""The Python mirror stays equal to web/src/shared and to the taxonomy table in docs/research/style.md."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from wardrobe_api import models

API = Path(__file__).resolve().parents[1]
SHARED = API.parent / "web" / "src" / "shared"
TYPES = (SHARED / "types.ts").read_text()
API_TS = (SHARED / "api.ts").read_text()


def strings(pattern: str, text: str) -> set[str]:
    found = re.search(pattern, text)
    assert found, pattern
    return set(re.findall(r'"([^"]*)"', found.group(1)))


@pytest.mark.parametrize(
    ("name", "source", "mirror"),
    [
        ("Slot", TYPES, models.SLOTS),
        ("Fit", TYPES, models.FITS),
        ("Pattern", TYPES, models.PATTERNS),
        ("Scale", TYPES, models.SCALES),
        ("Texture", TYPES, models.TEXTURES),
        ("Occasion", TYPES, models.OCCASIONS),
        ("GarmentStatus", TYPES, models.STATUSES),
        ("PhotoSide", API_TS, models.PHOTO_SIDES),
        ("StyleId", TYPES, models.STYLE_IDS),
    ],
)
def test_enums(name: str, source: str, mirror: tuple[str, ...]) -> None:
    assert strings(rf"export type {name} =([^;]+);", source) == set(mirror)


def test_inline_enums() -> None:
    assert strings(r"theme: ([^;]+);", API_TS) == set(models.THEMES)
    assert strings(r"contentType: ([^}]+)}", API_TS) == set(models.UPLOAD_TYPES)


def test_patch_fields() -> None:
    patch = re.search(r"export type GarmentPatch =(.*?)\n>;", API_TS, re.DOTALL)
    assert patch
    picked = strings(r"Pick<Garment, ([^>]+)>", patch.group(1))
    # Fields that also take null are written out after the Pick.
    cleared = set(re.findall(r"(\w+):[^;{}]*\| null", patch.group(1)))
    assert picked | cleared == set(models.PATCH_FIELDS)


def test_garment_json_uses_only_garment_fields() -> None:
    declared = set()
    for name in ("Piece", "Garment"):
        block = re.search(rf"export interface {name}[^{{]*\{{(.*?)\n\}}", TYPES, re.DOTALL)
        assert block
        declared |= set(re.findall(r"^  (\w+)\??:", block.group(1), re.MULTILINE))
    item = dict.fromkeys(declared, "x") | {"images": {"thumb": "img/u/g/thumb-1.webp"}, "secret": 1}
    assert set(models.garment_json(item)) == declared


def test_taxonomy_matches_the_style_report() -> None:
    text = (API.parent / "docs" / "research" / "style.md").read_text()
    section = text.split("## 2. Garment taxonomy")[1].split("## 3.")[0]
    rows = re.findall(r"\| [^|]*\(`(\w+)`\) \| ([^|]+?) \| (\d) \| (\d) \|", section)
    assert {sub: (slot, int(f), int(w)) for slot, sub, f, w in rows} == models.TAXONOMY


def test_only_keys_builds_keys() -> None:
    raw = re.compile(
        r"""["'](USER#|GARMENT#|HASH#|MARK#|WEAR#|USAGE#|EXPORT#|DAY#|WEATHER#|U#|SYSTEM["']|in/|img/|export/)"""
    )
    offenders = []
    for path in (API / "src" / "wardrobe_api").rglob("*.py"):
        if path.name == "keys.py":
            continue
        # The sync cursor check describes the position format; it builds nothing.
        offenders += [
            f"{path.name}: {line.strip()}"
            for line in path.read_text().splitlines()
            if raw.search(line) and "_POSITION = re.compile" not in line
        ]
    assert offenders == []


@pytest.mark.parametrize("bad", ["", "..", ".", "a/b", "a#b"])
def test_keys_refuse_segments_that_leave_their_place(bad: str) -> None:
    from wardrobe_api import keys

    with pytest.raises(ValueError, match="unsafe"):
        keys.upload_key(bad, "g", "front", "u")


def test_upload_keys_round_trip() -> None:
    from wardrobe_api import keys

    found = keys.parse_upload_key(keys.upload_key("s", "g", "back", "u"))
    assert found == keys.UploadKey("s", "g", "back", "u")
    for wrong in ("img/s/g/front/u", "in/s/g/front", "in/s/g/top/u", "in/s//front/u"):
        assert keys.parse_upload_key(wrong) is None
