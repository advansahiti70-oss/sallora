# The Sallora Box: camera test

**The question:** can an ordinary camera see when a table is seated, visited by a waiter, or needs clearing? The whole product depends on the answer, so we test it before building the rest.

The test watches a short video, follows the rules in [`docs/rules-and-flows.md`](../docs/rules-and-flows.md) (BR-07 to BR-10), and says what each table did and when. It runs on this computer and sends nothing anywhere (BR-01).

## Film a test video (about 3 minutes)

**Place the phone like a security camera:** high up (2 to 2.5 m, on a shelf or cupboard), about 3 m from the table, looking down at it. Turn it sideways and make sure it can't move. Normal 1080p video is fine. Film only people who are OK with it.

| Time | What happens |
|---|---|
| 0:00 | The table is empty and clean. Nobody is in the picture for 10 seconds. |
| 0:10 | Two friends sit down with two cups. They stay for a bit more than a minute. |
| about 0:40 | One of them stands up for 10 seconds, then sits down again. |
| 1:30 | A "waiter" comes, stands at the table for 10 seconds, and leaves. |
| 2:00 | The friends get up and leave. The cups stay on the table. |
| 2:30 | Somebody takes the cups away and leaves. |
| 2:40 | The table stays empty for 15 seconds. Stop. |

The times don't have to be exact. Put the video in `box/videos/`. That folder is git-ignored, because this repository is public.

## Run it

Once, to set it up (Python 3.12 or newer; on a Mac or Linux it is `box/.venv/bin/python`):

```bash
python -m venv box/.venv
box/.venv/Scripts/python -m pip install -r box/requirements.txt
box/.venv/Scripts/python box/get_model.py
```

For each video:

```bash
box/.venv/Scripts/python box/camera_test.py box/videos/test.mp4 --snapshot
```

Draw the table in `box/videos/test.tables.json`, reading the points off the grid on the snapshot, for example `{"T01": [[0.31, 0.52], [0.64, 0.50], [0.70, 0.83], [0.28, 0.86]]}`. (During a real setup, Claude proposes these outlines: Flow 1.6.) Then:

```bash
box/.venv/Scripts/python box/camera_test.py box/videos/test.mp4
```

The result is in `box/results/test/`: `moments.jpg` shows every change, `timeline.csv` has the numbers for each picture. In the result pictures **everything is blurred except the table tops**, so nobody can be recognised, not even someone the model missed. The snapshot has to show the room, so take it when nobody is in the picture.

The video is short, so the waits are too: seated after 10 s instead of 60, waiting after 40 s instead of 5 minutes, gone after 10 s instead of 60. `--real-times` uses the real rules.

Tests: `box/.venv/Scripts/python -m unittest discover -s box/tests -t box`

## The model

**RF-DETR Nano** (Apache 2.0), run with ONNX Runtime. It already knows people, cups, wine glasses, bottles, bowls and cutlery. It does not know plates. Its licence allows a closed, paid product. Ultralytics YOLO, which most tutorials use, needs a paid licence for that.

## What we know so far (3 December 2026)

Only practice clips, no real test video yet.

| Question | Result |
|---|---|
| Does it find the guests? | In [a clip of four people at desks](https://github.com/intel-iot-devkit/sample-videos) (fixed camera, 66 pictures), yes: three were found in every picture, the fourth in 62. It saw no cups on the empty desks. |
| Does a guest who stands up look like a waiter? | If anyone who stands counts as a visit, yes: in the same clip that restarted the timer of a table whose guest stood up. So a visit needs **one more person than the guests who sit there** (BR-08). With that, two guests stood up and neither was counted. |
| Does it see cups on a dirty table? | On [a real café table](https://commons.wikimedia.org/wiki/File:Starbucks_en_la_a%C4%89etcentro_Kristall_(Tjumeno).webm) (clip by RG72, CC BY-SA 4.0), both cups in all 7 pictures checked, 92 to 94% sure. |
| How small can a cup be? | In the whole picture it loses cups below about 70 pixels wide. **Zoomed in on the table**, it still found every 23-pixel cup, and 7 of 10 at 17 pixels. So the box must zoom in on each table. |
| Does the whole story work? | In a film put together from pieces of both clips: Free, Seated, Waiting, Visit, Needs clearing, Free, in the right order. Each came about 1 second after the rule says, and Free 6 seconds after the table was cleared. |
| How fast is it? | 0.15 s per look on a laptop (Intel i5-13420H, processor only). Not measured on the Sallora Box's N100. |

**What 23 pixels means for placing cameras** (calculated, not measured): with an ordinary 1080p camera and a 90° lens, a big mug is that wide at about 5 m, and a small macchiato cup at about 3 m. A 4K camera sees twice as far.

## Not proven yet

- A real table, filmed from where a security camera hangs, with guests sitting in front of the cups.
- Small macchiato cups, plates, napkins, and dim evening light.
- A waiter who bends down or only passes by.
- Four cameras and many tables at once on the N100.
