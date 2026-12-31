"""What is measured from the pixels: the dominant colour (in Oklab) and a perceptual hash."""

from __future__ import annotations

from typing import Any

import numpy as np
import numpy.typing as npt
from PIL import Image

Floats = npt.NDArray[np.float32]

_TO_LMS = np.array(
    ((0.4122214708, 0.5363325363, 0.0514459929), (0.2119034982, 0.6806995451, 0.1073969566), (0.0883024619, 0.2817188376, 0.6299787005)),
    np.float32,
)  # fmt: skip
_TO_LAB = np.array(
    ((0.2104542553, 0.7936177850, -0.0040720468), (1.9779984951, -2.4285922050, 0.4505937099), (0.0259040371, 0.7827717662, -0.8086757660)),
    np.float32,
)  # fmt: skip


def to_oklab(rgb: npt.NDArray[Any]) -> Floats:
    """sRGB in 0..1, last axis, to Oklab (Ottosson)."""
    linear = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4).astype(np.float32)
    return np.asarray(np.cbrt(linear @ _TO_LMS.T) @ _TO_LAB.T, np.float32)


def to_hex(lab: Floats) -> str:
    linear = np.clip((lab @ np.linalg.inv(_TO_LAB).T) ** 3 @ np.linalg.inv(_TO_LMS).T, 0, 1)
    srgb = np.where(linear <= 0.0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - 0.055)
    return "#" + "".join(f"{round(float(c) * 255):02x}" for c in np.clip(srgb, 0, 1))


def kmeans(points: Floats, k: int, rounds: int = 10) -> tuple[Floats, Floats]:
    """(centres, share of the points in each). Deterministic: starts far apart from each other."""
    centres = [points[np.argmin(np.linalg.norm(points - np.median(points, axis=0), axis=1))]]
    for _ in range(k - 1):
        centres.append(points[np.argmax(np.min([np.linalg.norm(points - c, axis=1) for c in centres], axis=0))])
    found = np.stack(centres)
    for _ in range(rounds):
        nearest = np.argmin(np.linalg.norm(points[:, None] - found[None], axis=2), axis=1)
        for i in range(k):
            if (nearest == i).any():
                found[i] = points[nearest == i].mean(axis=0)
    shares = np.bincount(nearest, minlength=k).astype(np.float32) / len(points)
    return found, shares


def dominant_hex(cutout: Image.Image) -> str:
    """The colour most of the item has. A print or buttons do not average into it."""
    pixels = np.asarray(cutout)
    alpha = pixels[..., 3]
    solid = pixels[alpha > 242][:, :3]
    if not len(solid):
        solid = pixels[alpha > 0][:, :3]
    lab = to_oklab(solid[:: max(1, len(solid) // 20_000)].astype(np.float32) / 255)
    centres, shares = kmeans(lab, 4)
    # Light and shade split one cloth into several clusters: add up the ones that are close.
    near = np.linalg.norm(centres[:, None] - centres[None], axis=2) < 0.08
    best = int(np.argmax(near @ shares))
    weights = shares * near[best]
    return to_hex(np.asarray(weights @ centres / weights.sum(), np.float32))


def perceptual_hash(cutout: Image.Image) -> str:
    """64 bits as hex: which low frequencies of the picture are above their median. Close pictures differ in few."""
    flat = Image.new("L", cutout.size, 128)
    flat.paste(cutout.convert("L"), mask=cutout.getchannel("A"))
    pixels = np.asarray(flat.resize((32, 32), Image.Resampling.LANCZOS), np.float64)
    basis = np.cos(np.pi * np.outer(np.arange(8), 2 * np.arange(32) + 1) / 64)
    low = (basis @ pixels @ basis.T).ravel()
    bits = low > np.median(low[1:])
    return f"{int(''.join('1' if b else '0' for b in bits), 2):016x}"
