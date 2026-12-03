import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { readForBox } from '../board/board.js'
import { applyBoxEvents } from '../board/changes.js'
import type { BoxAnswer, BoxEvent, TableState } from '../board/contract.js'
import type { Live } from '../board/live.js'
import type { Db } from '../db/client.js'
import { boxes, TABLE_STATES } from '../db/schema.js'
import { hashToken } from '../tokens.js'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isTime = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0
const isState = (value: unknown): value is TableState => TABLE_STATES.includes(value as TableState)

/** BR-01: an event holds these fields and no others. Whatever else a box might send, we don't take it. */
function isEvent(value: unknown): value is BoxEvent {
  if (!isObject(value)) return false
  const { kind, table, at, people, state, ...anythingElse } = value
  return (
    Object.keys(anythingElse).length === 0 &&
    isCount(table) &&
    isTime(at) &&
    (people === undefined || isCount(people)) &&
    ((kind === 'state' && isState(state)) || (kind === 'visit' && state === undefined))
  )
}

/** The door for the Sallora Box in the venue. It opens with the box's own key. */
export function boxRoutes({ db, live }: { db: Db; live: Live }) {
  // 64 KB is enough for hours of table events, and too small for a picture (BR-01).
  return new Hono().post('/api/box/events', bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const key = c.req.header('Authorization')?.match(/^Bearer (\S+)$/)?.[1]
    const box = key ? db.select().from(boxes).where(eq(boxes.tokenHash, hashToken(key))).get() : undefined
    if (!box) return c.json({ error: 'unknown_box' }, 401)
    if (box.venueId === null) return c.json({ error: 'box_has_no_venue' }, 403)

    const message: unknown = await c.req.json().catch(() => null)
    if (!isObject(message) || !isTime(message.sentAt) || !Array.isArray(message.events) || !message.events.every(isEvent)) {
      return c.json({ error: 'bad_message', expected: 'sentAt, and events with only: kind, table, at, state, people' }, 400)
    }

    // The clock of a small computer can be wrong. We only trust how long ago something was, never what time it says.
    const now = Date.now()
    const clockError = now - Date.parse(message.sentAt)
    const events = message.events.map((event: BoxEvent) => ({
      event,
      at: new Date(Math.min(Date.parse(event.at) + clockError, now)),
    }))

    db.update(boxes).set({ lastSeenAt: new Date(now) }).where(eq(boxes.id, box.id)).run()
    const unknownTables = applyBoxEvents(db, box.venueId, events)
    if (events.length > 0) live.changed(box.venueId)

    const answer: BoxAnswer = { tables: readForBox(db, box.venueId), unknownTables }
    return c.json(answer)
  })
}
