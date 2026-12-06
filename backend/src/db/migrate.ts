/**
 * The first half of `npm run db:migrate`: creates backend/data/sallora.db if needed, applies the migrations in
 * backend/drizzle/, then prints the tables so you can see what is in the database. The second half is demo/seed.ts.
 */
import { relative, resolve, sep } from 'node:path'
import { backendRoot, config } from '../config.js'
import { countMigrations, listMigrations, listTables, migrateDatabase, openDatabase } from './client.js'

const { db, sqlite } = openDatabase()
const before = countMigrations(sqlite)
migrateDatabase(db)
const after = countMigrations(sqlite)

const migrations = listMigrations()
const tables = listTables(sqlite)
const columnCount = sqlite.prepare('select count(*) from pragma_table_info(?)').pluck()
const repoRoot = resolve(backendRoot, '..')

console.log(`\nDatabase: ${relative(repoRoot, config.databaseFile).split(sep).join('/')}`)
console.log(
  after > before
    ? `Applied ${after - before} new migration(s): ${migrations.slice(before).join(', ')}`
    : `Up to date: ${after} migration(s) already applied (${migrations.join(', ')})`,
)
console.log(`\n${tables.length} tables:`)
for (const table of tables) console.log(`  ${table.padEnd(20)} ${columnCount.get(table)} columns`)
console.log() // the practice café (demo/seed.ts) comes next, in development

sqlite.close()
