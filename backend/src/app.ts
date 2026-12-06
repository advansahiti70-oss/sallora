import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { createLive, type Live } from './board/live.js'
import { config } from './config.js'
import type { Db, Sqlite } from './db/client.js'
import { closedByDefault, sessionCookie } from './people/signed-in.js'
import { boardRoutes } from './routes/board.js'
import { boxRoutes } from './routes/box.js'
import { healthRoute } from './routes/health.js'
import { settingsRoutes } from './routes/settings.js'
import { signInRoutes } from './routes/sign-in.js'
import { teamRoutes } from './routes/team.js'

/**
 * The only doors under /api that open without signing in. Here people say who they are (sign up, sign in, invite
 * links), or the Sallora Box shows its own key. Every other door is closed by default, also one added tomorrow.
 */
export const OPEN_DOORS = [
  'POST /api/sign-up',
  'POST /api/sign-in',
  'POST /api/sign-out',
  'GET /api/me',
  'POST /api/invite/open',
  'POST /api/invite/accept',
  'POST /api/box/events',
] as const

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
    if (!onlyReads && !c.req.header('Content-Type')?.startsWith('application/json')) {
      return c.json({ error: 'send_json', message: 'Send JSON, with Content-Type: application/json.' }, 415)
    }
    c.header('Cache-Control', 'no-store') // names, phone numbers and tables stay out of every cache
    await next()
  })
  // The lock: signed out, only the open doors. Each closed door then says which roles may use it (people/roles.ts).
  app.use('/api/*', closedByDefault(db, cookie, OPEN_DOORS))

  app.route('/', healthRoute(sqlite))
  app.route('/', signInRoutes({ db, cookie }))
  app.route('/', teamRoutes({ db, live }))
  app.route('/', boardRoutes({ db, live, cookie }))
  app.route('/', settingsRoutes({ db, live }))
  app.route('/', boxRoutes({ db, live }))

  app.notFound((c) => c.json({ error: 'not_found', message: 'There is no such door.' }, 404))
  app.onError((error, c) => {
    // e.g. 413: the message is too big
    if (error instanceof HTTPException) return c.json({ error: 'refused', message: error.message || 'Refused.' }, error.status)
    console.error(error)
    return c.json({ error: 'internal_error', message: 'Something went wrong on our side.' }, 500)
  })

  return app
}
