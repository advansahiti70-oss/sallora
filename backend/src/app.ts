import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { createLive, type Live } from './board/live.js'
import { config } from './config.js'
import type { Db, Sqlite } from './db/client.js'
import { sessionCookie } from './people/signed-in.js'
import { boardRoutes } from './routes/board.js'
import { boxRoutes } from './routes/box.js'
import { healthRoute } from './routes/health.js'
import { signInRoutes } from './routes/sign-in.js'
import { teamRoutes } from './routes/team.js'

type Parts = { sqlite: Sqlite; db: Db; live?: Live; appUrl?: string }

/** Builds the API. Kept apart from index.ts so tests can call it without starting a server. */
export function createApp({ sqlite, db, live = createLive(), appUrl = config.appUrl }: Parts) {
  const app = new Hono()
  const cookie = sessionCookie(appUrl.startsWith('https:'))

  // 64 KB is enough for hours of table events, and too small for a picture (BR-01).
  app.use('/api/*', bodyLimit({ maxSize: 64 * 1024 }))
  app.use('/api/*', async (c, next) => {
    // Whatever changes something must say that it is JSON. A form on a strange website can't, so it can't act in somebody's name.
    const onlyReads = c.req.method === 'GET' || c.req.method === 'HEAD'
    if (!onlyReads && !c.req.header('Content-Type')?.startsWith('application/json')) return c.json({ error: 'send_json' }, 415)
    c.header('Cache-Control', 'no-store') // names, phone numbers and tables stay out of every cache
    await next()
  })

  app.route('/', healthRoute(sqlite))
  app.route('/', signInRoutes({ db, cookie }))
  app.route('/', teamRoutes({ db, live, cookie }))
  app.route('/', boardRoutes({ db, live, cookie }))
  app.route('/', boxRoutes({ db, live }))

  app.notFound((c) => c.json({ error: 'not_found' }, 404))
  app.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: 'refused' }, error.status) // e.g. 413: the message is too big
    console.error(error)
    return c.json({ error: 'internal_error' }, 500)
  })

  return app
}
