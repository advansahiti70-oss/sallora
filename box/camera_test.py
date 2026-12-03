"""The camera test: can an ordinary camera see when a table is seated, visited, or needs clearing?

    1. box/.venv/Scripts/python box/camera_test.py VIDEO --snapshot    saves one picture, to draw the tables on
    2. box/.venv/Scripts/python box/camera_test.py VIDEO               watches the video and says what each table did

The tables are outlines in a file next to the video, VIDEO.tables.json, with points from 0 to 1 like
`zones.polygon` in the data model: {"T01": [[0.31, 0.52], [0.64, 0.50], [0.70, 0.83], [0.28, 0.86]]}

Everything stays on this computer (BR-01). In the result pictures everything is blurred except the table tops, so
nobody can be recognised, not even someone the model missed. The snapshot must show the room to draw on it, and there
only the people the model finds are blurred: take it when nobody is in the picture.
A test video is short, so the waiting times are shorter than the real rules, unless you add --real-times.
"""

from __future__ import annotations

import argparse
import csv
import json
import time
from collections.abc import Iterator
from dataclasses import asdict, replace
from pathlib import Path

import cv2
import numpy as np

from get_model import MODEL_FILE
from sallora_box.detector import Box, Detector
from sallora_box.table_state import SHORT, Rules, Seen, TableState

# How the camera's boxes become "at the table" and "standing". First guesses: the test videos tell us if they hold.
REACH = 1.6  # the table outline made this much bigger is where its guests and visitors are
ON_TABLE = 1.1  # things count when they stand on the table, with a little margin
STANDING = 1.6  # a person at least this many times taller than wide is standing
SURE = 0.5  # how sure the model must be (0 to 1) before we count a person...
PERHAPS = 0.1  # ...and before we hide one: when in doubt, hide

# Brand colours (docs/brand-book.md), written blue-green-red for OpenCV. Status colours always sit on Ink, with a word.
INK, CREMA = (51, 32, 23), (236, 245, 250)
STATUS = {"free": (107, 160, 34), "seated": (240, 125, 76), "waiting": (77, 72, 229), "needs_clearing": (36, 165, 245)}
WORDS = {"free": "Free", "seated": "Seated", "waiting": "Waiting", "needs_clearing": "Needs clearing", "visit": "Visit"}
FONT = cv2.FONT_HERSHEY_SIMPLEX


class Table:
    """One table in the picture: where it is, and what it is doing."""

    def __init__(self, name: str, points: list[list[float]], width: int, height: int, rules: Rules) -> None:
        self.name = name
        self.outline = (np.array(points) * (width, height)).astype(np.float32)
        self.reach = self._bigger(REACH)
        self.on_table = self._bigger(ON_TABLE)
        self.state = TableState(rules)
        x1, y1 = self._bigger(1.4).min(axis=0)
        x2, y2 = self._bigger(1.4).max(axis=0)
        self.region = (max(int(x1), 0), max(int(y1), 0), min(int(x2), width), min(int(y2), height))

    def _bigger(self, factor: float) -> np.ndarray:
        middle = self.outline.mean(axis=0)
        return ((self.outline - middle) * factor + middle).astype(np.float32)

    def distance(self, point: tuple[float, float]) -> float:
        """Pixels from the table's edge: positive inside, negative outside."""
        return cv2.pointPolygonTest(self.outline, point, True)

    def reaches(self, point: tuple[float, float]) -> bool:
        return cv2.pointPolygonTest(self.reach, point, False) >= 0

    def holds(self, thing: Box) -> bool:
        return cv2.pointPolygonTest(self.on_table, thing.foot, False) >= 0

    def timer(self, now: float) -> float:
        counts_from_visit = self.state.state in ("seated", "waiting")
        return now - (self.state.last_visit if counts_from_visit else self.state.state_since)


