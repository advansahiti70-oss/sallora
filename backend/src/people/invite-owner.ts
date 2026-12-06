/**
 * `npm run invite:owner "Kafe Rrapi" Prishtina XK 044123456`: opens a venue and prints the link for its owner
 * (Flow 1.1, BR-24). The contact is an email address or a phone number. For a venue that exists already it only makes
 * a new link, for a second owner or for one who forgot their password (BR-26).
 */
import { and, eq } from 'drizzle-orm'
import { config } from '../config.js'
import { isUpToDate, openDatabase } from '../db/client.js'
import { COUNTRIES, venueMembers, venues } from '../db/schema.js'
import { findAccount } from './accounts.js'
import { readContact } from './contact.js'
import { makeInvite } from './invites.js'
import { timezoneOf } from './sign-up.js'

function stop(message: string): never {
  console.error(`\n${message}\n`)
  process.exit(1)
}

const [name, city, countryCode, written] = process.argv.slice(2).map((word) => word.trim())
const country = COUNTRIES.find((code) => code === countryCode?.toUpperCase())
const contact = readContact(written)
if (!name || !city || !country || !contact) {
  stop(
    'Say which venue and who owns it: name, city, country (XK or MK), and an email address or phone number.\n' +
      '  npm run invite:owner "Kafe Rrapi" Prishtina XK 044123456\n' +
      '  npm run invite:owner "Кафе Липа" Скопје MK ana@example.com',
  )
}

const { db, sqlite } = openDatabase()
if (!isUpToDate(sqlite)) stop('The database is not up to date. Run: npm run db:migrate')

const known = db
  .select()
  .from(venues)
  .where(and(eq(venues.name, name), eq(venues.city, city)))
  .get()
const account = findAccount(db, contact)
if (known && account) {
  const member = db
    .select()
    .from(venueMembers)
    .where(and(eq(venueMembers.venueId, known.id), eq(venueMembers.userId, account.id)))
    .get()
  if (member && member.role !== 'owner') stop(`${account.name} is in the team of ${name} as ${member.role}. The owner can remove them first.`)
}

const venue =
  known ??
  db
    .insert(venues)
    .values({ name, city, country, timezone: timezoneOf(country) })
    .returning()
    .get()
const link = makeInvite(db, { venueId: venue.id, role: 'owner', contact, invitedBy: null }, new Date())
sqlite.close()

const until = new Date(link.until).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
console.log(`\n${known ? 'This venue exists already' : 'New venue'}: ${venue.name}, ${venue.city}`)
console.log(`Send this link to ${link.contact}. It works once, until ${until}:\n`)
console.log(`  ${config.appUrl.replace(/\/+$/, '')}/invite#${link.token}\n`)
