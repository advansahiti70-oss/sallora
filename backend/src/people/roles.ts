/**
 * The roles table in docs/rules-and-flows.md, as far as the app is built. Every door under /api that is not open to
 * everybody names one line of it with `onlyFor`, so the code says which roles may use it.
 */
import { and, eq, gt, isNull, lte } from 'drizzle-orm'
import { createMiddleware } from 'hono/factory'
import type { Db } from '../db/client.js'
import { accessWindows } from '../db/schema.js'
import type { Role } from './contract.js'
import { refuse } from '../refuse.js'
import type { SignedIn } from './sessions.js'
import type { SignedInEnv } from './signed-in.js'

/** What somebody may do in the app, and which roles may do it. */
export const MAY = {
  /** The live board. The installer only while the owner has a setup window open (Flow 1.3), support never. */
  seeBoard: ['owner', 'manager', 'waiter', 'installer'],
  /** On my way, Served and Cleared are for the venue's own people. */
  tap: ['owner', 'manager', 'waiter'],
  /** The team page: invite people and remove them. Whom exactly is in CAN_INVITE. */
  lookAfterTeam: ['owner', 'manager'],
  /** BR-09, BR-10: the waiting time and the clearing time. */
  changeSettings: ['owner', 'manager'],
} as const satisfies Record<string, readonly Role[]>
export type Action = keyof typeof MAY

/** BR-24: who invites and removes whom. Owners, installers and support come from Sallora. */
export const CAN_INVITE: Record<Role, Role[]> = {
  owner: ['manager', 'waiter'],
  manager: ['waiter'],
  waiter: [],
  installer: [],
  support: [],
}

export const may = (action: Action, role: Role): boolean => (MAY[action] as readonly Role[]).includes(role)

export const canTap = (role: Role): boolean => may('tap', role)

export function canSeeBoard(db: Db, { role, venue }: SignedIn, now: Date): boolean {
  if (!may('seeBoard', role)) return false
  if (role !== 'installer') return true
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

/** The lock of one door: the roles that may do this get through, everybody else hears 403 `not_allowed`. */
export const onlyFor = (db: Db, action: Action) =>
  createMiddleware<SignedInEnv>(async (c, next) => {
    const me = c.get('me')
    const allowed = action === 'seeBoard' ? canSeeBoard(db, me, new Date()) : may(action, me.role)
    if (!allowed) return refuse(c, { error: 'not_allowed' })
    await next()
  })
