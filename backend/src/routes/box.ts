import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { isSilent, readForBox } from '../board/board.js'
import { applyBoxEvents } from '../board/changes.js'
import { keepTime } from '../board/clock.js'
import type { BoxAnswer, BoxEvent, SeenState } from '../board/contract.js'
import type { Live } from '../board/live.js'
import type { Db } from '../db/client.js'
import { boxes } from '../db/schema.js'
import { isObject, readFields } from '../json.js'
import { refuse } from '../refuse.js'
import { hashToken } from '../tokens.js'

/** What a camera can see. Waiting is the server's clock (BR-09) and Offline the server noticing silence (BR-23). */
const SEEN: SeenState[] = ['free', 'seated', 'needs_clearing']

const isTime = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0
const isSeen = (value: unknown): value is SeenState => SEEN.includes(value as SeenState)

/** BR-01: an event holds these fields and no others. Whatever else a box might send, we don't take it. */
function isEvent(value: unknown): value is BoxEvent {
  if (!isObject(value)) return false
  const { kind, table, at, people, state, ...anythingElse } = value
  return (
    Object.keys(anythingElse).length === 0 &&
    isCount(table) &&
    isTime(at) &&
    (people === undefined || isCount(people)) &&
    ((kind === 'state' && isSeen(state)) || (kind === 'visit' && state === undefined))
  )
}

/** The door for the Sallora Box in the venue. It is open to the box only: it opens with the box's own key. */
export function boxRoutes({ db, live }: { db: Db; live: Live }) {
  return new Hono().post('/api/box/events', async (c) => {
    const key = c.req.header('Authorization')?.match(/^Bearer (\S+)$/)?.[1]
    const box = key ? db.select().from(boxes).where(eq(boxes.tokenHash, hashToken(key))).get() : undefined
    if (!box) return refuse(c, { error: 'unknown_box' })
    if (box.venueId === null) return refuse(c, { error: 'box_has_no_venue' })

    const message = await readFields(c)
    if (!isTime(message.sentAt) || !Array.isArray(message.events) || !message.events.every(isEvent)) {
      return refuse(c, { error: 'bad_message' })
    }

    // The clock of a small computer can be wrong. We only trust how long ago something was, never what time it says.
    const now = Date.now()
    const clockError = now - Date.parse(message.sentAt)
    const events = message.events.map((event: BoxEvent) => ({
      event,
      at: new Date(Math.min(Date.parse(event.at) + clockError, now)),
    }))

    const wasSilent = isSilent(db, box.venueId, new Date(now)) // then every board shows Offline, until now
    db.update(boxes).set({ lastSeenAt: new Date(now) }).where(eq(boxes.id, box.id)).run()
    const unknownTables = applyBoxEvents(db, box.venueId, events)
    const clockChanged = keepTime(db, new Date(now), box.venueId).length > 0 // after the news: a late visit counts first
    if (wasSilent || events.length > 0 || clockChanged) live.changed(box.venueId)

    const answer: BoxAnswer = { tables: readForBox(db, box.venueId), unknownTables }
    return c.json(answer)
  })
}
