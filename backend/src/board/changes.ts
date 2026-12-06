/**
 * Everything that can change a table on the live board: news from the Sallora Box, and a tap by staff.
 * Each change is also stored in table_events, the history the reports are made from, and it ends the alerts it answers.
 * What happens while nothing happens (Waiting, and opening alerts) is the server's clock, in clock.ts.
 */
import { and, eq, isNull } from 'drizzle-orm'
import type { Db, Queries, Transaction } from '../db/client.js'
import { alerts, diningTables, tableEvents } from '../db/schema.js'
import type { BoxEvent, SeenState, TableState, Tap } from './contract.js'

type Table = typeof diningTables.$inferSelect
type Happening = { kind: 'visit' } | { kind: 'state'; state: SeenState }
type Source = 'box' | 'tap'

const hasGuests = (table: Table) => table.state === 'seated' || table.state === 'waiting'

/**
 * The last moment the box or a tap told us something about this table. That a table waits is the clock and no news
 * from the table, so a visit or a goodbye that happened just before still counts when it arrives a little late.
 */
const latestNews = (table: Table) =>
  Math.max(table.state === 'waiting' ? 0 : (table.stateSince?.getTime() ?? 0), table.lastVisitAt?.getTime() ?? 0)

/** What the live board shows after something happened, following the state diagram in docs/rules-and-flows.md. */
function after(table: Table, what: Happening, at: Date): Partial<Table> {
  if (what.kind === 'visit') {
    // Only a visit later than the last one counts, so a message sent twice can't end a wait.
    if (!hasGuests(table) || at.getTime() <= (table.lastVisitAt?.getTime() ?? 0)) return {}
    // BR-08: every visit restarts the timer, and it ends the waiting.
    return table.state === 'waiting' ? { state: 'seated', stateSince: at, lastVisitAt: at } : { lastVisitAt: at }
  }

  // When the venue's internet was down, old news arrives late. It belongs in the history, not on the live board.
  if (at.getTime() < latestNews(table)) return {}
  // The box still sees the guests it saw before. Whether they are waiting is up to the clock.
  if (what.state === table.state || (what.state === 'seated' && hasGuests(table))) return {}
  // Flow 2.1: when guests sit down, the timer starts at 00:00.
  return { state: what.state, stateSince: at, lastVisitAt: what.state === 'seated' ? at : null }
}

function store(tx: Transaction, table: Table, what: Happening, source: Source, at: Date, people?: number) {
  const event = {
    venueId: table.venueId,
    tableId: table.id,
    kind: what.kind,
    state: what.kind === 'state' ? what.state : null,
    peopleCount: people ?? null,
    source, // BR-06: 'tap', never who tapped
    occurredAt: at,
  }
  // The box sends a message again when our answer got lost. The same thing must not be in the history twice.
  const known = tx
    .select({ id: tableEvents.id })
    .from(tableEvents)
    .where(
      and(
        eq(tableEvents.tableId, event.tableId),
        eq(tableEvents.occurredAt, event.occurredAt),
        eq(tableEvents.kind, event.kind),
        eq(tableEvents.source, event.source),
        event.state === null ? isNull(tableEvents.state) : eq(tableEvents.state, event.state),
      ),
    )
    .get()
  if (!known) tx.insert(tableEvents).values(event).run()
}

/**
 * The table stops waiting or needing clearing, so its alert is over: answered by a tap, seen by the box (a visit, a
 * clear table), or expired because there is nothing left to answer. BR-06: when and how, never who.
 */
function endAlerts(tx: Transaction, table: Table, becomes: TableState, source: Source, at: Date) {
  const kind = table.state === 'waiting' || table.state === 'needs_clearing' ? table.state : null
  if (kind === null) return
  const answered = kind === 'waiting' ? becomes === 'seated' : becomes === 'free'
  const resolution = !answered ? 'expired' : source === 'tap' ? 'tap' : 'seen'
  const open = tx
    .select()
    .from(alerts)
    .where(and(eq(alerts.tableId, table.id), eq(alerts.kind, kind), isNull(alerts.resolvedAt)))
    .all()
  for (const alert of open) {
    // A visit that arrives a little late may be older than the alert. The alert still ends when it began, not before.
    const resolvedAt = at < alert.openedAt ? alert.openedAt : at
    tx.update(alerts).set({ resolvedAt, resolution }).where(eq(alerts.id, alert.id)).run()
  }
}

function happen(tx: Transaction, table: Table, what: Happening, source: Source, at: Date, people?: number) {
  const change = after(table, what, at)
  const sameAsNow = what.kind === 'state' && (what.state === table.state || (what.state === 'seated' && hasGuests(table)))
  if (sameAsNow && at.getTime() >= latestNews(table)) return // nothing new, not even for the history

  store(tx, table, what, source, at, people)
  if (what.kind === 'visit' && change.state === 'seated') store(tx, table, { kind: 'state', state: 'seated' }, source, at)
  if (change.state && change.state !== table.state) endAlerts(tx, table, change.state, source, at)
  if (Object.keys(change).length > 0) tx.update(diningTables).set(change).where(eq(diningTables.id, table.id)).run()
}

/** Table number 4 of this venue. Another venue's table 4 is never found. */
export const findTable = (db: Queries, venueId: number, number: number) =>
  db
    .select()
    .from(diningTables)
    .where(and(eq(diningTables.venueId, venueId), eq(diningTables.number, number)))
    .get()

/** News from the box, in order. Returns the table numbers that don't exist; the rest is stored all the same. */
export function applyBoxEvents(db: Db, venueId: number, events: { event: BoxEvent; at: Date }[]): number[] {
  const unknown = new Set<number>()
  db.transaction((tx) => {
    for (const { event, at } of events) {
      const table = findTable(tx, venueId, event.table)
      if (table) happen(tx, table, event, 'box', at, event.people)
      else unknown.add(event.table)
    }
  })
  return [...unknown]
}

export type TapResult = 'ok' | 'unknown_table' | 'not_now'

/**
 * A staff member tapped a button on the board. It counts for everyone (Flow 2.4), and nobody's name is kept (BR-06).
 * The venue comes from the session: table 4 is always table 4 of the venue where this person is signed in.
 */
export function applyTap(db: Db, venueId: number, number: number, tap: Tap, now: Date): TapResult {
  return db.transaction((tx) => {
    const table = findTable(tx, venueId, number)
    if (!table) return 'unknown_table'

    if (tap === 'cleared') {
      if (table.state === 'free') return 'ok' // a colleague was faster
      if (table.state !== 'needs_clearing') return 'not_now'
      happen(tx, table, { kind: 'state', state: 'free' }, 'tap', now)
      return 'ok'
    }

    // "On my way" and "Served" both count as a visit (BR-08).
    if (!hasGuests(table)) return 'not_now'
    happen(tx, table, { kind: 'visit' }, 'tap', now)
    return 'ok'
  })
}
