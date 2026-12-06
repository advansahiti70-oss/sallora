/**
 * `npm run db:seed`, also the last part of `npm run db:migrate`: adds the practice café with one test login for every
 * role, so the flow in docs/flow-1.md can be tried right after cloning. It does nothing where Sallora runs online.
 */
import { config } from '../src/config.js'
import { isUpToDate, openDatabase } from '../src/db/client.js'
import { addPracticeCafe, CAFE, PASSWORD, PEOPLE } from './cafe.js'

// Online (https) there are real cafés, and test logins with a password everybody knows must never be there.
if (config.appUrl.startsWith('https:')) {
  console.log('Sallora runs online here (APP_URL is https), so no practice café is added.\n')
  process.exit(0)
}

const { db, sqlite } = openDatabase()
if (!isUpToDate(sqlite)) {
  console.error('\nThe database is not up to date. Run: npm run db:migrate\n')
  process.exit(1)
}
const added = await addPracticeCafe(db)
sqlite.close()

console.log(`${added ? 'Added the practice café' : 'The practice café is there already'}: ${CAFE.name}, ${CAFE.city}. Test logins:`)
for (const { role, email } of PEOPLE) console.log(`  ${role.padEnd(10)} ${email.padEnd(22)} ${PASSWORD}`)
console.log('\nNext: npm run dev, then open http://localhost:5173/board\n')
