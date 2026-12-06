import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { createApp } from '../src/app.js'
import { migrateDatabase, openDatabase } from '../src/db/client.js'
import type { HealthResponse } from '../src/routes/health.js'

describe('GET /health', () => {
  test('answers 200 with the tables once every migration has run', async () => {
    const { sqlite, db } = openDatabase(':memory:')
    migrateDatabase(db)

    const res = await createApp({ sqlite, db }).request('/health')
    const body = (await res.json()) as HealthResponse

    assert.equal(res.status, 200)
    assert.equal(body.status, 'ok')
    assert.equal(body.database.status, 'ok')
    if (body.database.status === 'ok') {
      assert.equal(body.database.migrations, 3)
      assert.equal(body.database.tables.length, 24)
      assert.ok(body.database.tables.includes('dining_tables'))
    }
  })

  test('answers 503 and says what to run when the database has no tables yet', async () => {
    const { sqlite, db } = openDatabase(':memory:')

    const res = await createApp({ sqlite, db }).request('/health')
    const body = (await res.json()) as HealthResponse

    assert.equal(res.status, 503)
    assert.deepEqual(body.database, { status: 'not_migrated', hint: 'Run: npm run db:migrate' })
  })

  test('answers 503 also when somebody updated the code and forgot the newest migration', async () => {
    const { sqlite, db } = openDatabase(':memory:')
    migrateDatabase(db)
    sqlite.exec('delete from __drizzle_migrations where created_at = (select max(created_at) from __drizzle_migrations)')

    const res = await createApp({ sqlite, db }).request('/health')
    assert.equal(res.status, 503)
  })

  test('a path that does not exist is a JSON 404, and under /api it is closed like every other door', async () => {
    const { sqlite, db } = openDatabase(':memory:')
    migrateDatabase(db)
    const app = createApp({ sqlite, db })
    const res = await app.request('/nothing-here')
    assert.equal(res.status, 404)
    assert.equal(((await res.json()) as { error: string }).error, 'not_found')
    assert.equal((await app.request('/api/nothing-here')).status, 401, 'signed out, nobody even learns which doors exist')
  })
})
