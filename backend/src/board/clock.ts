/**
 * The server's clock: what happens at the tables while nothing happens (Flow 2, steps 3 to 6).
 *
 * The box says what the camera sees, and taps say what the staff did (changes.ts). Whether a table is *waiting* is only
 * a matter of time, so the server decides it, with the venue's own waiting time (BR-09). It also opens the alerts, and
 * escalates the ones nobody answers (BR-12). index.ts runs it every second for every venue; a tap and a message from the
 * box run it for their venue first, so it is never late.
 *
 * Not yet: the push to the waiter's phone (BR-11, BR-14). The alerts are saved, for the push and for the nightly report.
 */
import { and, desc, eq, inArray, isNull, lte } from 'drizzle-orm'
import type { Db, Transaction } from '../db/client.js'
import { alerts, diningTables, tableEvents, venues } from '../db/schema.js'
import { isSilent } from './board.js'

const MINUTE = 60_000
/** BR-12: an alert nobody answers goes to the manager on duty after 2 minutes. */
export const ESCALATE_AFTER_MS = 2 * MINUTE
/** BR-12: a table never sends more than one alert every 5 minutes. */
export const ONE_ALERT_PER_MS = 5 * MINUTE

type Venue = { id: number; waitingMin: number; clearingMin: number }

/** BR-09: seated tables that nobody has visited for the waiting time. True when the board changed. */
function startWaiting(tx: Transaction, venue: Venue, now: Date): boolean {
  const seated = tx
    .select()
    .from(diningTables)
    .where(and(eq(diningTables.venueId, venue.id), eq(diningTables.state, 'seated')))
    .all()
  let changed = false
  for (const table of seated) {
    const lastVisit = table.lastVisitAt ?? table.stateSince ?? table.createdAt
    if (now.getTime() - lastVisit.getTime() < venue.waitingMin * MINUTE) continue
    tx.update(diningTables).set({ state: 'waiting', stateSince: now }).where(eq(diningTables.id, table.id)).run()
    tx.insert(tableEvents)
      .values({ venueId: venue.id, tableId: table.id, kind: 'state', state: 'waiting', source: 'clock', occurredAt: now })
      .run()
    changed = true
  }
  return changed
}

/** An alert for every table that calls for somebody: it waits (BR-09), or its cups have stood for the clearing time (BR-10). */
function openAlerts(tx: Transaction, venue: Venue, now: Date): void {
  const calling = tx
    .select()
    .from(diningTables)
    .where(
      and(
        eq(diningTables.venueId, venue.id),
        inArray(diningTables.state, ['waiting', 'needs_clearing']),
        isNull(diningTables.markedAs), // BR-13: Reserved and Closed tables call nobody
      ),
    )
    .all()

  for (const table of calling) {
    const kind = table.state === 'waiting' ? 'waiting' : 'needs_clearing'
    const since = table.stateSince ?? table.createdAt
    if (kind === 'needs_clearing' && now.getTime() - since.getTime() < venue.clearingMin * MINUTE) continue

    const last = tx.select().from(alerts).where(eq(alerts.tableId, table.id)).orderBy(desc(alerts.openedAt), desc(alerts.id)).get()
    if (last && last.resolvedAt === null) {
      if (last.kind === kind) continue // it is open already
      tx.update(alerts).set({ resolvedAt: now, resolution: 'expired' }).where(eq(alerts.id, last.id)).run()
    }
    if (last && now.getTime() - last.openedAt.getTime() < ONE_ALERT_PER_MS) continue // BR-12: the next one comes later
    tx.insert(alerts).values({ venueId: venue.id, tableId: table.id, kind, openedAt: now }).run()
  }
}

/**
 * Runs the clock up to `now`, for one venue or for all. Returns the venues whose board changed, so that every open board
 * of theirs can be told.
 */
export function keepTime(db: Db, now: Date, venueId?: number): number[] {
  const changed: number[] = []
  db.transaction((tx) => {
    const all = tx
      .select({ id: venues.id, waitingMin: venues.waitingThresholdMin, clearingMin: venues.clearingThresholdMin })
      .from(venues)
      .where(venueId === undefined ? undefined : eq(venues.id, venueId))
      .all()

    for (const venue of all) {
      const open = and(eq(alerts.venueId, venue.id), isNull(alerts.resolvedAt))
      if (isSilent(tx, venue.id, now)) {
        // BR-13, BR-23: while the box is silent nobody knows what the tables are doing, so nothing calls for anybody.
        tx.update(alerts).set({ resolvedAt: now, resolution: 'expired' }).where(open).run()
        continue
      }
      if (startWaiting(tx, venue, now)) changed.push(venue.id)
      openAlerts(tx, venue, now)
      // BR-12: unanswered for 2 minutes, the alert goes to the manager on duty too.
      tx.update(alerts)
        .set({ escalatedAt: now })
        .where(and(open, isNull(alerts.escalatedAt), lte(alerts.openedAt, new Date(now.getTime() - ESCALATE_AFTER_MS))))
        .run()
    }
  })
  return changed
}
