/**
 * The practice café: a café that doesn't exist, with one person for every role, so that Sallora can be tried right
 * after cloning (docs/flow-1.md). None of it is secret: the people aren't real, and the database only exists on your
 * computer. `npm run db:migrate` adds it (seed.ts), and `npm run dev` plays its box (practice.ts).
 */
import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '../src/db/client.js'
import { alerts, boxes, diningTables, LANGUAGES, sections, subscriptions, users, venueMembers, venues } from '../src/db/schema.js'
import { findAccount } from '../src/people/accounts.js'
import { hashPassword } from '../src/people/password.js'
import { hashToken } from '../src/tokens.js'

/** Who works here: one test login for every role in docs/rules-and-flows.md. */
export const PEOPLE = [
  { role: 'owner', name: 'Vjosa', email: 'owner@example.com' },
  { role: 'manager', name: 'Dritan', email: 'manager@example.com' },
  { role: 'waiter', name: 'Ana', email: 'waiter@example.com' },
  { role: 'installer', name: 'Arben', email: 'installer@example.com' }, // no setup window is open, so no board
  { role: 'support', name: 'Sara', email: 'support@example.com' }, // support never sees the board
] as const
export const PASSWORD = 'macchiato'
export const CAFE = { name: 'Kafe Demo', city: 'Prishtina', country: 'XK' } as const

/** The serial of the practice café's box. Every start gives it a new key, because the database keeps only a hash. */
const BOX_SERIAL = 'PRACTICE-1'
/** Table 16 is reserved, so the pretend guests leave it alone. */
export const LEAVE_ALONE = [16]

/** They speak the language of this computer, so the board opens in the one you read. */
const computer = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale).language
const language = LANGUAGES.find((known) => known === computer) ?? 'en'

type Now = { number: number; state?: 'seated' | 'needs_clearing'; ago: number; markedAs?: 'reserved' }

/**
 * How the evening looks when it starts. `ago` is what the timer on the board shows, in seconds. Tables seated for more
 * than the waiting time (5 minutes) turn Waiting at once: the server's clock does that (BR-09), not this list.
 */
const HALL: Now[] = [
  { number: 1, state: 'seated', ago: 70 },
  { number: 2, ago: 380 },
  { number: 3, state: 'seated', ago: 348 }, // waiting from the start
  { number: 4, state: 'seated', ago: 275 }, // starts waiting 25 seconds after the evening begins
  { number: 5, state: 'seated', ago: 140 },
  { number: 6, state: 'needs_clearing', ago: 125 },
  { number: 7, state: 'seated', ago: 185 },
  { number: 8, ago: 40 },
  { number: 9, state: 'seated', ago: 30 },
]
const TERRACE: Now[] = [
  { number: 10, ago: 720 },
  { number: 11, state: 'seated', ago: 222 },
  { number: 12, state: 'seated', ago: 435 }, // waiting from the start
  { number: 13, ago: 190 },
  { number: 14, state: 'needs_clearing', ago: 20 },
  { number: 15, state: 'seated', ago: 110 },
  { number: 16, ago: 1500, markedAs: 'reserved' },
]

/** The id of the practice café, or undefined when this database has none. */
export function findPracticeCafe(db: Db): number | undefined {
  return db.select({ venueId: boxes.venueId }).from(boxes).where(eq(boxes.serial, BOX_SERIAL)).get()?.venueId ?? undefined
}

/** Adds the practice café with its people, tables and box. False when it is there already. */
export async function addPracticeCafe(db: Db, now = Date.now()): Promise<boolean> {
  if (findPracticeCafe(db) !== undefined) return false
  const passwordHash = await hashPassword(PASSWORD)

  db.transaction((tx) => {
    const venue = tx.insert(venues).values(CAFE).returning().get()
    tx.insert(subscriptions).values({ venueId: venue.id, status: 'pilot', isFounding: true }).run()
    tx.insert(boxes).values({ venueId: venue.id, serial: BOX_SERIAL }).run()
    for (const { role, name, email } of PEOPLE) {
      // Somebody who made an account with this address already keeps it, and their own password.
      const userId = findAccount(tx, { email, phone: null })?.id ?? tx.insert(users).values({ name, email, passwordHash, language }).returning().get().id
      tx.insert(venueMembers).values({ venueId: venue.id, userId, role }).run()
    }
    for (const [name, tables] of [['Salla', HALL] as const, ['Tarraca', TERRACE] as const]) {
      const section = tx.insert(sections).values({ venueId: venue.id, name }).returning().get()
      for (const { number, markedAs } of tables) tx.insert(diningTables).values({ venueId: venue.id, sectionId: section.id, number, markedAs }).run()
    }
  })
  openEvening(db, now)
  return true
}

/** The evening starts again: every table as in the list above, the timers counted back from now. People and history stay. */
export function openEvening(db: Db, now = Date.now()): void {
  const venueId = findPracticeCafe(db)
  if (venueId === undefined) return
  db.transaction((tx) => {
    // The alerts of an earlier evening are over.
    tx.update(alerts)
      .set({ resolvedAt: new Date(now), resolution: 'expired' })
      .where(and(eq(alerts.venueId, venueId), isNull(alerts.resolvedAt)))
      .run()
    for (const { number, state = 'free', ago, markedAs = null } of [...HALL, ...TERRACE]) {
      const since = new Date(now - ago * 1000)
      tx.update(diningTables)
        .set({ state, stateSince: since, lastVisitAt: state === 'seated' ? since : null, markedAs })
        .where(and(eq(diningTables.venueId, venueId), eq(diningTables.number, number)))
        .run()
    }
  })
}

/** A new key for the practice box, which counts as heard from right now. */
export function giveKey(db: Db, key: string, now = Date.now()): void {
  db.update(boxes).set({ tokenHash: hashToken(key), lastSeenAt: new Date(now) }).where(eq(boxes.serial, BOX_SERIAL)).run()
}

/** The test logins, for the terminal. */
export function printLogins(url: string): void {
  console.log(`\nThe practice café ${CAFE.name} is open: ${url}/board`)
  console.log(`Sign in as one of these people. The password is the same for all of them: ${PASSWORD}`)
  for (const { role, name, email } of PEOPLE) console.log(`  ${role.padEnd(10)} ${name.padEnd(7)} ${email}`)
  console.log()
}
