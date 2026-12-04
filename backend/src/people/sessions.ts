import { and, eq, gt, lte } from 'drizzle-orm'
import type { Db, Queries } from '../db/client.js'
import { invites, sessions, users, venueMembers, venues } from '../db/schema.js'
import { hashToken, newToken } from '../tokens.js'
import type { Language, Role } from './contract.js'

const DAY = 24 * 60 * 60_000
/**
 * BR-25: a phone that is used at least once a month stays signed in. The end moves only when less than half is left,
 * not at every visit. So the database can't say when somebody worked (BR-06).
 */
const LASTS = 60 * DAY

/** Who is asking: one person, in one role, at one venue. */
export type SignedIn = {
  memberId: number
  role: Role
  user: { id: number; name: string; language: Language }
  venue: { id: number; name: string }
}

/** Signs somebody in on one phone. The token goes into that phone's cookie and nowhere else. */
export function startSession(db: Queries, memberId: number, now: Date): string {
  const token = newToken()
  db.insert(sessions)
    .values({ memberId, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + LASTS) })
    .run()
  return token
}

export function findSession(db: Db, token: string | undefined, now: Date): SignedIn | undefined {
  if (!token) return undefined
  const found = db
    .select({
      id: sessions.id,
      expiresAt: sessions.expiresAt,
      memberId: venueMembers.id,
      role: venueMembers.role,
      user: { id: users.id, name: users.name, language: users.language },
      venue: { id: venues.id, name: venues.name },
    })
    .from(sessions)
    .innerJoin(venueMembers, eq(venueMembers.id, sessions.memberId))
    .innerJoin(users, eq(users.id, venueMembers.userId))
    .innerJoin(venues, eq(venues.id, venueMembers.venueId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, now)))
    .get()
  if (!found) return undefined

  const { id, expiresAt, ...who } = found
  if (expiresAt.getTime() - now.getTime() < LASTS / 2) {
    db.update(sessions)
      .set({ expiresAt: new Date(now.getTime() + LASTS) })
      .where(eq(sessions.id, id))
      .run()
  }
  return who
}

export function endSession(db: Queries, token: string | undefined): void {
  if (token) db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token))).run()
}

/** What is over is deleted and not kept: sessions nobody used any more, and old invites with people's phone numbers. */
export function tidyUp(db: Queries, now: Date): void {
  db.delete(sessions).where(lte(sessions.expiresAt, now)).run()
  db.delete(invites).where(lte(invites.expiresAt, now)).run()
}
