/**
 * `npm run demo`: the live table board with a practice café, because no real Sallora Box is connected yet.
 * It uses its own database file, backend/data/demo.db, and starts the same evening again every time.
 */
import { randomUUID } from 'node:crypto'
import { openCafe, PASSWORD, PEOPLE } from './cafe.js'
import { pretendToBeABox } from './pretend-box.js'

// Before anything reads the settings: the practice café never touches the real database.
process.env.DATABASE_FILE = 'data/demo.db'
const { config } = await import('../src/config.js')
const { migrateDatabase, openDatabase } = await import('../src/db/client.js')
if (!config.databaseFile.endsWith('demo.db')) throw new Error(`This is not the practice database: ${config.databaseFile}`)

const key = randomUUID()
const { db, sqlite } = openDatabase()
migrateDatabase(db)
await openCafe(db, key)
sqlite.close()

await import('../src/index.js') // the real server
const url = `http://${config.host}:${config.port}`
while (!(await fetch(`${url}/health`).catch(() => null))?.ok) await new Promise((resolve) => setTimeout(resolve, 100))
await pretendToBeABox(url, key, [16]) // table 16 is reserved

console.log(`\nThe practice café is open: ${config.appUrl}/board`)
console.log('Sign in as one of these people. The password is the same for all of them.')
for (const { role, name, email } of PEOPLE) console.log(`  ${role.padEnd(7)} ${name.padEnd(6)} ${email.padEnd(20)} ${PASSWORD}`)
console.log()
