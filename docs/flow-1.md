# Flow 1: a table waits, and a waiter answers

> The one flow without which Sallora is useless. In [`rules-and-flows.md`](rules-and-flows.md) it is **Flow 2: live service** (steps 1 to 7). Business rules are cited by their IDs (BR-xx) from that file.

**In one sentence:** when nobody has visited a table for the venue's waiting time, every board shows it as *Waiting* under *Needs you*; a waiter taps *On my way*, the table is *Seated* again with its timer at 00:00 on every board, and the database keeps the visit and the answered alert, without saying who answered.

## Who does what

| Who | In this flow |
|---|---|
| **Owner** | Sets the waiting time and the clearing time. Sees the board and taps, like everybody on the floor. |
| **Manager** | The same as the owner. |
| **Waiter** | Sees the board and taps *On my way*, *Served* and *Cleared*. Can't change the waiting time. |
| **Installer** | Sees the board only while the owner has opened a setup window (Flow 1.3). Never taps. |
| **Sallora support** | Doesn't see the board at all. |
| *Sallora Box* | Not a person. With its own key it says what the camera sees: guests sat down, somebody visited, the guests left, the table is clear (BR-01). |
| *The server's clock* | Not a person. It turns a table *Waiting* when the waiting time is over (BR-09), opens the alert and escalates it (BR-12), and marks every table *Offline* when the box goes silent (BR-23). |

## The steps

| # | What happens | Who | Screen | Endpoint | Rules |
|---|---|---|---|---|---|
| 0 | **Before service:** the waiting time is 5 minutes, and the clearing time 3. The owner or a manager can change them. | Owner, manager | `/settings` | `GET /api/settings` · `PATCH /api/settings` | BR-09, BR-10 |
| 1 | The waiter signs in with their email address or phone number and password. | Waiter | Sign-in (shown at `/board` while signed out) | `POST /api/sign-in` · `GET /api/me` | BR-25, BR-26 |
| 2 | The board shows every table with its state and timer, the same on every phone, and changes by itself. | Waiter, manager, owner | `/board` | `GET /api/board` · `GET /api/board/live` (Server-Sent Events) | BR-13, BR-23 |
| 3 | Guests sit at T04 for 60 seconds: *Seated*, the timer starts at 00:00. | Sallora Box | `/board` | `POST /api/box/events` | BR-01, BR-07 |
| 4 | Nobody visits T04 for 5 minutes: it turns *Waiting* (red) and moves up to *Needs you* (waiting guests before cups, the longest wait first). The server saves an alert. If nobody answers within 2 minutes, the alert is escalated. | The server's clock | `/board` | (inside the server, every second) | BR-09, BR-12, BR-13 |
| 5 | The waiter taps **On my way** under *Needs you* (or on the tile). T04 is *Seated* again, the timer is at 00:00, and every board shows it at once. **Saved:** a visit by tap in `table_events`, and the alert closed with "tap". Nobody's name. | Waiter (or manager, owner) | `/board` | `POST /api/tables/4/taps` `{"tap":"on_my_way"}` | BR-06, BR-08 |
| 6 | While the guests stay, **Served** also counts as a visit and restarts the timer. | Waiter | `/board`, the table's sheet | `POST /api/tables/4/taps` `{"tap":"served"}` | BR-08 |
| 7 | The guests leave and cups stay: *Needs clearing*. After 3 minutes the server saves a clearing alert. | Sallora Box, then the clock | `/board` | `POST /api/box/events` | BR-10 |
| 8 | The waiter clears the table and taps **Cleared**: *Free*. **Saved:** the new state by tap, and the clearing alert closed with "tap". | Waiter | `/board`, the table's sheet | `POST /api/tables/4/taps` `{"tap":"cleared"}` | Flow 2.7 |
| 9 | **The result:** what happened at each table, and how fast every alert was answered, for the nightly report (Flow 3). | Anybody with the database | terminal | `npm run db:history` | BR-06, BR-21 |

Not in this flow yet: the push alert on the waiter's phone and to the manager on duty (BR-11, BR-12, BR-14: the alert is saved and escalated, but nobody's phone buzzes yet), sections assigned per shift, service hours (BR-13: until a venue sets them, Sallora treats it as open), marking a table *Reserved* or *Closed*, and the "Free next" list (Flow 2.8).

## The front door: sign up, sign in, roles