def pictures(video: Path, per_second: float) -> Iterator[tuple[float, np.ndarray]]:
    """The video as a few pictures per second, each with its time. Frames in between are skipped, not stored."""
    capture = cv2.VideoCapture(str(video))
    if not capture.isOpened():
        raise SystemExit(f"This video can't be opened: {video}")
    step, next_at = 1 / per_second, 0.0
    while capture.grab():
        at = capture.get(cv2.CAP_PROP_POS_MSEC) / 1000
        if at < next_at - 1e-3:
            continue
        ok, picture = capture.retrieve()
        if not ok:
            continue
        yield at, picture
        while next_at <= at + 1e-3:
            next_at += step
    capture.release()


def at_which_table(people: list[Box], tables: list[Table]) -> dict[str, list[Box]]:
    """Every person belongs to the nearest table within reach, or to none."""
    seats: dict[str, list[Box]] = {table.name: [] for table in tables}
    for person in people:
        near = [table for table in tables if table.reaches(person.foot)]
        if near:
            seats[max(near, key=lambda table: table.distance(person.foot)).name].append(person)
    return seats


# ---------------------------------------------------------------------------
# Pictures for us to look at
# ---------------------------------------------------------------------------


def in_blocks(picture: np.ndarray) -> np.ndarray:
    """The picture as coloured blocks, 36 from top to bottom: enough to see that somebody is there, not who."""
    height, width = picture.shape[:2]
    small = cv2.resize(picture, (round(width * 36 / height), 36), interpolation=cv2.INTER_AREA)
    return cv2.resize(small, (width, height), interpolation=cv2.INTER_NEAREST)


def hide_people(picture: np.ndarray, people: list[Box], tables: list[Table] | None) -> np.ndarray:
    """With tables: only the table tops stay sharp. Without (the snapshot): only the people found are hidden."""
    height, width = picture.shape[:2]
    sharp = np.full((height, width), 0 if tables else 255, np.uint8)
    for table in tables or []:
        cv2.fillPoly(sharp, [table.on_table.astype(np.int32)], 255)
    for person in people:
        margin = (person.x2 - person.x1) * 0.1
        corners = (int(person.x1 - margin), int(person.y1 - margin)), (int(person.x2 + margin), int(person.y2 + margin))
        cv2.rectangle(sharp, *corners, 0, -1)
    return np.where(sharp[..., None] > 0, picture, in_blocks(picture))


def clock(seconds: float) -> str:
    return f"{int(seconds) // 60}:{int(seconds) % 60:02d}"


def draw(picture: np.ndarray, now: float, tables: list[Table], people: list[Box], things: list[Box]) -> np.ndarray:
    view = hide_people(picture, people, tables)
    size = view.shape[1] / 1280
    thick = max(round(2 * size), 1)
    for person in (person for person in people if person.score >= SURE):
        cv2.rectangle(view, (int(person.x1), int(person.y1)), (int(person.x2), int(person.y2)), CREMA, thick)
    for thing in things:
        cv2.rectangle(view, (int(thing.x1), int(thing.y1)), (int(thing.x2), int(thing.y2)), STATUS["needs_clearing"], thick)
    for table in tables:
        colour = STATUS[table.state.state]
        cv2.polylines(view, [table.outline.astype(np.int32)], True, colour, thick * 2, cv2.LINE_AA)
        text = f"{table.name}  {WORDS[table.state.state]}  {clock(table.timer(now))}"
        (text_width, text_height), _ = cv2.getTextSize(text, FONT, 0.8 * size, thick)
        x, y = int(table.outline[:, 0].min()), int(table.outline[:, 1].max()) + int(12 * size)
        y = min(y, view.shape[0] - text_height - int(26 * size))
        cv2.rectangle(view, (x, y), (x + text_width + int(36 * size), y + text_height + int(22 * size)), INK, -1)
        cv2.circle(view, (x + int(14 * size), y + (text_height + int(22 * size)) // 2), int(6 * size), colour, -1, cv2.LINE_AA)
        cv2.putText(view, text, (x + int(28 * size), y + text_height + int(10 * size)), FONT, 0.8 * size, CREMA, thick, cv2.LINE_AA)
    return view


def contact_sheet(moments: list[tuple[str, np.ndarray]], columns: int = 2, width: int = 760) -> np.ndarray:
    tiles = []
    for caption, picture in moments:
        small = cv2.resize(picture, (width, round(picture.shape[0] * width / picture.shape[1])), interpolation=cv2.INTER_AREA)
        bar = np.full((44, width, 3), INK, np.uint8)
        cv2.putText(bar, caption, (14, 30), FONT, 0.75, CREMA, 2, cv2.LINE_AA)
        tiles.append(np.vstack([bar, small]))
    while len(tiles) % columns:
        tiles.append(np.full_like(tiles[0], CREMA))
    return np.vstack([np.hstack(tiles[i : i + columns]) for i in range(0, len(tiles), columns)])


def save_picture(file: Path, picture: np.ndarray) -> None:
    file.write_bytes(cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 88])[1].tobytes())


