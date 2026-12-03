# Sallora: instructions for Claude Code

Sallora turns a café or restaurant's existing CCTV cameras into a live table board for waiters and a nightly report for the owner. Market: Kosovo and North Macedonia.

## Rule zero: read `docs/` before you change anything

1. `docs/rules-and-flows.md`: roles, flows and business rules (BR-01…BR-23). **This is the source of truth for product logic.** Cite rule IDs in code comments and tests (e.g. `// BR-07: seated after 60 s in zone`).
2. `docs/brand-book.md`: colours, fonts, tone of voice. Use its CSS tokens (`frontend/src/styles/tokens.css`); never hard-code other colours.
3. `docs/business.md`: who the customer is, pricing (€39 per venue per month), costs.
4. `docs/stack.md`: the stack and why. `docs/data-model.md`: the 23 tables and how they link.

## Stack

- **Front end:** React 19 + Vite 8 + TypeScript in `frontend/`. Two pages so far: the landing page (`/`) and the staff's live table board (`/board`).
- **Back end:** Hono 4 on Node.js 24 + TypeScript in `backend/`. It answers `GET /health`, keeps every open board up to date with Server-Sent Events, takes the staff's taps, and has a door for the Sallora Box. What they say to each other is in `backend/src/board/contract.ts`, and the front end imports those types as `@sallora/backend/contract`.
- **Database:** SQLite, one file at `backend/data/sallora.db` (git-ignored), through Drizzle ORM + better-sqlite3. Models in `backend/src/db/schema.ts`, migrations in `backend/drizzle/`.
- **Sallora Box:** Python in `box/`, so far only the camera test (read `box/README.md`). Camera model: RF-DETR Nano (Apache 2.0) through ONNX Runtime. Don't switch to Ultralytics YOLO: without a paid licence, a closed product may not use it.
- **One npm workspace:** run every command from the repository root. Node 24 (`.nvmrc`), at least 22.12.
- **No install scripts:** `.npmrc` sets `ignore-scripts=true`, so a classmate's `npm install` never compiles anything. Only add dependencies that ship prebuilt binaries (no node-gyp).

## Folder layout

```
CLAUDE.md · README.md · package.json (workspaces + scripts) · .npmrc · .nvmrc
docs/        product docs (read first), brand files, stack.md, data-model.md (+ .svg, .dbml), hand-in/
frontend/    React + Vite
  src/App.tsx                 picks the page: / or /board
  src/landing/                the landing page
  src/board/                  the live table board: Board.tsx (screen), useBoard.ts (live data), logic.ts (tested)
  src/components/             Logo, LanguageSwitcher
  src/i18n/messages.ts        every user-facing string in sq, mk, en
  src/styles/tokens.css       brand tokens (copied from the brand book)
  public/                     favicon (the Sallora mark)
backend/     Hono + Drizzle + SQLite
  src/index.ts                starts the server (API_PORT, default 3000)
  src/app.ts                  builds the app; tests call it without a server
  src/routes/health.ts        GET /health
  src/routes/board.ts         GET /api/board · GET /api/board/live · POST /api/tables/:number/taps
  src/routes/box.ts           POST /api/box/events, with the box's own key
  src/board/contract.ts       the types the board, the box and the server share
  src/board/changes.ts        everything that can change a table: news from the box, and taps
  src/db/schema.ts            THE data model
  src/db/client.ts            opens SQLite (foreign keys on, WAL)
  src/db/migrate.ts           npm run db:migrate
  src/db/diagram*.ts          npm run db:diagram (docs/data-model.svg + .dbml)
  demo/                       npm run demo: a practice café and a pretend box, with their own database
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
| `npm run db:migrate` | Creates or updates `backend/data/sallora.db` and lists its tables |
| `npm run dev` | Front end on http://localhost:5173, back end on http://localhost:3000/health |
| `npm run demo` | The same, with a practice café: open http://localhost:5173/board |
| `npm test` | Back-end and front-end tests |
| `npm run typecheck` · `npm run lint` · `npm run build` | Run before saying a change is done |
| `npm run db:generate -- --name what-changed` | After editing `schema.ts`: writes the next migration |
| `npm run db:diagram` | Redraws `docs/data-model.svg` and `docs/data-model.dbml` |
| `npm run db:studio` | Browse the database in Drizzle Studio |
| `box/.venv/Scripts/python -m unittest discover -s box/tests -t box` | Box tests (set up the box first: `box/README.md`) |
| `box/.venv/Scripts/python box/camera_test.py VIDEO` | The camera test |

## Working rules

- **Data model:** change it only in `backend/src/db/schema.ts`, then `db:generate`, `db:migrate` and `db:diagram`, and update `docs/data-model.md`. Never edit an applied migration.
- **Front end:** brand tokens only; the Saffron arc is the only animation; every string goes in `src/i18n/messages.ts` in all three languages.
- **Board:** status colours only there, on Ink, always with a word and a timer. A button that acts at once must not move under a finger (`useHoldsStill`). When the data may be old, say so and switch the buttons off.
- **No sign-in yet:** anyone who can reach the server can see the board and tap on it. It only listens on this computer. Don't put it online before sign-in exists.
- **Back end:** new endpoints go under `/api/...` (Vite forwards `/api` in development). Keep `app.ts` free of server start-up so tests can call it. Settings go in `backend/.env` (see `.env.example`).
- **Box:** never commit a video or a picture with people in it: this repository is public. Anything the box saves hides everything except the tables, and must not rely on the model finding every person.
- **Done means:** `npm test`, `npm run typecheck` and `npm run lint` pass, and the box tests if you touched `box/`.

## Non-negotiable

- **Privacy rules BR-01 to BR-06:** video never leaves the venue; no faces, no identification, no audio; no recordings; no per-waiter scores. If a feature request conflicts with these, stop and ask.
- Do not build anything on the "What version one will NOT do" list in `docs/rules-and-flows.md`.
- Every user-facing string exists in **Albanian (sq), Macedonian (mk) and English (en)**. Tone: calm, direct, warm.
- The Claude API is used only for setup (proposing table zones from one snapshot), the nightly and weekly reports, and owner questions. Never on live video. Default model: `claude-opus-5-5`.
- Never commit secrets. Keys go in `.env`, which is git-ignored.
