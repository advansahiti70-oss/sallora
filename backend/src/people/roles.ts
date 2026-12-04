/** The roles table in docs/rules-and-flows.md, as far as the app is built. */
import { and, eq, gt, isNull, lte } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { accessWindows } from '../db/schema.js'
import type { Role } from './contract.js'
import type { SignedIn } from './sessions.js'

/** BR-24: who invites and removes whom. Owners, installers and support come from Sallora. */
export const CAN_INVITE: Record<Role, Role[]> = {
  owner: ['manager', 'waiter'],
  manager: ['waiter'],
  waiter: [],
  installer: [],
  support: [],
}

/** On my way, Served and Cleared are for the venue's own people. */
export const canTap = (role: Role): boolean => role === 'owner' || role === 'manager' || role === 'waiter'

export function canSeeBoard(db: Db, { role, venue }: SignedIn, now: Date): boolean {
  if (role !== 'installer') return role !== 'support'
  // Flow 1.3: an installer sees it only while the owner has a setup window open.
  const open = db
    .select({ id: accessWindows.id })
    .from(accessWindows)
    .where(
      and(
        eq(accessWindows.venueId, venue.id),
        eq(accessWindows.kind, 'setup'),
        lte(accessWindows.startsAt, now),
        gt(accessWindows.endsAt, now),
        isNull(accessWindows.closedAt),
      ),
    )
    .get()
  return open !== undefined
}
