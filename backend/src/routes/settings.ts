import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { keepTime } from '../board/clock.js'
import type { Live } from '../board/live.js'
import type { Db } from '../db/client.js'
import { venues } from '../db/schema.js'
import { readFields } from '../json.js'
import type { Settings, SettingsField, SettingsPage } from '../people/contract.js'
import { onlyFor } from '../people/roles.js'
import type { SignedInEnv } from '../people/signed-in.js'
import { refuse } from '../refuse.js'

/** BR-09 and BR-10, in whole minutes. The database checks the same ranges (venues_*_threshold_check). */
export const LIMITS: SettingsPage['limits'] = {
  waitingMinutes: { min: 2, max: 15 },
  clearingMinutes: { min: 1, max: 10 },
}
const FIELDS = Object.keys(LIMITS) as SettingsField[]

function readSettings(db: Db, venueId: number): SettingsPage {
  const settings: Settings = db
    .select({ waitingMinutes: venues.waitingThresholdMin, clearingMinutes: venues.clearingThresholdMin })
    .from(venues)
    .where(eq(venues.id, venueId))
    .get()!
  return { settings, limits: LIMITS }
}

/** The venue's timers: how long a table may go without a visit, and how long cups may stand (Flow 1, step 0). */
export function settingsRoutes({ db, live }: { db: Db; live: Live }) {
  const mayChange = onlyFor(db, 'changeSettings') // owner, manager

  return (
    new Hono<SignedInEnv>()
      .get('/api/settings', mayChange, (c) => c.json(readSettings(db, c.get('me').venue.id)))

      // Only what is sent changes. One value outside its range, and nothing changes at all.
      .patch('/api/settings', mayChange, async (c) => {
        const fields = await readFields(c)
        const change: Partial<Settings> = {}
        for (const field of FIELDS) {
          if (!(field in fields)) continue
          const value = fields[field]
          const { min, max } = LIMITS[field]
          if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
            return refuse(c, { error: 'out_of_range', field, min, max })
          }
          change[field] = value
        }
        if (Object.keys(change).length === 0) return refuse(c, { error: 'nothing_to_change' })

        const { venue } = c.get('me')
        db.update(venues)
          .set({ waitingThresholdMin: change.waitingMinutes, clearingThresholdMin: change.clearingMinutes })
          .where(eq(venues.id, venue.id)) // always the venue of the session, never one from the request
          .run()
        // A shorter waiting time counts at once: tables that have waited longer than that turn Waiting now (BR-09).
        keepTime(db, new Date(), venue.id)
        live.changed(venue.id)
        return c.json(readSettings(db, venue.id))
      })
  )
}