- **Sign up:** an owner starts a free pilot on the landing page ("Start your free pilot", `/sign-up`): the café's name, city and country, their name, email address or phone number, and a password. That makes the venue, its pilot (BR-18: no card) and the owner's account, and signs them in (`POST /api/sign-up`). Their board stays empty until we connect the cameras and draw the tables with them.
- **Join a team:** managers and waiters don't sign up by themselves. The owner or a manager makes an invite link at `/team`, and whoever opens it writes their name and chooses a password (BR-24, `POST /api/invite/accept`).
- **Sign in and out:** `POST /api/sign-in` and `POST /api/sign-out`. Passwords are never stored as text, only as a scrypt hash made by Node.js' own `crypto` module, and the phone keeps only a random key in a cookie that no script can read (see [`stack.md`](stack.md)).
- **Closed by default:** every door under `/api` needs somebody signed in, except the few in `OPEN_DOORS` in [`backend/src/app.ts`](../backend/src/app.ts) where people say who they are (sign up, sign in, invite links) and where the box knocks with its own key. Each other door says which roles may use it, from the roles table in [`backend/src/people/roles.ts`](../backend/src/people/roles.ts).
- **Your own venue only:** the venue always comes from the session, never from the address or the message. Table 4 in an address is always table 4 *of your own venue*, and every query has `venue_id = your venue` in it. A team member's id from another venue is answered with 404.
- **The front end** shows *Team* and *Settings* only to the owner and managers, sends a waiter who types `/settings` back to the board, and shows the sign-in on every staff page to whoever is signed out. That is only for comfort: the back end checks every call again.

## The rules the back end enforces

| Somebody tries | The back end answers |
|---|---|
| Anything under `/api` while signed out, e.g. `GET /api/board` | **401** `signed_out` |
| A waiter changes the waiting time: `PATCH /api/settings` | **403** `not_allowed` |
| Sallora support opens the board, or an installer taps | **403** `not_allowed` |
| A waiting time of 20 minutes (BR-09 says 2 to 15) | **400** `out_of_range`, with the field, the minimum and the maximum |
| *Cleared* on a table where guests still sit, or *On my way* at a free table | **409** `not_now` |
| A tap while the box is silent (BR-23: the board shows *Offline*) | **409** `not_now` |
| A tap on a table the venue doesn't have, e.g. 99 | **404** `unknown_table` |
| A new link or removal for somebody of another venue, by changing the id | **404** `not_in_team` |
| A box that sends a picture, a name, or *Waiting* (only the clock decides that) | **400** `bad_message` (BR-01) |
| Sign up with an email address or phone number that has an account already | **409** `already_registered` |

The tests are in [`backend/test/flow-1.test.ts`](../backend/test/flow-1.test.ts). The first one checks the most important rule (BR-09: a table nobody visits turns *Waiting*, and only a visit or *On my way* ends it), and the second one that a signed-out request is refused.

## What changed in the data model

- `table_events.source` can also be `clock`: the server's clock turned the table *Waiting* (BR-09). Before, the box decided that, with a fixed 5 minutes. Now the owner's waiting time counts at once, for taps and for visits the box saw alike. Migration [`0002_clock_events.sql`](../backend/drizzle/0002_clock_events.sql).
- Nothing else is new: venues already had the two thresholds (with the BR-09 and BR-10 ranges as CHECKs), and `alerts` already had opened, escalated, resolved and how, never who (BR-06).

## Try it

After `npm install`, `npm run db:migrate` and `npm run dev`, open http://localhost:5173/board. The practice café *Kafe Demo* is open, and a pretend box plays its guests. Every test login has the password `macchiato`:

| Role | Sign in with | What they see |
|---|---|---|
| Owner | `owner@example.com` | Board, Team, Settings |
| Manager | `manager@example.com` | Board, Team (waiters only), Settings |
| Waiter | `waiter@example.com` | Board |
| Installer | `installer@example.com` | "You can't see the tables right now": no setup window is open |
| Sallora support | `support@example.com` | The same: support never sees the board |

T04 starts waiting about 25 seconds after the evening begins. Tap *On my way*, then run `npm run db:history -- 4` to see the visit and the answered alert in the database.

To register a new account, choose *Start your free pilot* on http://localhost:5173. The new café is yours alone: none of *Kafe Demo* shows there.

Screenshots of every step, and of the refusals: [`hand-in/weekend-3-flow-1.pdf`](hand-in/weekend-3-flow-1.pdf).
