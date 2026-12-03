# Sallora: the stack

| Part | Technology | Why |
|---|---|---|
| **Front end** | **React 19 + Vite 8 + TypeScript**, in `frontend/` (official `create-vite` `react-ts` template) | The live table board, the zone editor and the reports are interactive screens that will become an installable web app (PWA) on staff phones, and React with Vite is the most widely documented way to build them. |
| **Back end** | **Hono 4 on Node.js 24 + TypeScript**, in `backend/` (official `create-hono` `nodejs` template) | It uses the same language as the front end, so table states, API types and the SQ/MK/EN strings can be shared, and one `npm install` sets up the whole repository. |
| **Database** | **SQLite**, one file at `backend/data/sallora.db` (never committed), through **Drizzle ORM + better-sqlite3** | The models are plain TypeScript, Drizzle writes every migration as a readable SQL file, and better-sqlite3 ships ready-made binaries, so nothing has to compile on a classmate's laptop. |
| **Sallora Box** (being tested) | **Python + RF-DETR Nano** through ONNX Runtime, in `box/` | It finds people and cups well in our first test, runs inside the venue, and its Apache 2.0 licence allows a closed, paid product, while the usual choice (Ultralytics YOLO) needs a paid licence for that. |

## Smaller choices

| | Choice | Why |
|---|---|---|
| One repository | npm workspaces (`frontend`, `backend`) | One `npm install` and one `npm run dev` start both projects. |
| Node.js | 24 LTS (`.nvmrc`); 22.12 or newer works | The version Vite 8 and better-sqlite3 13 need. |
| Fonts | Manrope and JetBrains Mono, bundled with `@fontsource` | The brand-book fonts, served with the app, so visitors' browsers never call Google. That fits the privacy promise. |
| Live updates | Server-Sent Events: the server sends the whole board again at every change | The board only has to listen, so this is enough. It is plain HTTP, it reconnects by itself, and a phone that was asleep is right again with the first message. |
| Tests | Node's built-in test runner (through `tsx`) | No extra test framework. Business rules get tests named after them (BR-09, BR-06…). |
| Lint | Oxlint (the Vite template's default) | Fast, and nothing to configure. |
| No install scripts | `.npmrc` sets `ignore-scripts=true` | Every dependency ships ready-made binaries. Without this, npm tries to compile better-sqlite3 with C++ build tools when it installs from `package-lock.json`, and fails on most laptops. It is also safer, because install scripts are a common way for a compromised package to run code. **Only add packages that work without an install script.** |
| Security | An npm `overrides` entry in `package.json` gives drizzle-kit's old config loader esbuild 0.25 instead of 0.18 | Keeps `npm audit` at 0 issues. (The old esbuild only had a problem in its own dev server, which we never run.) |

## How the parts fit

```mermaid
flowchart LR
  subgraph venue["In the venue: video never leaves (BR-01)"]
    cams["CCTV cameras"] --> box["Sallora Box<br/>Python, being tested"]
  end
  subgraph cloud["Sallora cloud"]
    api["Back end<br/>Hono on Node.js"] --- db[("SQLite<br/>sallora.db")]
  end
  box -- "table events only" --> api
  api <--> web["Front end<br/>React + Vite (PWA)"]
  api -. "setup, reports and questions only (BR-16)" .-> claude["Claude API"]
```

- **Now (Weekend 2):** the front end is the landing page, the back end answers `GET /health`, and the database has the 23 tables of the [data model](data-model.md).
- **New (December 2026):** the live table board at `/board`. `npm run demo` shows it with a practice café, where a pretend box knocks on the same door as a real one will (`POST /api/box/events`).
- **Being tested (December 2026):** the [camera test](../box/README.md) in `box/` watches a short video and says what each table did.
- **Later:** the Sallora Box reads the live camera streams on the venue's mini PC and sends only table events. The back end gets sign-in, push alerts and the nightly report written by Claude (`claude-opus-5-5`).

## Ports in development

| What | Address | Change it in |
|---|---|---|
| Front end (Vite) | http://localhost:5173 | Vite picks the next free port if 5173 is taken |
| Back end (Hono) | http://localhost:3000 (`/health`) | `API_PORT` in `backend/.env` (copy `backend/.env.example`) |

In development, Vite forwards every `/api/…` call from the front end to the back end, so later screens can simply call `/api/...`.
