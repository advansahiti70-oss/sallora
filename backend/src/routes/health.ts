import { Hono } from 'hono'
import { countMigrations, isUpToDate, listTables, type Sqlite } from '../db/client.js'

export type HealthResponse = {
  status: 'ok' | 'error'
  service: 'sallora-backend'
  time: string
  database:
    | { status: 'ok'; migrations: number; tables: string[] }
    | { status: 'not_migrated'; hint: string }
    | { status: 'error'; message: string }
}

/** GET /health: is the API up, and does the database have all its tables? 200 if yes, 503 if not. */
export function healthRoute(sqlite: Sqlite) {
  return new Hono().get('/health', (c) => {
    const base = { service: 'sallora-backend', time: new Date().toISOString() } as const
    try {
      if (!isUpToDate(sqlite)) {
        const body: HealthResponse = {
          status: 'error',
          ...base,
          database: { status: 'not_migrated', hint: 'Run: npm run db:migrate' },
        }
        return c.json(body, 503)
      }
      const database = { status: 'ok', migrations: countMigrations(sqlite), tables: listTables(sqlite) } as const
      const body: HealthResponse = { status: 'ok', ...base, database }
      return c.json(body)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const body: HealthResponse = { status: 'error', ...base, database: { status: 'error', message } }
      return c.json(body, 503)
    }
  })
}
