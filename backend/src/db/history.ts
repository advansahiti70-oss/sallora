/**
 * `npm run db:history`: what happened at the tables lately, read straight from the database. It is where the result of
 * the flow in docs/flow-1.md is saved: visits and states in table_events, and in alerts how fast each one was answered.
 * Never who (BR-06): the database doesn't know.
 *
 *   npm run db:history           the last 12 events and alerts of every venue
 *   npm run db:history -- 4      only table 4
 */
import { and, desc, eq } from 'drizzle-orm'
import { isUpToDate, openDatabase } from './client.js'
import { alerts, diningTables, tableEvents, venues } from './schema.js'

const ROWS = 12
const table = Number(process.argv[2]?.replace(/^T/i, '')) || undefined

const { db, sqlite } = openDatabase()
if (!isUpToDate(sqlite)) {
  console.error('\nThe database is not up to date. Run: npm run db:migrate\n')
  process.exit(1)
}

const name = (number: number) => `T${String(number).padStart(2, '0')}`
const minutes = (from: Date, to: Date) => {
  const seconds = Math.round((to.getTime() - from.getTime()) / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
const line = (cells: string[], widths: number[]) => `    ${cells.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join('  ')}`.trimEnd()

for (const venue of db.select().from(venues).all()) {
  const time = (date: Date | null) =>
    date ? date.toLocaleTimeString('en-GB', { timeZone: venue.timezone, hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–'
  const onlyTable = table === undefined ? undefined : eq(diningTables.number, table)

  const events = db
    .select({ event: tableEvents, number: diningTables.number })
    .from(tableEvents)
    .innerJoin(diningTables, eq(diningTables.id, tableEvents.tableId))
    .where(and(eq(tableEvents.venueId, venue.id), onlyTable))
    .orderBy(desc(tableEvents.occurredAt), desc(tableEvents.id))
    .limit(ROWS)
    .all()
    .reverse()
  const answers = db
    .select({ alert: alerts, number: diningTables.number })
    .from(alerts)
    .innerJoin(diningTables, eq(diningTables.id, alerts.tableId))
    .where(and(eq(alerts.venueId, venue.id), onlyTable))
    .orderBy(desc(alerts.openedAt), desc(alerts.id))
    .limit(ROWS)
    .all()
    .reverse()

  if (events.length === 0 && answers.length === 0) {
    console.log(`\n${venue.name}, ${venue.city}: nothing${table ? ` at ${name(table)}` : ''} yet`)
    continue
  }
  console.log(`\n${venue.name}, ${venue.city} · waiting time ${venue.waitingThresholdMin} min · clearing time ${venue.clearingThresholdMin} min`)
  console.log(`\n  table_events${table ? ` of ${name(table)}` : ''}: the last ${events.length}`)
  const eventWidths = [8, 5, 14, 6, 6]
  console.log(line(['time', 'table', 'what', 'source', 'people'], eventWidths))
  for (const { event, number } of events) {
    const what = event.kind === 'visit' ? 'visit' : (event.state ?? '')
    console.log(line([time(event.occurredAt), name(number), what, event.source, event.peopleCount?.toString() ?? ''], eventWidths))
  }

  console.log(`\n  alerts${table ? ` of ${name(table)}` : ''}: the last ${answers.length}`)
  const alertWidths = [5, 14, 8, 9, 8, 7, 9]
  console.log(line(['table', 'kind', 'opened', 'escalated', 'answered', 'how', 'it took'], alertWidths))
  for (const { alert, number } of answers) {
    const took = alert.resolvedAt ? minutes(alert.openedAt, alert.resolvedAt) : 'open'
    console.log(line([name(number), alert.kind, time(alert.openedAt), time(alert.escalatedAt), time(alert.resolvedAt), alert.resolution ?? '–', took], alertWidths))
  }
}
console.log()
sqlite.close()
