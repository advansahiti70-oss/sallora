/**
 * Part of `npm run dev`: plays the Sallora Box of the practice café, because no real box is connected yet. Guests who
 * don't exist sit down, are served and leave, in real time, and the server's clock decides when they wait. Every start
 * begins a new evening; the people, and the history of earlier evenings, stay.
 */
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { config } from '../src/config.js'
import { isUpToDate, openDatabase } from '../src/db/client.js'
import { findPracticeCafe, giveKey, LEAVE_ALONE, openEvening, printLogins } from './cafe.js'
import { pretendToBeABox } from './pretend-box.js'

const { db, sqlite } = openDatabase()
if (!isUpToDate(sqlite) || findPracticeCafe(db) === undefined) {
  console.log('This database has no practice café, so nothing plays its box. npm run db:migrate adds one.')
  sqlite.close()
  process.exit(0)
}
const key = randomUUID()
giveKey(db, key)
openEvening(db)
sqlite.close()

const url = `http://${config.host}:${config.port}`
while (!(await fetch(`${url}/health`).catch(() => null))?.ok) await sleep(250)
await pretendToBeABox(url, key, LEAVE_ALONE)
printLogins(config.appUrl)
