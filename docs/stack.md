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
| Signing up and in | A café owner signs up at `/sign-up`; everybody else joins with an invite link. They sign in with an email address or phone number and a password. Passwords are hashed with scrypt from Node's own `crypto` library (we never write hashing ourselves, and never store or log a password), and the cookie is set with Hono's cookie helper. The phone gets a random key in a cookie that no script can read, and the database keeps only a hash of that key. | No extra package and no outside service, so nobody else learns who works where. Deleting one row signs a phone out at once, which a token that carries its own end date (JWT) can't do. |
| Who may do what | Every door under `/api` is closed to signed-out visitors, except the ones listed in `OPEN_DOORS` (`backend/src/app.ts`). Each closed door names its line of the roles table with `onlyFor` (`backend/src/people/roles.ts`), and takes the venue from the session, never from the request. | A door added tomorrow is closed by default, and a test fails when one stands open. The front end hides the pages a role can't open, but only the back end decides. |
| Invite links | The app makes the link, and whoever invites sends it: WhatsApp, Viber, SMS or email | It costs nothing, and people open a link from somebody they know. |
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

- **Weekend 2:** the landing page, `GET /health`, and the [data model](data-model.md).
- **New (December 2026):** the live table board at `/board`. `npm run demo` shows it with a practice café, where a pretend box knocks on the same door as a real one will (`POST /api/box/events`).
- **New (December 2026):** signing in. Everybody sees only the tables of their own venue, the owner and the managers look after their team at `/team`, and `npm run invite:owner` opens a new venue.
- **New (December 2026):** [Flow 1](flow-1.md), a table waits and a waiter answers. The server's clock decides *Waiting* with the venue's own waiting time (`/settings`), and opens and escalates the alerts. Owners start a free pilot at `/sign-up`. `npm run dev` plays a practice café, so the flow can be tried right after cloning.
- **Being tested (December 2026):** the [camera test](../box/README.md) in `box/` watches a short video and says what each table did.
- **Later:** the Sallora Box reads the live camera streams on the venue's mini PC and sends only table events. The back end gets push alerts and the nightly report written by Claude (`claude-opus-5-5`).

## Ports in development

| What | Address | Change it in |
|---|---|---|
| Front end (Vite) | http://localhost:5173 | Vite picks the next free port if 5173 is taken |
| Back end (Hono) | http://localhost:3000 (`/health`) | `API_PORT` in `backend/.env` (copy `backend/.env.example`) |

In development, Vite forwards every `/api/…` call from the front end to the back end, so the screens simply call `/api/...`. It reads `API_PORT` too, so a changed port works for both.

## Before Sallora goes online

Today both servers only listen on the computer where they run. Whoever changes that also has to:

1. **Use https, and set `APP_URL`** in `backend/.env` to that address. Then the sign-in cookie never travels without encryption, and the links of `npm run invite:owner` start with it.
2. **Serve everything from one address:** `/api/…` goes to the back end, and `/board`, `/team`, `/settings`, `/sign-up` and `/invite` open `index.html`. Live updates must pass through without being held back (no buffering of `/api/board/live`).
3. **Limit how often one internet address can call `/api/sign-up`, `/api/sign-in` and `/api/invite/…`.** Checking a password takes half a second of work on purpose, and sign-up makes a venue each time. Sallora itself only counts the tries per person (BR-26), because everybody in a café shares one address.
4. **No practice café.** `npm run db:migrate` adds it, with test logins everybody knows, only while `APP_URL` is not https. Run the server with `npm start`, not `npm run dev`, which also plays a pretend box.
5. **Back up `sallora.db`.**
