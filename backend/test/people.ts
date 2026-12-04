import type { Db } from '../src/db/client.js'
import { users, venueMembers } from '../src/db/schema.js'
import type { Role } from '../src/people/contract.js'
import { startSession } from '../src/people/sessions.js'

/** Puts somebody in the team and signs them in. No password, because making one takes a while; `passwordHash` can be given. */
export function addPerson(db: Db, venueId: number, role: Role, more: Partial<typeof users.$inferInsert> = {}) {
  const name = more.name ?? role
  const user = db
    .insert(users)
    .values({ name, email: more.phone ? null : `${name.toLowerCase()}@example.com`, passwordHash: 'none', ...more })
    .returning()
    .get()
  return { ...user, ...addJob(db, venueId, role, user.id) }
}

/** Gives somebody who exists already a job at (another) venue. */
export function addJob(db: Db, venueId: number, role: Role, userId: number) {
  const member = db.insert(venueMembers).values({ venueId, userId, role }).returning().get()
  return { userId, memberId: member.id, cookie: `sallora_session=${startSession(db, member.id, new Date())}` }
}