def save_snapshot(video: Path, at: float, detector: Detector) -> None:
    """One picture with a 0-to-1 grid on it, so the table outlines can be read off."""
    now, picture = 0.0, None
    for now, picture in pictures(video, per_second=2):
        if now >= at:
            break
    if picture is None:
        raise SystemExit("There are no pictures in this video.")
    people = [box for box in detector.find(picture, person_score=PERHAPS) if box.label == "person"]
    picture = hide_people(picture, people, tables=None)
    height, width = picture.shape[:2]
    for tenth in range(1, 10):
        x, y = width * tenth // 10, height * tenth // 10
        cv2.line(picture, (x, 0), (x, height), CREMA, 1)
        cv2.line(picture, (0, y), (width, y), CREMA, 1)
        cv2.putText(picture, f".{tenth}", (x + 4, 24), FONT, 0.8, CREMA, 2, cv2.LINE_AA)
        cv2.putText(picture, f".{tenth}", (4, y - 6), FONT, 0.8, CREMA, 2, cv2.LINE_AA)
    file = video.with_suffix(".snapshot.jpg")
    save_picture(file, picture)
    seen = sum(person.score >= SURE for person in people)
    if seen:
        print(f"Careful: {seen} people are in this picture. Choose a moment without people, e.g. --snapshot 3")
    print(f"Saved {file} (the picture at {clock(now)}).\nNow draw the tables in {video.with_suffix('.tables.json')}")


# ---------------------------------------------------------------------------
# The test
# ---------------------------------------------------------------------------


