/** Invite links: how people join (BR-24), and how they get a new password (BR-26). */
import { and, eq, gt, inArray, isNull } from 'drizzle-orm'
import type { Db, Queries } from '../db/client.js'
import { invites, sessions, users, venueMembers, venues } from '../db/schema.js'
import { hashToken, newToken } from '../tokens.js'
import { findAccount, readLanguage, type CheckPassword } from './accounts.js'
import { contactText, type Contact } from './contact.js'
import type { Asks, Invitation, NewLink, Refusal, Role } from './contract.js'
import { hashPassword, whatIsWrongWith } from './password.js'

const WORKS_FOR = 7 * 24 * 60 * 60_000
const LONGEST_NAME = 40

/** Links that nobody used yet and that are not too old. */
export const stillWorks = (now: Date) => and(isNull(invites.acceptedAt), gt(invites.expiresAt, now))

export const sameContact = ({ email, phone }: Contact) => (email !== null ? eq(invites.email, email) : eq(invites.phone, phone))

/** `invitedBy` is empty when Sallora makes the link. An older link for the same contact stops working. */
export function makeInvite(
  db: Db,
  { venueId, role, contact, invitedBy }: { venueId: number; role: Role; contact: Contact; invitedBy: number | null },
  now: Date,
): NewLink {
  const token = newToken()
  const expiresAt = new Date(now.getTime() + WORKS_FOR)
  db.transaction((tx) => {
    tx.delete(invites).where(and(eq(invites.venueId, venueId), sameContact(contact))).run()
    tx.insert(invites).values({ venueId, role, ...contact, invitedBy, tokenHash: hashToken(token), expiresAt }).run()
  })
  return { token, contact: contactText(contact), until: expiresAt.toISOString() }
}

/** What a link opens at this moment, or undefined when it opens nothing (any more). */
function findInvite(db: Queries, token: string, now: Date) {
  const found = db
    .select({ invite: invites, venue: venues.name })
    .from(invites)
    .innerJoin(venues, eq(venues.id, invites.venueId))
    .where(and(eq(invites.tokenHash, hashToken(token)), stillWorks(now)))
    .get()
  if (!found) return undefined

  const { invite } = found
  const account = findAccount(db, invite)
  const jobs = account ? db.select().from(venueMembers).where(eq(venueMembers.userId, account.id)).all() : []
  const member = jobs.find((job) => job.venueId === invite.venueId)
  // A link made for a waiter must never open the account of somebody who has become a manager since.
  if (member && member.role !== invite.role) return undefined

  let asks: Asks = 'name_and_password'
  if (account) {
    // One café must not be able to open an account that another café uses too. Sallora's own link may (BR-26).
    const mayChange = member !== undefined && (jobs.length === 1 || invite.invitedBy === null)
    asks = mayChange ? 'new_password' : 'own_password'
  }
  return { ...found, account, member, asks }
}

export function readInvitation(db: Db, token: string, now: Date): Invitation | undefined {
  const found = findInvite(db, token, now)
  return found && { venue: found.venue, role: found.invite.role, contact: contactText(found.invite), asks: found.asks }
}

const readName = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, LONGEST_NAME) : '')

/** Somebody opened the link and filled in what it asks for. From then on they are in the team, and the link is used up. */
export async function acceptInvite(
  db: Db,
  checkPassword: CheckPassword,
  token: string,
  answers: { name?: unknown; password?: unknown; language?: unknown },
): Promise<{ memberId: number } | Refusal> {
  const found = findInvite(db, token, new Date())
  if (!found) return { error: 'link_over' }
  const { invite, asks } = found
  const contact = { email: invite.email, phone: invite.phone } as Contact
  const name = readName(answers.name)

  let passwordHash = ''
  if (asks === 'own_password') {
    const checked = await checkPassword(contact, answers.password)
    if ('error' in checked) return checked
  } else {
    if (asks === 'name_and_password' && name === '') return { error: 'bad_name' }
    const problem = whatIsWrongWith(answers.password, contact)
    if (problem) return { error: problem }
    passwordHash = await hashPassword(answers.password as string)
  }

  return db.transaction((tx) => {
    // That took a moment. If the link was used or cancelled in the meantime, it's over.
    const still = findInvite(tx, token, new Date())
    if (!still || still.asks !== asks) return { error: 'link_over' }

    const userId =
      still.account?.id ??
      tx.insert(users).values({ name, email: invite.email, phone: invite.phone, passwordHash, language: readLanguage(answers.language) ?? 'sq' }).returning().get().id
    if (asks === 'new_password') {
      tx.update(users).set({ passwordHash }).where(eq(users.id, userId)).run()
      // Whoever still had the old password, or the lost phone, is signed out.
      const jobs = tx.select({ id: venueMembers.id }).from(venueMembers).where(eq(venueMembers.userId, userId))
      tx.delete(sessions).where(inArray(sessions.memberId, jobs)).run()
    }
    const memberId =
      still.member?.id ?? tx.insert(venueMembers).values({ venueId: invite.venueId, userId, role: invite.role }).returning().get().id
    tx.update(invites).set({ acceptedAt: new Date() }).where(eq(invites.id, invite.id)).run()
    return { memberId }
  })
}
