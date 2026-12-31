"""Colour words for names: the 24 entries of docs/research/style.md section 3. A test compares the two.

The colour itself is measured from the pixels by the cut-out step; this only puts a word to it, by the same limits as
web/src/engine/color.ts, so that a title says what the app and the outfit reasons say.
"""

from __future__ import annotations

from math import atan2, degrees, hypot

PALETTE = {
    "white": "#f7f5f0", "cream": "#ede6d3", "stone": "#cbc3b3", "light grey": "#b9bbbe", "mid grey": "#75787c",
    "charcoal": "#3a3d42", "black": "#161616", "navy": "#1f2a44", "midnight navy": "#171d2e", "mid blue": "#46688f",
    "light blue": "#afc6de", "indigo denim": "#2f4361", "beige": "#cdb99b", "tan": "#b39570", "camel": "#a98055",
    "tobacco": "#7b5737", "brown": "#62432f", "dark brown": "#402c20", "olive": "#5b5b3c", "sage": "#929c85",
    "forest green": "#27422f", "burgundy": "#5f222c", "rust": "#9a5030", "dusty pink": "#cba6a0",
}  # fmt: skip

_EARTH = {"stone", "beige", "tan", "camel", "tobacco", "brown", "dark brown"}
_GREEN = {"olive", "sage", "forest green"}
_BLUE = {"navy", "midnight navy", "mid blue", "light blue", "indigo denim"}
_GREY = {"light grey", "mid grey", "charcoal", "black"}
_ACCENT = _GREEN | {"burgundy", "rust", "dusty pink"}


def _oklab(hex_colour: str) -> tuple[float, float, float]:
    def linear(byte: int) -> float:
        c = byte / 255
        return float(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)

    r, g, b = (linear(int(hex_colour[i : i + 2], 16)) for i in (1, 3, 5))
    cube_l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    cube_m = (0.2119034958 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    cube_s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (
        0.2104542553 * cube_l + 0.7936177850 * cube_m - 0.0040720468 * cube_s,
        1.9779984951 * cube_l - 2.4285922050 * cube_m + 0.4505937099 * cube_s,
        0.0259040371 * cube_l + 0.7827717662 * cube_m - 0.8086757660 * cube_s,
    )


def _lch(lab: tuple[float, float, float]) -> tuple[float, float, float]:
    lightness, a, b = lab
    return lightness, hypot(a, b), degrees(atan2(b, a)) % 360


_LABS = {name: _oklab(value) for name, value in PALETTE.items()}
_LCHS = {name: _lch(lab) for name, lab in _LABS.items()}


def _hue_gap(a: float, b: float) -> float:
    return abs((a - b + 540) % 360 - 180)


def _readable(lightness: float, chroma: float, hue: float) -> list[str]:
    """The entries a colour may be read as (style.md section 3, step 3)."""
    hued = [n for n in PALETTE if _LCHS[n][1] >= 0.03]

    def alike(name: str) -> bool:
        return abs(_LCHS[name][0] - lightness) <= 0.31

    khaki = 0.04 <= chroma < 0.06 and lightness >= 0.65 and hue <= 100

    def is_near(name: str) -> bool:
        if khaki and name in _GREEN:
            return False
        top = 360
        if name == "dusty pink":
            top = 50
        elif name in _EARTH:
            top = 100 if lightness >= 0.65 else 95
        reach = 45 if name == "dusty pink" and lightness >= 0.75 else 40
        return alike(name) and _hue_gap(_LCHS[name][2], hue) <= reach and not (top < hue < 180)

    near = [n for n in hued if is_near(n)]
    if chroma >= 0.06:
        plain = [n for n in near if not (n in _EARTH and hue < 30)]
        if plain:
            return plain
        accents = [n for n in hued if alike(n) and n in _ACCENT]
        return sorted(accents, key=lambda n: _hue_gap(_LCHS[n][2], hue))[:1]

    wine_red = chroma >= 0.04 and hue < 20 and 0.25 <= lightness < 0.4
    own = [] if chroma < 0.02 else [n for n in near if not (wine_red and n in _EARTH)]
    if chroma >= 0.023 and lightness >= 0.75 and (hue < 35 or hue > 180) and "dusty pink" in own:
        return own
    blue = any(n in _BLUE for n in own)
    not_grey = (
        wine_red
        or (khaki and any(n in _EARTH for n in own))
        or (chroma >= 0.04 and any(n in _GREEN for n in own))
        or (chroma >= 0.03 and blue)
    )
    not_white = chroma >= 0.023 and blue

    def keep(name: str) -> bool:
        if name in own:
            return True
        _, c, h = _LCHS[name]
        if c >= 0.03:
            return False
        if c >= 0.02:  # cream and stone are warm
            return not (chroma < 0.01 or _hue_gap(h, hue) > 90)
        return not (not_grey if name in _GREY else not_white)

    return [n for n in PALETTE if keep(n)]


def colour_name(hex_colour: str, sub: str = "") -> str:
    """The nearest palette entry in Oklab among those the colour may be read as. `sub` is the garment's type."""
    wanted = _oklab(hex_colour)

    def nearest(names: list[str]) -> str:
        return min(
            names, key=lambda n: sum((a - b) ** 2 for a, b in zip(wanted, _LABS[n], strict=True)), default="white"
        )

    names = _readable(*_lch(wanted))
    found = nearest(names)
    # Rust on leather shoes and belts is cognac, a brown.
    leather = sub.endswith("belt") or sub in {
        "oxford shoes", "derby", "leather loafers", "suede loafers", "chelsea boots", "suede chukka",
        "minimal leather sneakers",
    }  # fmt: skip
    earth = [n for n in names if n in _EARTH]
    return nearest(earth) if found == "rust" and leather and earth else found
