"""Pictures the camera test saves must never show who was there."""

import unittest

import numpy as np

from camera_test import Table, hide_people
from sallora_box.detector import Box
from sallora_box.table_state import SHORT

HEIGHT, WIDTH = 720, 1280
NOISE = np.random.default_rng(1).integers(0, 256, (HEIGHT, WIDTH, 3), np.uint8)  # every pixel is different: the finest detail
TABLE = Table("T01", [[0.4, 0.6], [0.6, 0.6], [0.6, 0.8], [0.4, 0.8]], WIDTH, HEIGHT, SHORT)


def detail(part: np.ndarray) -> float:
    """How much neighbouring pixels differ: about 85 in pure noise, close to 0 when only large blocks are left."""
    return float(np.abs(np.diff(part.astype(int), axis=1)).mean())


class SavedPictures(unittest.TestCase):
    def test_br03_everything_but_the_table_is_hidden_even_when_the_model_finds_nobody(self):
        saved = hide_people(NOISE, people=[], tables=[TABLE])
        self.assertGreater(detail(saved[460:560, 560:720]), 60, "the table top must stay sharp")
        for name, part in {"left": saved[:, :450], "right": saved[:, 830:], "above": saved[:400], "below": saved[610:]}.items():
            self.assertLess(detail(part), 5, f"you can still see details {name} of the table")

    def test_br03_a_person_leaning_over_the_table_is_hidden_too(self):
        leaning = Box("person", 0.2, 560, 300, 700, 560)
        saved = hide_people(NOISE, people=[leaning], tables=[TABLE])
        self.assertLess(detail(saved[440:560, 560:700]), 5)

    def test_the_snapshot_hides_the_people_it_finds_and_keeps_the_room(self):
        guest = Box("person", 0.9, 200, 200, 400, 600)
        saved = hide_people(NOISE, people=[guest], tables=None)
        self.assertLess(detail(saved[200:600, 200:400]), 5)
        self.assertGreater(detail(saved[:, 700:]), 60)


if __name__ == "__main__":
    unittest.main()
