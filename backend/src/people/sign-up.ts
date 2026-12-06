/**
 * Starting a free pilot (BR-18, BR-24): a café owner makes the venue and their own account in one go, on the website.
 * Managers and waiters never sign up like this: the owner invites them (invites.ts).
 */
import type { Db } from '../db/client.js'
import { COUNTRIES, subscriptions, users, venueMembers, venues } from '../db/schema.js'
import { findAccount, readLanguage } from './accounts.js'
import { readContact } from './contact.js'
import type { Country, Refusal } from './contract.js'
import { hashPassword, whatIsWrongWith } from './password.js'

/** Kosovo keeps the time of Belgrade; North Macedonia has its own name for the same zone. */
export const timezoneOf = (country: Country) => (country === 'MK' ? 'Europe/Skopje' : 'Europe/Belgrade')

/** What somebody typed, with the spaces tidied up. */
const words = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')
const fits = (text: string, shortest: number, longest: number) => text.length >= shortest && text.length <= longest

/** Checks every field and makes the venue, its pilot, the account and the owner's place in it. Then they sign in. */
export async function signUp(db: Db, fields: Record<string, unknown>): Promise<{ memberId: number } | Refusal> {
  const venue = words(fields.venue)
  const city = words(fields.city)
  const name = words(fields.name)
  const country = COUNTRIES.find((code) => code === fields.country)
  const contact = readContact(fields.contact)

  if (!fits(venue, 2, 60)) return { error: 'bad_venue' }
  if (!fits(city, 2, 40)) return { error: 'bad_city' }
  if (!country) return { error: 'bad_country' }
  if (!fits(name, 1, 40)) return { error: 'bad_name' }
  if (!contact) return { error: 'bad_contact' }
  const problem = whatIsWrongWith(fields.password, contact) // BR-25
  if (problem) return { error: problem }
  // One email address or phone number has one account. Who has one already signs in, and Sallora adds the venue.
  if (findAccount(db, contact)) return { error: 'already_registered' }

  const passwordHash = await hashPassword(fields.password as string)
  try {
    return db.transaction((tx) => {
      const place = tx.insert(venues).values({ name: venue, city, country, timezone: timezoneOf(country) }).returning().get()
      // BR-18: 14 days free, no card. The days start when the box is installed, so the start stays empty for now.
      tx.insert(subscriptions).values({ venueId: place.id, status: 'pilot' }).run()
      const language = readLanguage(fields.language) ?? 'sq'
      const user = tx.insert(users).values({ name, ...contact, passwordHash, language }).returning().get()
      const member = tx.insert(venueMembers).values({ venueId: place.id, userId: user.id, role: 'owner' }).returning().get()
      return { memberId: member.id }
    })
  } catch (error) {
    // Hashing the password took a moment, and somebody signed up with the same contact in the meantime.
    if (findAccount(db, contact)) return { error: 'already_registered' }
    throw error
  }
}
