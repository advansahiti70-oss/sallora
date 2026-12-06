# Sallora: instructions for Claude Code

Sallora turns a café or restaurant's existing CCTV cameras into a live table board for waiters and a nightly report for the owner. Market: Kosovo and North Macedonia.

## Rule zero: read `docs/` before you change anything

1. `docs/rules-and-flows.md`: roles, flows and business rules (BR-01…BR-27). **This is the source of truth for product logic.** Cite rule IDs in code comments and tests (e.g. `// BR-07: seated after 60 s in zone`).
2. `docs/brand-book.md`: colours, fonts, tone of voice. Use its CSS tokens (`frontend/src/styles/tokens.css`); never hard-code other colours.
3. `docs/business.md`: who the customer is, pricing (€39 per venue per month), costs.
4. `docs/stack.md`: the stack and why. `docs/data-model.md`: the 24 tables and how they link.

## Stack

- **Front end:** React 19 + Vite 8 + TypeScript in `frontend/`. The landing page (`/`), the free-pilot sign-up (`/sign-up`), and pages for staff: the live table board (`/board`), the team (`/team`), the venue's waiting and clearing time (`/settings`) and what an invite link opens (`/invite`).
- **Back end:** Hono 4 on Node.js 24 + TypeScript in `backend/`. It answers `GET /health`, signs owners up and people in, keeps every open board up to date with Server-Sent Events, takes the staff's taps, has a door for the Sallora Box, and runs a clock that turns tables *Waiting* and opens the alerts. What they say to each other is in `backend/src/board/contract.ts` and `backend/src/people/contract.ts`, and the front end imports those types as `@sallora/backend/contract`.
- **Database:** SQLite, one file at `backend/data/sallora.db` (git-ignored), through Drizzle ORM + better-sqlite3. Models in `backend/src/db/schema.ts`, migrations in `backend/drizzle/`.
- **Sallora Box:** Python in `box/`, so far only the camera test (read `box/README.md`). Camera model: RF-DETR Nano (Apache 2.0) through ONNX Runtime. Don't switch to Ultralytics YOLO: without a paid licence, a closed product may not use it.
- **One npm workspace:** run every command from the repository root. Node 24 (`.nvmrc`), at least 22.12.
- **No install scripts:** `.npmrc` sets `ignore-scripts=true`, so a classmate's `npm install` never compiles anything. Only add dependencies that ship prebuilt binaries (no node-gyp).

## Folder layout

```
CLAUDE.md · README.md · package.json (workspaces + scripts) · .npmrc · .nvmrc
docs/        product docs (read first), brand files, stack.md, data-model.md (+ .svg, .dbml), hand-in/
frontend/    React + Vite
  src/App.tsx                 picks the page: /, /sign-up, /board, /team, /settings or /invite
  src/landing/                the landing page
  src/board/                  the live table board: Board.tsx (screen), useBoard.ts (live data), logic.ts (tested)
  src/people/                 SignedIn.tsx (the gate of /board, /team, /settings), SignIn.tsx, SignUp.tsx, Invite.tsx, Team.tsx, Settings.tsx, logic.ts (tested)
  src/components/             Logo, LanguageSwitcher, and for the staff's pages: StaffPage (their frame), Sheet, Field (with its error line)
  src/call.ts                 every question to the back end goes through here
  src/i18n/messages.ts        every user-facing string in sq, mk, en
  src/styles/tokens.css       brand tokens (copied from the brand book)
  public/                     favicon (the Sallora mark)
backend/     Hono + Drizzle + SQLite
  src/index.ts                starts the server (API_PORT, default 3000)
  src/app.ts                  builds the app, with OPEN_DOORS: the only doors under /api open without signing in; tests call it without a server
  src/refuse.ts               every refusal: its status code, and a message for people who read the API
  src/routes/health.ts        GET /health
  src/routes/sign-in.ts       POST /api/sign-up, /api/sign-in and /api/sign-out · GET and PATCH /api/me · POST /api/invite/open and /accept
  src/routes/team.ts          /api/team: the people and the invite links of a venue
  src/routes/board.ts         GET /api/board · GET /api/board/live · POST /api/tables/:number/taps
  src/routes/settings.ts      GET and PATCH /api/settings: the waiting time and the clearing time (BR-09, BR-10)
  src/routes/box.ts           POST /api/box/events, with the box's own key
  src/board/contract.ts       the types the board, the box and the server share
  src/board/changes.ts        everything that can change a table: news from the box, and taps
  src/board/clock.ts          what happens while nothing happens: Waiting (BR-09), alerts (BR-10, BR-12, BR-13)
  src/people/                 signing up and in (BR-24 to BR-27): accounts, passwords, sessions, sign-up.ts, invite links, the team
  src/people/roles.ts         who may do what: the roles table as code
  src/people/signed-in.ts     the cookie, and the lock in front of /api: closedByDefault
  src/people/invite-owner.ts  npm run invite:owner
  src/db/schema.ts            THE data model
  src/db/client.ts            opens SQLite (foreign keys on, WAL)
  src/db/migrate.ts           npm run db:migrate (then demo/seed.ts adds the practice café)
  src/db/history.ts           npm run db:history: what happened at the tables, and how fast alerts were answered
  src/db/diagram*.ts          npm run db:diagram (docs/data-model.svg + .dbml)
  demo/                       the practice café: seed.ts (test logins per role), practice.ts (its pretend box in npm run dev),
                              start.ts (npm run demo, with a database of its own)
  drizzle/                    migrations, generated: never edit one that has run
  test/                       node:test tests, named after the rules they check (frontend/test/ too)
box/         the Sallora Box in Python: so far only the camera test
  README.md                   how to film a test video, how to run it, what we know so far
  camera_test.py              watches a video and says what each table did
  sallora_box/detector.py     finds people, cups, glasses and bottles in one picture
  sallora_box/table_state.py  BR-07 to BR-10 for one table: gets numbers, never a picture
  tests/                      unittest tests, named after the rules they check
  models/ videos/ results/    git-ignored
```

