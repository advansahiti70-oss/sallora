import { asc, eq } from 'drizzle-orm'
import type { Db, Queries } from '../db/client.js'
import { boxes, diningTables, sections } from '../db/schema.js'
import type { Board, BoxAnswer } from './contract.js'

/** BR-23: when the box says nothing for more than 2 minutes, we no longer know what the tables are doing. */
const OFFLINE_AFTER_MS = 2 * 60_000

/** When a box of this venue last said something. A venue normally has one box; with several, the one we heard last. */
export function lastHeard(db: Queries, venueId: number): Date | null {
  const heardFrom = db.select({ at: boxes.lastSeenAt }).from(boxes).where(eq(boxes.venueId, venueId)).all()
  return heardFrom.reduce<Date | null>((last, { at }) => (at && (!last || at > last) ? at : last), null)
}

/** BR-23: no box has spoken for more than 2 minutes, or the venue has none yet. */
export function isSilent(db: Queries, venueId: number, now: Date): boolean {
  const last = lastHeard(db, venueId)
  return !last || now.getTime() - last.getTime() > OFFLINE_AFTER_MS
}

/** The whole live board of a venue at this moment. */
export function readBoard(db: Db, venue: { id: number; name: string }, now: Date): Board {
  const heard = lastHeard(db, venue.id)
  const offline = isSilent(db, venue.id, now)

  const rows = db
    .select({ table: diningTables, section: sections.name })
    .from(diningTables)
    .leftJoin(sections, eq(sections.id, diningTables.sectionId))
    .where(eq(diningTables.venueId, venue.id))
    .orderBy(asc(diningTables.number))
    .all()

  return {
    venue: venue.name,
    now: now.toISOString(),
    tables: rows.map(({ table, section }) => {
      const stateSince = table.stateSince ?? table.createdAt
      const withGuests = table.state === 'seated' || table.state === 'waiting'
      // BR-09: a waiting table keeps counting from the last visit.
      const since = offline ? (heard ?? table.createdAt) : withGuests ? (table.lastVisitAt ?? stateSince) : stateSince
      return {
        number: table.number,
        section,
        state: offline ? 'offline' : table.state,
        since: since.toISOString(),
        markedAs: table.markedAs,
      }
    }),
  }
}

/** What the box needs to know: how each table stands, and when it was last visited. */
export function readForBox(db: Db, venueId: number): BoxAnswer['tables'] {
  return db
    .select()
    .from(diningTables)
    .where(eq(diningTables.venueId, venueId))
    .orderBy(asc(diningTables.number))
    .all()
    .map((table) => ({
      number: table.number,
      state: table.state,
      lastVisitAt: table.lastVisitAt?.toISOString() ?? null,
    }))
}