def watch(video: Path, outlines: dict[str, list[list[float]]], rules: Rules, per_second: float, out: Path, detector: Detector) -> dict:
    tables: list[Table] = []
    rows, story, moments, times = [], [], [], []
    now, view = 0.0, None

    for now, picture in pictures(video, per_second):
        if not tables:
            height, width = picture.shape[:2]
            tables = [Table(name, points, width, height, rules) for name, points in outlines.items()]

        started = time.perf_counter()
        whole = detector.find(picture, person_score=PERHAPS)  # the whole picture, for people
        looked = time.perf_counter()
        people = [box for box in whole if box.label == "person"]
        seats = at_which_table([person for person in people if person.score >= SURE], tables)
        things: list[Box] = []
        happened: dict[str, list[str]] = {}

        for table in tables:
            # Cups are tiny in a whole picture, so look again at the table alone.
            close_up = [box for box in detector.find(picture, table.region) if box.label != "person" and table.holds(box)]
            from_afar = [box for box in whole if box.label != "person" and table.holds(box)]
            things += close_up
            here = seats[table.name]
            seen = Seen(len(here), sum(person.height_to_width >= STANDING for person in here), len(close_up))
            for change in table.state.update(now, seen):
                story.append({"at": round(change.at, 1), "table": table.name, "what": change.what})
                happened.setdefault(WORDS[change.what], []).append(table.name)
            rows.append([round(now, 2), table.name, seen.people, seen.standing, seen.items, len(from_afar), table.state.state])
        times.append((looked - started, time.perf_counter() - looked))

        view = draw(picture, now, tables, people, things)
        if happened or not moments:
            what = " / ".join(f"{word}: {', '.join(names)}" for word, names in happened.items())
            moments.append((f"{clock(now)}  {what or 'Start'}", view))

    if view is None:
        raise SystemExit("There are no pictures in this video.")
    moments.append((f"{clock(now)}  End", view))

    out.mkdir(parents=True, exist_ok=True)
    save_picture(out / "moments.jpg", contact_sheet(moments[:16]))
    with (out / "timeline.csv").open("w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file)
        writer.writerow(["seconds", "table", "people", "standing", "things_close_up", "things_from_afar", "state"])
        writer.writerows(rows)
    summary = {
        "video": video.name,
        "seconds": round(now, 1),
        "pictures_checked": len(times),
        "rules_in_seconds": asdict(rules),
        "ms_per_whole_picture": round(1000 * float(np.median([whole for whole, _ in times]))),
        "ms_per_table_close_up": round(1000 * float(np.median([close for _, close in times])) / len(tables)),
        "story": story,
    }
    (out / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("video", type=Path)
    parser.add_argument("--snapshot", type=float, nargs="?", const=0.0, metavar="SECOND", help="save one picture to draw the tables on, then stop")
    parser.add_argument("--tables", type=Path, help="the outlines (default: next to the video)")
    parser.add_argument("--out", type=Path, help="where the results go (default: box/results/<video>)")
    parser.add_argument("--per-second", type=float, default=2, help="pictures to check per second (default 2)")
    parser.add_argument("--real-times", action="store_true", help="use the real waiting times (BR-07 to BR-10)")
    for name, value in asdict(SHORT).items():
        parser.add_argument(f"--{name.replace('_', '-')}", type=float, metavar="SECONDS", help=f"default {value:g} in this test")
    args = parser.parse_args()

    if not MODEL_FILE.exists():
        raise SystemExit("The camera model is missing. Run: box/.venv/Scripts/python box/get_model.py")
    detector = Detector(MODEL_FILE)

    if args.snapshot is not None:
        save_snapshot(args.video, args.snapshot, detector)
        return

    tables_file = args.tables or args.video.with_suffix(".tables.json")
    if not tables_file.exists():
        raise SystemExit(f"Draw the tables first: {tables_file} is missing. Add --snapshot to get a picture to draw on.")
    outlines = json.loads(tables_file.read_text(encoding="utf-8"))
    chosen = {name: getattr(args, name) for name in asdict(SHORT) if getattr(args, name) is not None}
    rules = replace(Rules() if args.real_times else SHORT, **chosen)
    out = args.out or Path(__file__).parent / "results" / args.video.stem

    summary = watch(args.video, outlines, rules, args.per_second, out, detector)

    print(f"\n{summary['video']}: {clock(summary['seconds'])} long, {summary['pictures_checked']} pictures checked")
    print("Times used: " + ", ".join(f"{name.replace('_', ' ')} {value:g} s" for name, value in summary["rules_in_seconds"].items()))
    for name in outlines:
        print(f"\n  {name}\n    0:00  Free")
        for step in summary["story"]:
            if step["table"] == name:
                print(f"    {clock(step['at'])}  {WORDS[step['what']]}")
    print(f"\nSpeed on this computer: {summary['ms_per_whole_picture']} ms for a whole picture, "
          f"{summary['ms_per_table_close_up']} ms to look closely at one table")
    print(f"Look at the result: {out / 'moments.jpg'}")


if __name__ == "__main__":
    main()
