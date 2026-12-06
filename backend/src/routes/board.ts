import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { isSilent, readBoard } from '../board/board.js'
import { applyTap, findTable } from '../board/changes.js'
import { keepTime } from '../board/clock.js'
import type { Tap } from '../board/contract.js'
import type { Live } from '../board/live.js'
import type { Db } from '../db/client.js'
import { readFields } from '../json.js'
import { canSeeBoard, onlyFor } from '../people/roles.js'
import { findSession } from '../people/sessions.js'
import type { SessionCookie, SignedInEnv } from '../people/signed-in.js'
import { refuse } from '../refuse.js'

/** Also when nothing happens, every board hears from us this often. That is how it knows that the connection works. */
const REPEAT_MS = 15_000

const TAPS: Tap[] = ['on_my_way', 'served', 'cleared']
const isTap = (value: unknown): value is Tap => TAPS.includes(value as Tap)

/**
 * The live board of the venue where somebody is signed in (Flow 1 in docs/flow-1.md). The lock in app.ts lets only
 * signed-in people in; `onlyFor` says which roles. The venue always comes from the session, never from the request.
 */
export function boardRoutes({ db, live, cookie }: { db: Db; live: Live; cookie: SessionCookie }) {
  const maySee = onlyFor(db, 'seeBoard') // owner, manager, waiter; the installer during a setup window
  const mayTap = onlyFor(db, 'tap') // owner, manager, waiter

  return (
    new Hono<SignedInEnv>()
      .get('/api/board', maySee, (c) => c.json(readBoard(db, c.get('me').venue, new Date())))

      // The whole board, again at every change. A board is small (40 tables are about 5 KB), and this way a phone that
      // was asleep is right again with the first message.
      .get('/api/board/live', maySee, (c) => {
        const { venue } = c.get('me')
        const token = cookie.read(c)

        return streamSSE(c, async (stream) => {
          let hangUp = () => {}
          const over = new Promise<void>((resolve) => {
            hangUp = resolve
            stream.onAbort(resolve)
          })
          const send = async () => {
            try {
              // A board stays open for hours. Whoever signed out or was removed in the meantime sees nothing more (BR-27).
              const now = new Date()
              const me = findSession(db, token, now)
              if (!me || !canSeeBoard(db, me, now)) return hangUp()
              await stream.writeSSE({ event: 'board', data: JSON.stringify(readBoard(db, me.venue, now)) })
            } catch (error) {
              console.error('A board could not be sent', error) // the next one may work, and the server must go on
            }
          }
          const stopListening = live.listen(venue.id, () => void send())
          const repeat = setInterval(() => void send(), REPEAT_MS)
          try {
            await send()
            await over
          } finally {
            clearInterval(repeat)
            stopListening()
          }
        })
      })

      // BR-08, BR-10: On my way, Served, Cleared. The new board comes back at once, and goes to everyone else too.
      .post('/api/tables/:number{[0-9]+}/taps', mayTap, async (c) => {
        const { venue } = c.get('me')
        const { tap } = await readFields(c)
        if (!isTap(tap)) return refuse(c, { error: 'unknown_tap', taps: TAPS })

        const number = Number(c.req.param('number'))
        // Always a table of the venue where this person is signed in: one of another venue is not found.
        if (!findTable(db, venue.id, number)) return refuse(c, { error: 'unknown_table' })
        const now = new Date()
        // BR-23: while the box is silent we don't know what the table is doing, so there is nothing to answer.
        if (isSilent(db, venue.id, now)) return refuse(c, { error: 'not_now' })
        keepTime(db, now, venue.id) // first the clock, so that the tap answers what the board shows at this second

        // BR-06: here we know who taps, and this is as far as it goes. The tap is stored without a name.
        const result = applyTap(db, venue.id, number, tap, now)
        if (result !== 'ok') return refuse(c, { error: result })
        live.changed(venue.id)
        return c.json(readBoard(db, venue, new Date()))
      })
  )
}
