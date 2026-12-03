import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { readBoard, theVenueId } from '../board/board.js'
import { applyTap } from '../board/changes.js'
import type { Tap } from '../board/contract.js'
import type { Live } from '../board/live.js'
import type { Db } from '../db/client.js'

/** Also when nothing happens, every board hears from us this often. That is how it knows that the connection works. */
const REPEAT_MS = 15_000

const TAPS: readonly Tap[] = ['on_my_way', 'served', 'cleared']
const isTap = (value: unknown): value is Tap => TAPS.includes(value as Tap)

/**
 * The live board. There is no sign-in yet, so anyone who can reach the server can see the board and tap on it.
 * That is why the server only listens on this computer (API_HOST). Don't put it online before sign-in exists.
 */
export function boardRoutes({ db, live }: { db: Db; live: Live }) {
  return (
    new Hono()
      .get('/api/board', (c) => {
        const venueId = theVenueId(db)
        const board = venueId === undefined ? null : readBoard(db, venueId, new Date())
        c.header('Cache-Control', 'no-store')
        return board ? c.json(board) : c.json({ error: 'no_venue' }, 404)
      })

      // The whole board, again at every change. A board is small (40 tables are about 5 KB), and this way a phone that
      // was asleep is right again with the first message.
      .get('/api/board/live', (c) => {
        const venueId = theVenueId(db)
        if (venueId === undefined) return c.json({ error: 'no_venue' }, 404)

        return streamSSE(c, async (stream) => {
          const send = async () => {
            try {
              const board = readBoard(db, venueId, new Date())
              if (board) await stream.writeSSE({ event: 'board', data: JSON.stringify(board) })
            } catch (error) {
              console.error('A board could not be sent', error) // the next one may work, and the server must go on
            }
          }
          const closed = new Promise<void>((resolve) => stream.onAbort(resolve))
          const stopListening = live.listen(venueId, () => void send())
          const repeat = setInterval(() => void send(), REPEAT_MS)
          try {
            await send()
            await closed
          } finally {
            clearInterval(repeat)
            stopListening()
          }
        })
      })

      // BR-08, BR-10: On my way, Served, Cleared. The new board comes back at once, and goes to everyone else too.
      .post('/api/tables/:number{[0-9]+}/taps', async (c) => {
        // Only JSON: a form on a strange website can't send that, so it can't tap here.
        if (!c.req.header('Content-Type')?.startsWith('application/json')) return c.json({ error: 'send_json' }, 415)
        const body: unknown = await c.req.json().catch(() => null)
        const tap = (body as { tap?: unknown } | null)?.tap
        if (!isTap(tap)) return c.json({ error: 'unknown_tap', taps: TAPS }, 400)

        const venueId = theVenueId(db)
        if (venueId === undefined) return c.json({ error: 'no_venue' }, 404)

        const now = new Date()
        // BR-23: while the box is silent we don't know what the table is doing, so there is nothing to answer.
        const shown = readBoard(db, venueId, now)?.tables.find((table) => table.number === Number(c.req.param('number')))
        if (shown?.state === 'offline') return c.json({ error: 'not_now' }, 409)

        const result = applyTap(db, venueId, Number(c.req.param('number')), tap, now)
        if (result === 'unknown_table') return c.json({ error: result }, 404)
        if (result === 'not_now') return c.json({ error: result }, 409)
        live.changed(venueId)
        return c.json(readBoard(db, venueId, new Date()))
      })
  )
}
