"""Finds people and the things left on a table in one picture, with RF-DETR Nano (Apache 2.0).

BR-02: the model only says "a person is here". It knows no faces, names, ages or genders.
BR-01: it runs on this computer. No picture is sent anywhere.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

INPUT_SIZE = 384  # the model always looks at 384 x 384 pixels

# Class numbers of the COCO dataset the model was trained on. COCO has no "plate".
PERSON = 1
ITEMS = {44: "bottle", 46: "wine glass", 47: "cup", 48: "fork", 49: "knife", 50: "spoon", 51: "bowl"}

# The model was trained on pictures normalised with these numbers. Without them it misses more people and cups.
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)


@dataclass(frozen=True)
class Box:
    """One thing the model found, in pixels of the whole picture."""

    label: str
    score: float
    x1: float
    y1: float
    x2: float
    y2: float

    @property
    def foot(self) -> tuple[float, float]:
        """The middle of the bottom edge: where a person or a cup touches the floor, the chair or the table."""
        return (self.x1 + self.x2) / 2, self.y2

    @property
    def height_to_width(self) -> float:
        return (self.y2 - self.y1) / max(self.x2 - self.x1, 1)


class Detector:
    def __init__(self, model_file: Path) -> None:
        self._session = ort.InferenceSession(str(model_file), providers=["CPUExecutionProvider"])

    def find(
        self,
        picture: np.ndarray,
        region: tuple[int, int, int, int] | None = None,
        person_score: float = 0.5,
        item_score: float = 0.4,
    ) -> list[Box]:
        """People and items in the picture. With a region (x1, y1, x2, y2), it zooms in and looks only there.

        The scores say how sure the model must be, from 0 to 1.
        """
        left, top, right, bottom = region or (0, 0, picture.shape[1], picture.shape[0])
        part = picture[top:bottom, left:right]
        height, width = part.shape[:2]

        shrinking = width > INPUT_SIZE or height > INPUT_SIZE
        small = cv2.resize(part, (INPUT_SIZE, INPUT_SIZE), interpolation=cv2.INTER_AREA if shrinking else cv2.INTER_LINEAR)
        pixels = (cv2.cvtColor(small, cv2.COLOR_BGR2RGB).astype(np.float32) / 255 - MEAN) / STD
        boxes, logits = self._session.run(["pred_boxes", "logits"], {"pixel_values": pixels.transpose(2, 0, 1)[None]})

        scores = 1 / (1 + np.exp(-logits[0]))
        found: list[Box] = []
        for (cx, cy, w, h), row in zip(boxes[0], scores, strict=True):
            number = int(row.argmax())
            score = float(row[number])
            if number == PERSON and score >= person_score:
                label = "person"
            elif number in ITEMS and score >= item_score:
                label = ITEMS[number]
            else:
                continue
            found.append(
                Box(
                    label,
                    score,
                    left + float(cx - w / 2) * width,
                    top + float(cy - h / 2) * height,
                    left + float(cx + w / 2) * width,
                    top + float(cy + h / 2) * height,
                )
            )
        return _without_doubles(found)


def _without_doubles(boxes: list[Box], same: float = 0.7) -> list[Box]:
    """The model sometimes finds the same person or cup twice. Keep the surest one."""
    kept: list[Box] = []
    for box in sorted(boxes, key=lambda b: b.score, reverse=True):
        alike = [other for other in kept if (other.label == "person") == (box.label == "person")]
        if not any(_overlap(box, other) > same for other in alike):
            kept.append(box)
    return kept


def _overlap(a: Box, b: Box) -> float:
    """Shared area divided by total area: 1 = the same box, 0 = no overlap."""
    width = min(a.x2, b.x2) - max(a.x1, b.x1)
    height = min(a.y2, b.y2) - max(a.y1, b.y1)
    if width <= 0 or height <= 0:
        return 0.0
    shared = width * height
    return shared / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - shared)
