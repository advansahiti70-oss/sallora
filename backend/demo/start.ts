/**
 * `npm run demo`: the live table board with a practice café, because no real Sallora Box is connected yet.
 * It uses its own database file, backend/data/demo.db, and starts the same evening again every time.
 */
import { randomUUID } from 'node:crypto'
import { openCafe } from './cafe.js'
import { pretendToBeABox } from './pretend-box.js'

// Before anything reads the settings: the practice café never touches the real database.
process.env.DATABASE_FILE = 'data/demo.db'
const { config } = await import('../src/config.js')
const { migrateDatabase, openDatabase } = await import('../src/db/client.js')
if (!config.databaseFile.endsWith('demo.db')) throw new Error(`This is not the practice database: ${config.databaseFile}`)

const key = randomUUID()
const { db, sqlite } = openDatabase()
migrateDatabase(db)
openCafe(db, key)
sqlite.close()

await import('../src/index.js') // the real server
const url = `http://${config.host}:${config.port}`
while (!(await fetch(`${url}/health`).catch(() => null))?.ok) await new Promise((resolve) => setTimeout(resolve, 100))
await pretendToBeABox(url, key, [16]) // table 16 is reserved

console.log('\nThe practice café is open: http://localhost:5173/board\n')
