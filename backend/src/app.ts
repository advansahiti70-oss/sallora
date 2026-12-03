import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { createLive, type Live } from './board/live.js'
import type { Db, Sqlite } from './db/client.js'
import { boardRoutes } from './routes/board.js'
import { boxRoutes } from './routes/box.js'
import { healthRoute } from './routes/health.js'

/** Builds the API. Kept apart from index.ts so tests can call it without starting a server. */
export function createApp({ sqlite, db, live = createLive() }: { sqlite: Sqlite; db: Db; live?: Live }) {
  const app = new Hono()

  app.route('/', healthRoute(sqlite))
  app.route('/', boardRoutes({ db, live }))
  app.route('/', boxRoutes({ db, live }))

  app.notFound((c) => c.json({ error: 'not_found' }, 404))
  app.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: 'refused' }, error.status) // e.g. 413: the message is too big
    console.error(error)
    return c.json({ error: 'internal_error' }, 500)
  })

  return app
}
