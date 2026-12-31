"""A soft mask to a clean cut-out: the one item, small holes closed, no rim of background, cropped."""

from __future__ import annotations

import numpy as np
import numpy.typing as npt
from PIL import Image, ImageFilter

from . import masks
from .masks import Mask
from .photo import BadPhoto

NOT_FOUND = "We could not find the item in this photo. Use a plain background in another colour and try again."

WORK_EDGE = 512
MIN_SHARE, MAX_SHARE = 0.015, 0.95  # of the picture; outside this the background was not told apart


def _box_sum(values: npt.NDArray[np.float64], radius: int) -> npt.NDArray[np.float64]:
    for axis in (0, 1):
        n = values.shape[axis]
        pad = [(0, 0)] * values.ndim
        pad[axis] = (radius + 1, radius)
        total = np.cumsum(np.pad(values, pad), axis=axis)
        values = total.take(range(2 * radius + 1, n + 2 * radius + 1), axis) - total.take(range(n), axis)
    return values


def _defringe(rgb: npt.NDArray[np.uint8], alpha: Mask) -> npt.NDArray[np.uint8]:
    """Edge pixels are a mix of item and background: give them the colour of the item just inside."""
    core = masks.erode(alpha >= 0.99, 5)
    weight = _box_sum(core.astype(np.float64), 4)
    inside = _box_sum(rgb * core[..., None].astype(np.float64), 4)
    edge = (alpha > 0) & (alpha < 0.99) & (weight > 0.5)
    out = rgb.copy()
    out[edge] = np.clip(np.rint(inside[edge] / weight[edge][:, None]), 0, 255)
    return out


def cut_out(image: Image.Image, soft: Mask) -> Image.Image:
    """``image`` is RGB and ``soft`` its mask. The result is RGBA with straight alpha."""
    bits = masks.resize(soft, masks.fit(*image.size, WORK_EDGE)) > 0.5
    item = masks.largest(bits)
    if not MIN_SHARE <= float(item.mean()) <= MAX_SHARE:
        raise BadPhoto(NOT_FOUND)
    holes = masks.small_holes(item)

    def full(part: masks.Bits) -> masks.Bits:
        return masks.resize(part.astype(np.float32), image.size) > 0.5

    alpha = np.clip((soft - 0.2) / 0.6, 0, 1) * full(masks.dilate(item | holes, 5))
    if holes.any():
        alpha[full(masks.dilate(holes, 3))] = 1
    # Pull the edge in by a pixel, where the background bleeds through, then soften it again.
    hard = Image.fromarray(np.rint(alpha * 255).astype(np.uint8))
    soft_edge = hard.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
    alpha = np.asarray(soft_edge, np.float32) / 255

    rgb = _defringe(np.asarray(image, np.uint8), alpha)
    rgb[alpha == 0] = 0  # nothing of the room stays in the file
    out = Image.fromarray(np.dstack([rgb, np.rint(alpha * 255).astype(np.uint8)]))
    box = out.getchannel("A").getbbox()
    if box is None:
        raise BadPhoto(NOT_FOUND)
    pad = round(0.02 * max(box[2] - box[0], box[3] - box[1]))
    return out.crop(
        (max(0, box[0] - pad), max(0, box[1] - pad), min(out.width, box[2] + pad), min(out.height, box[3] + pad))
    )
