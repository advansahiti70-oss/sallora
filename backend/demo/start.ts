/**
 * `npm run demo`: the practice café in a database of its own, backend/data/demo.db, which starts empty every time.
 * For showing the board without touching sallora.db. `npm run dev` has the same café, in sallora.db.
 */
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { addPracticeCafe, giveKey, LEAVE_ALONE, printLogins } from './cafe.js'
import { pretendToBeABox } from './pretend-box.js'

// Before anything reads the settings: the practice database is never the real one.
process.env.DATABASE_FILE = 'data/demo.db'
const { config } = await import('../src/config.js')
const { migrateDatabase, openDatabase } = await import('../src/db/client.js')
const { boxes, users, venues } = await import('../src/db/schema.js')
if (!config.databaseFile.endsWith('demo.db')) throw new Error(`This is not the practice database: ${config.databaseFile}`)

const key = randomUUID()
const { db, sqlite } = openDatabase()
migrateDatabase(db)
db.delete(venues).run() // everything in it goes with it
db.delete(boxes).run()
db.delete(users).run()
await addPracticeCafe(db)
giveKey(db, key)
sqlite.close()

await import('../src/index.js') // the real server
const url = `http://${config.host}:${config.port}`
while (!(await fetch(`${url}/health`).catch(() => null))?.ok) await sleep(100)
await pretendToBeABox(url, key, LEAVE_ALONE)
printLogins(config.appUrl)
