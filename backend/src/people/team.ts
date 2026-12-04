import { and, asc, eq, or } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { invites, ROLES, users, venueMembers } from '../db/schema.js'
import { contactText, type Contact } from './contact.js'
import type { Team } from './contract.js'
import { sameContact, stillWorks } from './invites.js'
import { CAN_INVITE } from './roles.js'
import type { SignedIn } from './sessions.js'

const peopleAt = (db: Db, venueId: number) =>
  db
    .select({ id: venueMembers.id, role: venueMembers.role, userId: users.id, name: users.name, email: users.email, phone: users.phone })
    .from(venueMembers)
    .innerJoin(users, eq(users.id, venueMembers.userId))
    .where(eq(venueMembers.venueId, venueId))
    .all()
export type Person = ReturnType<typeof peopleAt>[number]

export const findPerson = (db: Db, venueId: number, memberId: number): Person | undefined => peopleAt(db, venueId).find(({ id }) => id === memberId)

/** Whether `person` signs in with this email address or phone number. */
const has = ({ email, phone }: { email: string | null; phone: string | null }) => (person: Person) =>
  email !== null ? person.email === email : person.phone === phone

/** The people and links of a venue, as this person may see them. BR-06: who is in the team, and nothing about what they did. */
export function readTeam(db: Db, me: SignedIn, now: Date): Team {
  const canInvite = CAN_INVITE[me.role]
  const people = peopleAt(db, me.venue.id).sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name))
  const links = db
    .select()
    .from(invites)
    .where(and(eq(invites.venueId, me.venue.id), stillWorks(now)))
    .orderBy(asc(invites.id))
    .all()
  return {
    people: people.map((person) => {
      const isMe = person.id === me.memberId
      const canChange = canInvite.includes(person.role)
      return { id: person.id, name: person.name, role: person.role, contact: isMe || canChange ? contactText(person) : null, isMe, canChange }
    }),
    links: links
      .filter((link) => canInvite.includes(link.role))
      .map((link) => ({
        id: link.id,
        role: link.role,
        contact: contactText(link),
        name: people.find(has(link))?.name ?? null,
        until: link.expiresAt.toISOString(),
      })),
  }
}

/** Somebody in the team has this contact already, or the owner has invited them in a role this person has no say in. */
export function isTaken(db: Db, me: SignedIn, contact: Contact, now: Date): boolean {
  if (peopleAt(db, me.venue.id).some(has(contact))) return true
  const link = db
    .select({ role: invites.role })
    .from(invites)
    .where(and(eq(invites.venueId, me.venue.id), sameContact(contact), stillWorks(now)))
    .get()
  return link !== undefined && !CAN_INVITE[me.role].includes(link.role)
}

/** BR-27: signed out everywhere, no links left behind, and the account deleted unless they work at another venue too. */
export function removePerson(db: Db, venueId: number, person: Person): void {
  db.transaction((tx) => {
    const theirLinks = or(
      eq(invites.invitedBy, person.userId),
      person.email !== null ? eq(invites.email, person.email) : undefined,
      person.phone !== null ? eq(invites.phone, person.phone) : undefined,
    )
    tx.delete(invites).where(and(eq(invites.venueId, venueId), theirLinks)).run()
    tx.delete(venueMembers).where(eq(venueMembers.id, person.id)).run() // their sessions go with it
    const anotherJob = tx.select({ id: venueMembers.id }).from(venueMembers).where(eq(venueMembers.userId, person.userId)).get()
    if (!anotherJob) tx.delete(users).where(eq(users.id, person.userId)).run()
  })
}