## Commands (from the repository root)

| Command | What it does |
|---|---|
| `npm install` | Installs the front end and back end |
| `npm run db:migrate` | Creates or updates `backend/data/sallora.db`, lists its tables, and adds the practice café with one test login per role (password `macchiato`; never when `APP_URL` is https) |
| `npm run dev` | Front end on http://localhost:5173, back end on http://localhost:3000/health, and a pretend box for the practice café |
| `npm run demo` | The same practice café in its own database (`backend/data/demo.db`), new every time |
| `npm run db:history -- 4` | What happened at table 4 (or every table), from the database: never who |
| `npm run invite:owner "Kafe Rrapi" Prishtina XK 044123456` | Opens a venue in `sallora.db`, or finds it, and prints the invite link for its owner |
| `npm test` | Back-end and front-end tests |
| `npm run typecheck` · `npm run lint` · `npm run build` | Run before saying a change is done |
| `npm run db:generate -- --name what-changed` | After editing `schema.ts`: writes the next migration |
| `npm run db:diagram` | Redraws `docs/data-model.svg` and `docs/data-model.dbml` |
| `npm run db:studio` | Browse the database in Drizzle Studio |
| `box/.venv/Scripts/python -m unittest discover -s box/tests -t box` | Box tests (set up the box first: `box/README.md`) |
| `box/.venv/Scripts/python box/camera_test.py VIDEO` | The camera test |

## Working rules

- **Data model:** change it only in `backend/src/db/schema.ts`, then `db:generate`, `db:migrate` and `db:diagram`, and update `docs/data-model.md`. Never edit an applied migration.
- **Front end:** brand tokens only; the Saffron arc is the only animation; every string goes in `src/i18n/messages.ts` in all three languages, also the names of the months, because Chrome can't write dates in Albanian or Macedonian.
- **Board:** status colours only there, on Ink, always with a word and a timer. A button that acts at once must not move under a finger (`useHoldsStill`). When the data may be old, say so and switch the buttons off.
- **Signing in:** every door under `/api` is closed to signed-out visitors by `closedByDefault` in `app.ts`. A door that must open without signing in goes into `OPEN_DOORS` and into the list in `test/sign-in.test.ts` (a test fails otherwise). Every other door names its roles with `onlyFor(db, action)` from `people/roles.ts`, and takes the venue from `c.get('me')`, never from the request: an id of another venue is answered with 404. Refusals go through `refuse()` in `src/refuse.ts`. The gate in the front end is only for comfort.
- **Who is signed in stays out of the data:** never store who tapped, or when somebody was here (BR-06).
- **Not online yet:** both servers only listen on this computer. Before that changes, read "Before Sallora goes online" in `docs/stack.md`.
- **Back end:** new endpoints go under `/api/...` (Vite forwards `/api` in development). Keep `app.ts` free of server start-up so tests can call it. Settings go in `backend/.env` (see `.env.example`).
- **Box:** never commit a video or a picture with people in it: this repository is public. Anything the box saves hides everything except the tables, and must not rely on the model finding every person.
- **Done means:** `npm test`, `npm run typecheck` and `npm run lint` pass, and the box tests if you touched `box/`.

## Non-negotiable

- **Privacy rules BR-01 to BR-06:** video never leaves the venue; no faces, no identification, no audio; no recordings; no per-waiter scores. If a feature request conflicts with these, stop and ask.
- Do not build anything on the "What version one will NOT do" list in `docs/rules-and-flows.md`.
- Every user-facing string exists in **Albanian (sq), Macedonian (mk) and English (en)**. Tone: calm, direct, warm.
- The Claude API is used only for setup (proposing table zones from one snapshot), the nightly and weekly reports, and owner questions. Never on live video. Default model: `claude-opus-5-5`.
- Never commit secrets. Keys go in `.env`, which is git-ignored.
