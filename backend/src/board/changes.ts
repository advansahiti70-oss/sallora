/**
 * Everything that can change a table on the live board: news from the Sallora Box, and a tap by staff.
 * Each change is also stored in table_events, the history the reports are made from.
 */
import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { diningTables, tableEvents } from '../db/schema.js'
import type { BoxEvent, TableState, Tap } from './contract.js'

type Table = typeof diningTables.$inferSelect
type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0]
type Happening = { kind: 'visit' } | { kind: 'state'; state: TableState }

/** The shortest waiting threshold is 2 minutes (BR-09), so nobody can be waiting this soon after a visit. */
const TOO_SOON_TO_WAIT_MS = 60_000

const hasGuests = (table: Table) => table.state === 'seated' || table.state === 'waiting'

/** The last moment we know something about this table. */
const latestNews = (table: Table) => Math.max(table.stateSince?.getTime() ?? 0, table.lastVisitAt?.getTime() ?? 0)

/** What the live board shows after something happened, following the state diagram in docs/rules-and-flows.md. */
function after(table: Table, what: Happening, at: Date): Partial<Table> {
  // When the venue's internet was down, old news arrives late. It belongs in the history, not on the live board.
  if (at.getTime() < latestNews(table)) return {}

  if (what.kind === 'visit') {
    if (!hasGuests(table)) return {}
    // BR-08: every visit restarts the timer, and it ends the waiting.
    return table.state === 'waiting' ? { state: 'seated', stateSince: at, lastVisitAt: at } : { lastVisitAt: at }
  }

  if (what.state === table.state) return {}
  if (what.state === 'waiting') {
    // The box said this before it heard that somebody tapped "On my way".
    if (table.lastVisitAt && at.getTime() - table.lastVisitAt.getTime() < TOO_SOON_TO_WAIT_MS) return {}
    return { state: 'waiting', stateSince: at } // the timer keeps counting from the last visit (BR-09)
  }
  // Flow 2.1: when guests sit down, the timer starts at 00:00.
  return { state: what.state, stateSince: at, lastVisitAt: what.state === 'seated' ? at : null }
}

function store(tx: Transaction, table: Table, what: Happening, source: 'box' | 'tap', at: Date, people?: number) {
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

function happen(tx: Transaction, table: Table, what: Happening, source: 'box' | 'tap', at: Date, people?: number) {
  const change = after(table, what, at)
  const nothingNew = what.kind === 'state' && what.state === table.state && at.getTime() >= latestNews(table)
  if (nothingNew) return

  store(tx, table, what, source, at, people)
  if (what.kind === 'visit' && change.state === 'seated') store(tx, table, { kind: 'state', state: 'seated' }, source, at)
  if (Object.keys(change).length > 0) tx.update(diningTables).set(change).where(eq(diningTables.id, table.id)).run()
}

const findTable = (tx: Transaction, venueId: number, number: number) =>
  tx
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

/** A staff member tapped a button on the board. It counts for everyone (Flow 2.4), and nobody's name is kept (BR-06). */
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
