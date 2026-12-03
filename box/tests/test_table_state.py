"""The business rules for one table, checked without a camera.

    box/.venv/Scripts/python -m unittest discover -s box/tests -t box
"""

import unittest

from sallora_box.table_state import Rules, Seen, TableState

EMPTY = Seen(people=0, standing=0, items=0)
CUPS_LEFT = Seen(people=0, standing=0, items=2)
TWO_GUESTS = Seen(people=2, standing=0, items=2)
GUESTS_AND_WAITER = Seen(people=3, standing=1, items=2)
ONE_GUEST_STANDS_UP = Seen(people=2, standing=1, items=2)


class Film:
    """Plays a made-up evening at one table, two pictures per second."""

    def __init__(self, rules: Rules = Rules()) -> None:
        self.table = TableState(rules)
        self.now = 0.0
        self.changes: list[tuple[int, str]] = []

    def play(self, seconds: float, seen: Seen) -> "Film":
        for _ in range(int(seconds * 2)):
            self.changes += [(round(change.at), change.what) for change in self.table.update(self.now, seen)]
            self.now += 0.5
        return self

    @property
    def what(self) -> list[str]:
        return [what for _, what in self.changes]


class TableRules(unittest.TestCase):
    def test_br07_seated_only_after_60_seconds_in_a_row(self):
        film = Film().play(10, EMPTY).play(58, TWO_GUESTS)
        self.assertEqual(film.table.state, "free")
        film.play(6, TWO_GUESTS)
        self.assertEqual(film.table.state, "seated")

    def test_br07_people_walking_past_do_not_count(self):
        film = Film()
        for _ in range(10):
            film.play(20, Seen(people=1, standing=1, items=0)).play(10, EMPTY)
        self.assertEqual(film.what, [])

    def test_br08_a_visit_takes_5_seconds_and_is_told_once(self):
        film = Film().play(70, TWO_GUESTS).play(4, GUESTS_AND_WAITER).play(20, TWO_GUESTS)
        self.assertEqual(film.what, ["seated"])
        film.play(30, GUESTS_AND_WAITER).play(20, TWO_GUESTS)
        self.assertEqual(film.what, ["seated", "visit"])

    def test_br08_a_quick_waiter_who_is_there_before_the_table_counts_as_seated_is_told_too(self):
        film = Film().play(30, TWO_GUESTS).play(50, GUESTS_AND_WAITER).play(20, TWO_GUESTS)
        self.assertEqual(film.what, ["seated", "visit"])

    def test_br08_a_guest_who_stands_up_is_not_a_visit(self):
        # Seated at 1:01, so waiting at 6:01. If standing up counted as a visit, it would be after 6:40.
        film = Film().play(70, TWO_GUESTS).play(30, ONE_GUEST_STANDS_UP).play(270, TWO_GUESTS)
        self.assertEqual(film.what, ["seated", "waiting"])

    def test_br09_waiting_after_5_minutes_without_a_visit(self):
        film = Film().play(60 + 5 * 60 - 5, TWO_GUESTS)
        self.assertEqual(film.table.state, "seated")
        film.play(10, TWO_GUESTS)
        self.assertEqual(film.table.state, "waiting")

    def test_br09_every_visit_restarts_the_timer(self):
        film = Film().play(240, TWO_GUESTS).play(10, GUESTS_AND_WAITER).play(280, TWO_GUESTS)
        self.assertEqual(film.what, ["seated", "visit"])
        film.play(30, TWO_GUESTS)
        self.assertEqual(film.what, ["seated", "visit", "waiting"])

    def test_br09_a_visit_ends_the_waiting(self):
        film = Film().play(400, TWO_GUESTS).play(10, GUESTS_AND_WAITER)
        self.assertEqual(film.what, ["seated", "waiting", "visit", "seated"])

    def test_br10_guests_gone_and_cups_left_means_needs_clearing_until_it_is_cleared(self):
        film = Film().play(70, TWO_GUESTS).play(55, CUPS_LEFT)
        self.assertEqual(film.table.state, "seated")
        film.play(10, CUPS_LEFT)
        self.assertEqual(film.table.state, "needs_clearing")
        film.play(10, Seen(people=1, standing=1, items=1)).play(12, EMPTY)
        self.assertEqual(film.what, ["seated", "needs_clearing", "free"])

    def test_br10_guests_gone_and_nothing_left_means_free(self):
        film = Film().play(70, TWO_GUESTS).play(70, EMPTY)
        self.assertEqual(film.what, ["seated", "free"])

    def test_br07_new_guests_at_an_uncleared_table_are_seated(self):
        film = Film().play(70, TWO_GUESTS).play(70, CUPS_LEFT).play(70, TWO_GUESTS)
        self.assertEqual(film.what, ["seated", "needs_clearing", "seated"])

    def test_one_wrong_picture_changes_nothing(self):
        film = Film()
        for _ in range(40):  # two minutes in which the camera loses the guests for half a second, again and again
            film.play(2.5, TWO_GUESTS).play(0.5, EMPTY)
        self.assertEqual(film.what, ["seated"])


if __name__ == "__main__":
    unittest.main()
