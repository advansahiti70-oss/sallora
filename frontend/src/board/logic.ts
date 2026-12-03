import type { BoardTable, TableState, Tap } from '@sallora/backend/contract'
import { messages, type Language } from '../i18n/messages.ts'

export const tableName = (number: number) => `T${String(number).padStart(2, '0')}`

/** 05:12, or 1:05:12 after an hour. Always two digits, so the number doesn't jump while it counts (brand book). */
export function clock(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  const hours = Math.floor(seconds / 3600)
  const rest = `${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`
  return hours > 0 ? `${hours}:${rest}` : rest
}

/** What a tap on a table can say (Flow 2). On a free or offline table there is nothing to say. */
export const tapsFor = (state: TableState): Tap[] =>
  ({ waiting: ['on_my_way', 'served'], seated: ['served'], needs_clearing: ['cleared'], free: [], offline: [] } as Record<TableState, Tap[]>)[state]

/** BR-13: tables marked Reserved or Closed don't call anybody. */
export const needsSomebody = (table: BoardTable) =>
  (table.state === 'waiting' || table.state === 'needs_clearing') && table.markedAs === null

/** Guests before cups, and the longest first. */
export const byUrgency = (a: BoardTable, b: BoardTable) =>
  Number(b.state === 'waiting') - Number(a.state === 'waiting') || Date.parse(a.since) - Date.parse(b.since)

/** The word on the tile. A free table that is reserved must not look free to the person at the door. */
export const wordFor = (table: BoardTable) => (table.state === 'free' && table.markedAs ? table.markedAs : table.state)

/** Whether a table belongs to the section somebody looks at. Null is the whole venue. */
export const isIn = (section: string | null, table: BoardTable) => section === null || table.section === section

/** The sections of the venue, in the order of their tables. */
export const sectionsOf = (tables: BoardTable[]) => [...new Set(tables.map((table) => table.section).filter((name) => name !== null))]

/** The sentence from the brand book: "Table 4 has waited 5 minutes." */
export function sentenceFor(table: BoardTable, now: number, language: Language): string {
  const t = messages[language]
  const minutes = Math.floor((now - Date.parse(table.since)) / 60_000)
  const plural = new Intl.PluralRules(language).select(minutes) === 'one' ? t.hasWaited_one : t.hasWaited_other
  const sentence = table.state === 'waiting' ? plural : t.hasToBeCleared
  return sentence.replace('{n}', String(table.number)).replace('{m}', String(minutes))
}
