"""Drawn garment photos, with the true mask. No image files in the repository and nothing downloaded."""

from __future__ import annotations

import io

import numpy as np
import numpy.typing as npt
from PIL import Image, ImageDraw, ImageFont

Colour = tuple[int, int, int]
SIZE = (600, 800)
NAVY: Colour = (31, 42, 68)

TEE = [(200, 170), (260, 150), (300, 185), (340, 150), (400, 170), (500, 260), (450, 330), (405, 295),
       (410, 640), (190, 640), (195, 295), (150, 330), (100, 260)]  # fmt: skip
TROUSERS = [(210, 100), (390, 100), (420, 700), (330, 700), (300, 300), (270, 700), (180, 700)]


def photo(
    colour: Colour = NAVY,
    background: Colour = (236, 234, 230),
    *,
    shape: list[tuple[int, int]] = TEE,
    outline: Colour | None = None,
    noise: float = 2.0,
    text: str | None = None,
    shade: int = 0,
) -> tuple[Image.Image, npt.NDArray[np.bool_]]:
    """(RGB photo, which pixels are the garment)."""
    image = Image.new("RGB", SIZE, background)
    draw = ImageDraw.Draw(image)
    draw.polygon(shape, fill=colour, outline=outline, width=3 if outline else 1)
    truth = Image.new("1", SIZE, 0)
    ImageDraw.Draw(truth).polygon(shape, fill=1)
    if text:  # printed on the cloth, so it stops where the cloth does
        printed = image.copy()
        font = ImageFont.load_default(34)
        for row, line in enumerate(text.split("\n")):
            ImageDraw.Draw(printed).text((300, 340 + 44 * row), line, fill=(255, 255, 255), font=font, anchor="mm")
        image.paste(printed, mask=truth)
    pixels = np.asarray(image, np.float64) + np.random.default_rng(7).normal(0, noise, (SIZE[1], SIZE[0], 3))
    if shade:  # light falling off from left to right
        pixels = pixels - np.linspace(0, shade, SIZE[0])[None, :, None]
    return Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8)), np.asarray(truth)


def encode(image: Image.Image, kind: str = "JPEG", **options: object) -> bytes:
    out = io.BytesIO()
    image.save(out, kind, **options)
    return out.getvalue()


def jpeg(colour: Colour = NAVY, background: Colour = (236, 234, 230), **options: object) -> bytes:
    return encode(photo(colour, background, **options)[0], quality=90)  # type: ignore[arg-type]


def overlap(mask: npt.NDArray[np.float32], truth: npt.NDArray[np.bool_]) -> float:
    """Intersection over union."""
    found = mask > 0.5
    return float((found & truth).sum() / (found | truth).sum())
