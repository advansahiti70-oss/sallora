import type { Db } from '../src/db/client.js'
import { boxes, diningTables, LANGUAGES, sections, users, venueMembers, venues } from '../src/db/schema.js'
import { hashPassword } from '../src/people/password.js'
import { hashToken } from '../src/tokens.js'

/** Who works here. None of it is secret: the café isn't real, and its database only exists on your computer. */
export const PEOPLE = [
  { role: 'waiter', name: 'Ana', email: 'waiter@example.com' },
  { role: 'manager', name: 'Dritan', email: 'manager@example.com' },
  { role: 'owner', name: 'Vjosa', email: 'owner@example.com' },
] as const
export const PASSWORD = 'macchiato'

/** They speak the language of this computer, so the board opens in the one you read. */
const computer = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale).language
const language = LANGUAGES.find((known) => known === computer) ?? 'en'

type Now = { number: number; state?: 'seated' | 'waiting' | 'needs_clearing'; ago: number; markedAs?: 'reserved' }

/** How the evening looks when you open the door. `ago` is what the timer on the board shows, in seconds. */
const HALL: Now[] = [
  { number: 1, state: 'seated', ago: 70 },
  { number: 2, ago: 380 },
  { number: 3, state: 'waiting', ago: 348 },
  { number: 4, state: 'seated', ago: 275 }, // starts waiting 25 seconds after you open the board
  { number: 5, state: 'seated', ago: 140 },
  { number: 6, state: 'needs_clearing', ago: 125 },
  { number: 7, state: 'seated', ago: 185 },
  { number: 8, ago: 40 },
  { number: 9, state: 'seated', ago: 30 },
]
const TERRACE: Now[] = [
  { number: 10, ago: 720 },
  { number: 11, state: 'seated', ago: 222 },
  { number: 12, state: 'waiting', ago: 435 },
  { number: 13, ago: 190 },
  { number: 14, state: 'needs_clearing', ago: 20 },
  { number: 15, state: 'seated', ago: 110 },
  { number: 16, ago: 1500, markedAs: 'reserved' },
]

/** Clears the practice database and opens the café anew. */
export async function openCafe(db: Db, boxKey: string): Promise<void> {
  db.delete(venues).run() // everything in it goes with it
  db.delete(boxes).run()
  db.delete(users).run()

  const now = Date.now()
  const venue = db.insert(venues).values({ name: 'Kafe Demo', city: 'Prishtina', country: 'XK' }).returning().get()
  db.insert(boxes).values({ venueId: venue.id, serial: 'DEMO-1', tokenHash: hashToken(boxKey), lastSeenAt: new Date(now) }).run()

  const passwordHash = await hashPassword(PASSWORD)
  for (const { role, name, email } of PEOPLE) {
    const user = db.insert(users).values({ name, email, passwordHash, language }).returning().get()
    db.insert(venueMembers).values({ venueId: venue.id, userId: user.id, role }).run()
  }

  for (const [name, tables] of [['Salla', HALL] as const, ['Tarraca', TERRACE] as const]) {
    const section = db.insert(sections).values({ venueId: venue.id, name }).returning().get()
    for (const { number, state = 'free', ago, markedAs } of tables) {
      const since = new Date(now - ago * 1000)
      db.insert(diningTables)
        .values({
          venueId: venue.id,
          sectionId: section.id,
          number,
          markedAs,
          state,
          stateSince: since,
          lastVisitAt: state === 'seated' || state === 'waiting' ? since : null,
        })
        .run()
    }
  }
}
