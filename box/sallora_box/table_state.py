"""What one table is doing, decided from what the camera sees. The rules are in docs/rules-and-flows.md.

This file never gets a picture, only three numbers per moment: how many people are at the table, how many
of them stand, and how many things are on it. BR-02: it counts people, it never recognises them.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from statistics import median_low
from typing import Literal

State = Literal["free", "seated", "waiting", "needs_clearing"]

# One wrong picture must not change a table. These are about the camera, not about the business rules.
SMOOTH_SECONDS = 2.5  # people: the middle value of the last moments
ITEM_SECONDS = 5.0  # cups are small and come and go: look at a longer stretch...
ITEM_SHARE = 0.3  # ...and believe in them when they are in at least 3 of 10 pictures
CLEAR_SECONDS = 3.0  # a cleared table must stay empty for a moment, or an arm in front of a cup would "clear" it


@dataclass(frozen=True)
class Rules:
    """All in seconds. The defaults are the real business rules."""

    seated_after: float = 60  # BR-07: a person in the zone for 60 s in a row
    visit_after: float = 5  # BR-08: someone standing at the table's edge for 5 s
    waiting_after: float = 5 * 60  # BR-09: no visit for 5 minutes (a venue can choose 2 to 15)
    gone_after: float = 60  # BR-10: the guests have been gone for 60 s


# For a test video of two or three minutes: the same rules, with shorter waits.
SHORT = Rules(seated_after=10, visit_after=5, waiting_after=40, gone_after=10)


@dataclass(frozen=True)
class Seen:
    """What the camera sees at one table at one moment."""

    people: int  # everyone at the table, sitting or standing
    standing: int  # how many of them stand
    items: int  # cups, glasses, bottles... on the table


@dataclass(frozen=True)
class Change:
    at: float  # seconds
    what: State | Literal["visit"]


class TableState:
    def __init__(self, rules: Rules = Rules()) -> None:
        self.rules = rules
        self.state: State = "free"
        self.state_since = 0.0
        self.last_visit = 0.0  # the timer on the board counts from here (BR-08)
        self.party = 0  # how many guests sit here
        self._moments: deque[tuple[float, Seen]] = deque()
        self._since: dict[str, float] = {}
        self._visit_told = False

    def update(self, now: float, seen: Seen) -> list[Change]:
        """Call it for every picture, in order. Returns what changed at this moment, if anything."""
        self._moments.append((now, seen))
        while self._moments[0][0] < now - ITEM_SECONDS:
            self._moments.popleft()

        recent = [s for at, s in self._moments if at > now - SMOOTH_SECONDS]
        people = median_low(s.people for s in recent)
        standing = median_low(s.standing for s in recent)
        items = sum(s.items > 0 for _, s in self._moments) / len(self._moments) >= ITEM_SHARE

        if standing == 0:
            self.party = people

        someone = self._lasts("someone", now, people > 0)
        nobody = self._lasts("nobody", now, people == 0)
        # BR-08: a visit is someone EXTRA who stands. A guest who gets up to wave or put on a coat is not a visit,
        # otherwise the table that needs a waiter most would restart its own timer.
        visitor = self._lasts("visitor", now, standing > 0 and people > self.party)
        if visitor is None:
            self._visit_told = False
        clear = self._lasts("clear", now, people == 0 and not items)

        changes: list[Change] = []

        if self.state in ("seated", "waiting"):
            if visitor is not None and visitor >= self.rules.visit_after:
                if not self._visit_told:  # tell each visit once...
                    changes.append(Change(now, "visit"))
                    self._visit_told = True
                self.last_visit = now  # ...but the timer only starts again when the visitor leaves
                if self.state == "waiting":
                    changes.append(self._become("seated", now))
            elif nobody is not None and nobody >= self.rules.gone_after:
                changes.append(self._become("needs_clearing" if items else "free", now))  # BR-10
            elif self.state == "seated" and now - self.last_visit >= self.rules.waiting_after:
                changes.append(self._become("waiting", now))  # BR-09

        elif someone is not None and someone >= self.rules.seated_after:
            changes.append(self._become("seated", now))  # BR-07: also when new guests sit at an uncleared table
            self.last_visit = now

        elif self.state == "needs_clearing" and clear is not None and clear >= CLEAR_SECONDS:
            changes.append(self._become("free", now))

        return changes

    def _become(self, state: State, now: float) -> Change:
        self.state = state
        self.state_since = now
        return Change(now, state)

    def _lasts(self, what: str, now: float, true_now: bool) -> float | None:
        """For how many seconds in a row something has been true. None when it isn't true now."""
        if not true_now:
            self._since.pop(what, None)
            return None
        return now - self._since.setdefault(what, now)
