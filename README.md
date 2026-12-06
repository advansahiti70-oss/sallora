<img src="docs/brand/sallora-logo-on-crema.svg" alt="Sallora" width="320">

**Every table, on time.** · *Çdo tavolinë, në kohë.* · *Секоја маса, навреме.*

Sallora turns the security cameras a café or restaurant already has into a live table board. It tells waiters which table has waited too long or needs clearing, and every night it sends the owner a short report. Built for Kosovo and North Macedonia.

## Start the project in three commands

You need [Node.js](https://nodejs.org) 22.12 or newer (24 LTS recommended) and git.

```bash
git clone https://github.com/advansahiti70-oss/sallora.git
cd sallora
```

Then:

```bash
npm install          # 1. installs the front end and the back end
npm run db:migrate   # 2. creates backend/data/sallora.db with its 24 tables, and adds a practice café with a test login per role
npm run dev          # 3. starts the front end, the back end, and a pretend Sallora Box for the practice café
```

| Open | You should see |
|---|---|
| http://localhost:5173 | The landing page (switch SQ · MK · EN at the top right) |
| http://localhost:5173/board | The sign-in. The test logins are [below](#test-logins), all with the password `macchiato` |
| http://localhost:3000/health | `{"status":"ok", … "database":{"status":"ok","migrations":3,"tables":[…24 names]}}` |

The tables are also printed by step 2. To browse them, run `npm run db:studio` or open `backend/data/sallora.db` in any SQLite viewer. Stop the servers with Ctrl+C.

## Hand-in: Weekend 3 (sign-in, roles and the most important flow)

**The flow in one sentence:** when nobody has visited a table for the venue's waiting time, every board shows it as *Waiting*; a waiter taps *On my way*, the table is *Seated* again on every board, and the database keeps the answered alert, never who answered.

**How to try it**, after the three commands above:

1. Open http://localhost:5173/board and sign in as the waiter (`waiter@example.com`, password `macchiato`). The practice café *Kafe Demo* is open, and its pretend box plays guests who don't exist.
2. Tables turn red and move up to *Needs you* when nobody has visited them for 5 minutes (T04 does so about 25 seconds after the start). Tap **On my way**: the table is *Seated* again at 00:00, on every open board.
3. Run `npm run db:history -- 4` to see what the database kept for table 4: the clock's *waiting*, the tap's visit, and how fast the alert was answered.
4. Sign in as the owner: *Settings* changes the waiting time (2 to 15 minutes), and the board follows at once.
5. Register a new account: on http://localhost:5173 choose **Start your free pilot**. You are the owner of a new café, which sees none of *Kafe Demo*.
6. Try to break it: sign in as the waiter and open http://localhost:5173/api/settings (403), sign out and open http://localhost:5173/api/board (401), or set a waiting time of 20 (refused). The full list is in [`docs/flow-1.md`](docs/flow-1.md#the-rules-the-back-end-enforces).

<a id="test-logins"></a>**Test logins**, all with the password `macchiato` (only on your own computer: `npm run db:migrate` adds them only while Sallora is not online):

| Role | Sign in with | Sees |
|---|---|---|
| Owner | `owner@example.com` | Board, Team, Settings |
| Manager | `manager@example.com` | Board, Team (waiters only), Settings |
| Waiter | `waiter@example.com` | Board |
| Installer | `installer@example.com` | No tables until the owner opens a setup window |
| Sallora support | `support@example.com` | Never the board |

- **The flow, step by step:** [`docs/flow-1.md`](docs/flow-1.md): every step with its screen, endpoint, business rules and role, the refusals, and what changed in the data model.
- **Screenshots:** [`docs/hand-in/weekend-3-flow-1.pdf`](docs/hand-in/weekend-3-flow-1.pdf): every step, a refused signed-out request, a wrong role, and a broken rule.
- **Tests:** `npm test`. The first two in [`backend/test/flow-1.test.ts`](backend/test/flow-1.test.ts) check the most important rule (BR-09) and that a signed-out request is refused.

<img src="docs/hand-in/weekend-3-board.png" alt="The table board of the practice café: T12, T03 and T04 are Waiting under Needs you, each with an On my way button; T06 and T14 need clearing; all 16 tables are shown with their state and timer." width="640">

*Step 4 of the flow: nobody has visited T04 for 5 minutes, so it is* Waiting *under* Needs you. *[Every step, and the refusals](docs/hand-in/weekend-3-flow-1.pdf).*

## See the live table board

`npm run dev` plays the practice café in `sallora.db`, and every start begins a new evening there. `npm run demo` shows the same café in a database of its own (`backend/data/demo.db`), which starts empty every time, so nothing you try there stays. Stop `npm run dev` first: both use the same ports.

Open http://localhost:5173/board on a second screen too: *On my way*, *Served* and *Cleared* count on every open board at once. The owner and the manager also have a **Team** page. Invite somebody there and open the link in a private window: you choose a password and see the same tables.

## Open a real venue

A café owner starts a free pilot at http://localhost:5173/sign-up: the café's name, city and country, their own name, email address or phone number, and a password. That makes the venue and the owner's account. The owner then invites the managers and waiters from the **Team** page: Sallora doesn't send messages itself yet, so whoever invites somebody sends them the link.

For an owner we meet in person, Sallora opens the venue and sends the owner a link instead:

```bash
npm run invite:owner "Kafe Rrapi" Prishtina XK 044123456
```

This adds the venue to `sallora.db` and prints a link that works once, within 7 days. The board of a new venue stays empty until we can draw its tables.

Both servers only listen on your own computer. [What has to happen before Sallora goes online](docs/stack.md#before-sallora-goes-online)

## Hand-in: Weekend 2

- **Front end:** [`frontend/`](frontend/): React + Vite, one landing page in the brand colours and fonts, in Albanian, Macedonian and English.
- **Back end:** [`backend/`](backend/): Hono on Node.js, `GET /health`, SQLite through Drizzle. The models are in [`schema.ts`](backend/src/db/schema.ts) and the first migration is [`0000_initial.sql`](backend/drizzle/0000_initial.sql).
- **Docs:** [`docs/stack.md`](docs/stack.md) (the stack and why) and [`docs/data-model.md`](docs/data-model.md) (the diagram and every table).
- **Rules for Claude:** [`CLAUDE.md`](CLAUDE.md).

<img src="docs/hand-in/weekend-2-landing-page.png" alt="The Sallora landing page: the logo, 'Every table, on time.', the pitch, the pilot offer and 'It watches tables, not people.'" width="640">

*The landing page. [PDF in English, Albanian and Macedonian](docs/hand-in/weekend-2-landing-page.pdf).*

## Hand-in: Weekend 1

- **Product name:** Sallora
- **One-sentence pitch:** Sallora connects to the cameras a café or restaurant already has and tells the waiters, live, which table needs them, with no new cameras and no video ever leaving the venue.

## Docs

| File | What's inside |
|---|---|
| [`docs/business.md`](docs/business.md) | The problem, the big picture, the market (competitors, customer count for Kosovo and North Macedonia), Lean Canvas, price, monthly costs, the first 10 customers |
| [`docs/brand-book.md`](docs/brand-book.md) | Name and availability, tagline, logo, colours, fonts, tone of voice. Logo files are in [`docs/brand/`](docs/brand/). |
| [`docs/rules-and-flows.md`](docs/rules-and-flows.md) | Roles and permissions, 4 flows, 27 business rules, what v1 will NOT do |
| [`docs/flow-1.md`](docs/flow-1.md) | The most important flow as built: a table waits, and a waiter answers. Steps, screens, endpoints, rules, roles and refusals |
| [`docs/stack.md`](docs/stack.md) | The technologies, one sentence on why for each, and how the parts fit |
| [`docs/data-model.md`](docs/data-model.md) | The data model: diagram, 24 tables in 5 groups, how they link, what we never store |
| [`docs/research/`](docs/research/) | A summary of the reel that inspired the idea, and the interview guide (SQ, MK, EN) |
| [`CLAUDE.md`](CLAUDE.md) | Instructions so that Claude Code builds from these docs |

## Status

- Weekend 1: business, brand and rules. ⚠️ Still to do: the two real interviews ([guide](docs/research/interview-guide.md)), pasted into [`docs/business.md` §1](docs/business.md#1-the-problem).
- Weekend 2: the frame (landing page, `/health`, the data model with its first migration).
- December 2026: the live table board (`npm run demo`), signing in and the team page, and the first [camera test](box/README.md).
- Weekend 3: owners sign up for a free pilot, every door of the API is closed unless it says which roles may use it, and Flow 1 works from start to end: the server decides *Waiting* with the venue's own waiting time, saves the alerts and how fast they were answered. Next: the camera test with a real video, and alerts on the waiters' phones.
