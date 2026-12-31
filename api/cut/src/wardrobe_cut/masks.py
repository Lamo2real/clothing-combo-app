"""Small mask operations on NumPy arrays (no SciPy in the image)."""

from __future__ import annotations

import numpy as np
import numpy.typing as npt
from PIL import Image, ImageFilter

Mask = npt.NDArray[np.float32]  # height x width, 0 background to 1 item
Bits = npt.NDArray[np.bool_]


def resize(mask: Mask, size: tuple[int, int]) -> Mask:
    """``size`` is (width, height), as in Pillow."""
    return np.asarray(Image.fromarray(mask.astype(np.float32)).resize(size, Image.Resampling.BILINEAR), np.float32)


def fit(width: int, height: int, long_edge: int) -> tuple[int, int]:
    """(width, height) scaled so the long edge is at most ``long_edge``."""
    scale = min(1.0, long_edge / max(width, height))
    return max(1, round(width * scale)), max(1, round(height * scale))


def _rank(bits: Bits, step: ImageFilter.Filter) -> Bits:
    image = Image.fromarray(bits.astype(np.uint8) * 255)
    return np.asarray(image.filter(step)) > 127


def dilate(bits: Bits, size: int) -> Bits:
    return _rank(bits, ImageFilter.MaxFilter(size))


def erode(bits: Bits, size: int) -> Bits:
    return _rank(bits, ImageFilter.MinFilter(size))


def components(bits: Bits) -> npt.NDArray[np.int32]:
    """8-connected labels, 0 where off, from horizontal runs joined with union-find."""
    height, width = bits.shape
    padded = np.zeros((height, width + 2), np.int8)
    padded[:, 1:-1] = bits
    steps = np.diff(padded, axis=1)
    rows, starts = np.nonzero(steps == 1)
    ends = np.nonzero(steps == -1)[1]  # one past the run's last pixel
    first = np.searchsorted(rows, np.arange(height + 1)).tolist()
    start, end = starts.tolist(), ends.tolist()
    parent = list(range(len(start)))

    def root(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for row in range(1, height):
        above, here = first[row - 1], first[row]
        while above < first[row] and here < first[row + 1]:
            if start[here] <= end[above] and start[above] <= end[here]:
                parent[root(here)] = root(above)
            if end[above] < end[here]:
                above += 1
            else:
                here += 1

    labels = np.zeros((height, width), np.int32)
    names: dict[int, int] = {}
    for i, (row, left, right) in enumerate(zip(rows.tolist(), start, end, strict=True)):
        labels[row, left:right] = names.setdefault(root(i), len(names) + 1)
    return labels


def _on_border(labels: npt.NDArray[np.int32]) -> npt.NDArray[np.int32]:
    edge = np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]])
    return np.unique(edge[edge > 0])


def reached_from_border(bits: Bits) -> Bits:
    """A flood fill of ``bits`` started from every border pixel."""
    labels = components(bits)
    return np.isin(labels, _on_border(labels))


def largest(bits: Bits) -> Bits:
    labels = components(bits)
    sizes = np.bincount(labels.ravel())
    sizes[0] = 0
    return labels == sizes.argmax() if sizes.any() else np.zeros_like(bits)


def small_holes(bits: Bits, max_share: float = 0.005) -> Bits:
    """Enclosed gaps smaller than ``max_share`` of the item. Larger ones (between sleeve and body) are real."""
    labels = components(~bits)
    sizes = np.bincount(labels.ravel())
    sizes[0] = 0
    sizes[_on_border(labels)] = 0
    small = np.nonzero((sizes > 0) & (sizes <= max_share * bits.sum()))[0]
    return np.isin(labels, small)
