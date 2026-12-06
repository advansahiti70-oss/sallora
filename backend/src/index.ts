import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { keepTime } from './board/clock.js'
import { createLive } from './board/live.js'
import { config } from './config.js'
import { isUpToDate, openDatabase } from './db/client.js'

const { sqlite, db } = openDatabase()
const live = createLive()
const app = createApp({ sqlite, db, live })

/** The server's clock (BR-09, BR-12): every second, tables that nobody visited turn Waiting, and alerts open. */
function tick() {
  try {
    for (const venueId of keepTime(db, new Date())) live.changed(venueId)
  } catch (error) {
    console.error('The clock stumbled, and tries again in a second', error)
  }
}

let clock: ReturnType<typeof setInterval> | undefined
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`Sallora API: http://localhost:${info.port}  ·  health check: http://localhost:${info.port}/health`)
  if (!isUpToDate(sqlite)) {
    console.warn('The database is not up to date, so signing in and the board will not work. Run: npm run db:migrate')
    return
  }
  clock = setInterval(tick, 1000)
})

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Stop the other app, or set API_PORT in backend/.env.`)
    process.exit(1)
  }
  throw error
})

// Close the database cleanly on Ctrl+C, and when `tsx watch` restarts the server.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    clearInterval(clock)
    server.close()
    sqlite.close()
    process.exit(0)
  })
}
