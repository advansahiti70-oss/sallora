import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { streamSSE } from 'hono/streaming'
import { readBoard } from '../board/board.js'
import { applyTap } from '../board/changes.js'
import type { Tap } from '../board/contract.js'
import type { Live } from '../board/live.js'
import type { Db } from '../db/client.js'
import { readFields } from '../json.js'
import { refuse } from '../people/refuse.js'
import { canSeeBoard, canTap } from '../people/roles.js'
import { findSession, type SignedIn } from '../people/sessions.js'
import { onlySignedIn, type SessionCookie } from '../people/signed-in.js'

/** Also when nothing happens, every board hears from us this often. That is how it knows that the connection works. */
const REPEAT_MS = 15_000

const TAPS: readonly Tap[] = ['on_my_way', 'served', 'cleared']
const isTap = (value: unknown): value is Tap => TAPS.includes(value as Tap)

/** The live board of the venue where somebody is signed in. The roles table says who sees it and who taps. */
export function boardRoutes({ db, live, cookie }: { db: Db; live: Live; cookie: SessionCookie }) {
  const signedIn = onlySignedIn(db, cookie)
  const maySee = createMiddleware<{ Variables: { me: SignedIn } }>(async (c, next) => {
    if (!canSeeBoard(db, c.get('me'), new Date())) return refuse(c, { error: 'not_allowed' })
    await next()
  })

  return (
    new Hono()
      .get('/api/board', signedIn, maySee, (c) => c.json(readBoard(db, c.get('me').venue, new Date())))

      // The whole board, again at every change. A board is small (40 tables are about 5 KB), and this way a phone that
      // was asleep is right again with the first message.
      .get('/api/board/live', signedIn, maySee, (c) => {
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
      .post('/api/tables/:number{[0-9]+}/taps', signedIn, maySee, async (c) => {
        const { role, venue } = c.get('me')
        if (!canTap(role)) return refuse(c, { error: 'not_allowed' })
        const { tap } = await readFields(c)
        if (!isTap(tap)) return c.json({ error: 'unknown_tap', taps: TAPS }, 400)

        const now = new Date()
        // BR-23: while the box is silent we don't know what the table is doing, so there is nothing to answer.
        const shown = readBoard(db, venue, now).tables.find((table) => table.number === Number(c.req.param('number')))
        if (shown?.state === 'offline') return c.json({ error: 'not_now' }, 409)

        // BR-06: here we know who taps, and this is as far as it goes. The tap is stored without a name.
        const result = applyTap(db, venue.id, Number(c.req.param('number')), tap, now)
        if (result === 'unknown_table') return c.json({ error: result }, 404)
        if (result === 'not_now') return c.json({ error: result }, 409)
        live.changed(venue.id)
        return c.json(readBoard(db, venue, new Date()))
      })
  )
}
