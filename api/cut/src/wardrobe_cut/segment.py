"""Finding the item in a photo. ``BiRefNetSegmenter`` is the real one; ``ClassicalSegmenter`` needs no weights and
only copes with an item on a plain background. Tests use it, and so does an image built without the model."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Protocol

import numpy as np
import numpy.typing as npt
from PIL import Image, ImageFilter

from wardrobe_api.log import log

from . import masks
from .colour import kmeans, to_oklab
from .masks import Mask

Floats = npt.NDArray[np.float32]


class Segmenter(Protocol):
    name: str

    def mask(self, image: Image.Image) -> Mask:
        """For an RGB image, how much each pixel belongs to the item. Same size as the image."""
        ...


class BiRefNetSegmenter:
    """The ONNX export of BiRefNet_lite. Preprocessing follows the pinned revision's preprocessor_config.json:
    1024 x 1024, ImageNet mean and deviation. The output is logits."""

    name = "birefnet-lite"
    SIZE = 1024
    MEAN = np.array((0.485, 0.456, 0.406), np.float32)
    STD = np.array((0.229, 0.224, 0.225), np.float32)

    def __init__(self, session: Any) -> None:
        self.session = session

    @classmethod
    def from_file(cls, path: Path) -> BiRefNetSegmenter:
        import onnxruntime

        return cls(onnxruntime.InferenceSession(str(path), providers=["CPUExecutionProvider"]))

    def mask(self, image: Image.Image) -> Mask:
        small = image.resize((self.SIZE, self.SIZE), Image.Resampling.BILINEAR)
        pixels = (np.asarray(small, np.float32) / 255 - self.MEAN) / self.STD
        batch = np.ascontiguousarray(pixels.transpose(2, 0, 1)[None])
        logits = self.session.run(None, {self.session.get_inputs()[0].name: batch})[-1]
        probability = 1 / (1 + np.exp(-np.clip(np.asarray(logits, np.float32)[0, 0], -30, 30)))
        return masks.resize(probability, image.size)


class ClassicalSegmenter:
    """Colours found along the border are background, flood filled inwards. A sharp step in the picture stops the fill,
    so a white item on a white sheet keeps its outline."""

    name = "border-fill"
    LONG_EDGE = 640

    def mask(self, image: Image.Image) -> Mask:
        small = image.resize(masks.fit(*image.size, self.LONG_EDGE), Image.Resampling.BILINEAR)
        smooth = small.filter(ImageFilter.GaussianBlur(1))
        lab = to_oklab(np.asarray(smooth, np.float32) / 255)
        height, width = lab.shape[:2]
        band = max(3, round(0.03 * min(height, width)))
        border = np.ones((height, width), bool)
        border[band:-band, band:-band] = False

        centres, shares = kmeans(lab[border], 3)
        # A minor colour on the border is the item running off the edge, not the background.
        centres = centres[shares >= 0.1]
        distance = np.min([np.linalg.norm(lab - c, axis=2) for c in centres], axis=0)
        step = np.hypot(*(np.linalg.norm(np.gradient(lab, axis=a), axis=2) for a in (0, 1)))
        near = float(np.clip(2 * np.percentile(distance[border], 90), 0.02, 0.12))
        flat = float(np.clip(2.5 * np.percentile(step[border], 95), 0.01, 0.08))

        background = masks.reached_from_border((distance < near) & (step < flat))
        # The sharp step that stops the fill is a few pixels wide: give its background-coloured side back.
        for _ in range(4):
            background |= masks.dilate(background, 3) & (distance < 1.5 * near)
        item = masks.dilate(masks.erode(~background, 3), 3)  # drop specks
        item = masks.erode(masks.dilate(item, 5), 5)  # close nicks
        return masks.resize(item.astype(np.float32), image.size)


def load(model_path: Path) -> Segmenter:
    """A model file that is there but will not load raises; only a missing file falls back."""
    if model_path.is_file():
        return BiRefNetSegmenter.from_file(model_path)
    log("warning", "cut.no_model", segmenter=ClassicalSegmenter.name)
    return ClassicalSegmenter()
