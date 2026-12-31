"""Reading an uploaded photo safely and writing WebP. Uploads are untrusted: check the bytes before decoding them."""

from __future__ import annotations

import io

import numpy as np
import numpy.typing as npt
from PIL import Image, ImageOps

MAX_PIXELS = 20_000_000
MIN_EDGE = 64
LONG_EDGE = 1600
TAG_EDGE = 768
GREY = (128, 128, 128)

UNREADABLE = "We could not read this photo. Add a JPEG or PNG photo."
TOO_LARGE = "That photo is too large."
TOO_SMALL = "That photo is too small. Take it again, closer."

_MAGIC = (b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n")


class BadPhoto(Exception):
    """This photo will fail the same way every time. ``problem`` is shown to the user."""

    def __init__(self, problem: str) -> None:
        super().__init__(problem)
        self.problem = problem


def decode(data: bytes) -> tuple[Image.Image, npt.NDArray[np.float32] | None]:
    """(upright RGB image, its own mask when the file is already cut out). Location and other metadata stay behind."""
    if not data.startswith(_MAGIC):
        raise BadPhoto(UNREADABLE)
    try:
        opened = Image.open(io.BytesIO(data), formats=("JPEG", "PNG"))
        # The size comes from the header: refuse a decompression bomb before any pixel is decoded.
        if opened.width * opened.height > MAX_PIXELS:
            raise BadPhoto(TOO_LARGE)
        if min(opened.size) < MIN_EDGE:
            raise BadPhoto(TOO_SMALL)
        opened.load()
        upright = ImageOps.exif_transpose(opened)
        upright.thumbnail((LONG_EDGE, LONG_EDGE), Image.Resampling.LANCZOS)
        if not upright.has_transparency_data:
            return upright.convert("RGB"), None
        rgba = upright.convert("RGBA")
        alpha = np.asarray(rgba.getchannel("A"), np.float32) / 255
        flat = Image.new("RGB", rgba.size, GREY)
        flat.paste(rgba, mask=rgba.getchannel("A"))
    except BadPhoto:
        raise
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as e:
        raise BadPhoto(UNREADABLE) from e
    # A few see-through pixels are an export quirk; a see-through background is a finished cut-out.
    return flat, alpha if float((alpha < 0.5).mean()) > 0.05 else None


def webp(image: Image.Image, quality: int = 90) -> bytes:
    out = io.BytesIO()
    image.save(out, "WEBP", quality=quality, alpha_quality=100, method=4)
    return out.getvalue()


def tag_image(cutout: Image.Image) -> bytes:
    """What the model sees: the cut-out on neutral grey, long edge 768."""
    flat = Image.new("RGB", cutout.size, GREY)
    flat.paste(cutout, mask=cutout.getchannel("A"))
    flat.thumbnail((TAG_EDGE, TAG_EDGE), Image.Resampling.LANCZOS)
    return webp(flat, 85)
