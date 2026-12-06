/**
 * Flow 1 in docs/flow-1.md: a table waits, and a waiter answers. The first two tests are the two the hand-in asks for:
 * the most important rule (BR-09), and a signed-out request that is refused. The rest tries to break the flow.
 */
import { and, asc, eq } from 'drizzle-orm'
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { createApp } from '../src/app.js'
import { keepTime } from '../src/board/clock.js'
import type { Board } from '../src/board/contract.js'
import { migrateDatabase, openDatabase, type Db } from '../src/db/client.js'
import { alerts, boxes, diningTables, invites, subscriptions, tableEvents, users, venueMembers, venues } from '../src/db/schema.js'
import type { Me, NewLink, Refusal, Role, SettingsPage, Team } from '../src/people/contract.js'
import { hashToken } from '../src/tokens.js'
import { addPerson } from './people.js'

const KEY = 'the-box-key'
const EVENING = Date.parse('2026-12-04T19:00:00.000Z') // 20:00 in Prishtina
const MINUTE = 60_000

type Who = { cookie: string }
let db: Db
let app: ReturnType<typeof createApp>
let rrapi: { id: number }
let lipa: { id: number }
let team: Record<Role, ReturnType<typeof addPerson>>
let goran: ReturnType<typeof addPerson>

/** Kafe Rrapi: tables 4 and 7, its box, and one person in every role. Kafe Lipa next door has a table 4 and an owner. */
beforeEach(() => {
  mock.timers.enable({ apis: ['Date'], now: EVENING })
  const opened = openDatabase(':memory:')
  db = opened.db
  migrateDatabase(db)
  app = createApp(opened)

  rrapi = db.insert(venues).values({ name: 'Kafe Rrapi', city: 'Prishtina', country: 'XK' }).returning().get()
  db.insert(diningTables).values([{ venueId: rrapi.id, number: 4 }, { venueId: rrapi.id, number: 7 }]).run()
  db.insert(boxes).values({ venueId: rrapi.id, serial: 'SB-1', tokenHash: hashToken(KEY) }).run()
  team = {
    owner: addPerson(db, rrapi.id, 'owner', { name: 'Vjosa' }),
    manager: addPerson(db, rrapi.id, 'manager', { name: 'Dritan' }),
    waiter: addPerson(db, rrapi.id, 'waiter', { name: 'Ana' }),
    installer: addPerson(db, rrapi.id, 'installer', { name: 'Arben' }),
    support: addPerson(db, rrapi.id, 'support', { name: 'Sara' }),
  }

  lipa = db.insert(venues).values({ name: 'Kafe Lipa', city: 'Prishtina', country: 'XK' }).returning().get()
  db.insert(diningTables).values({ venueId: lipa.id, number: 4 }).run()
  goran = addPerson(db, lipa.id, 'owner', { name: 'Goran' })
})
afterEach(() => mock.timers.reset())

const request = (method: string, path: string, body?: unknown, who?: Who) =>
  app.request(path, {
    method,
    headers: { ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }), ...(who && { Cookie: who.cookie }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const read = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T
const errorOf = async (res: Response | Promise<Response>) => (await read<Refusal>(res)).error
const keepsCookie = (res: Response): Who => ({ cookie: res.headers.get('Set-Cookie')?.split(';')[0] ?? '' })

/** The Sallora Box sends what its camera saw, with its own key. After every message the server's clock runs too. */
async function fromBox(events: unknown[]) {
  const res = await app.request('/api/box/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ sentAt: new Date().toISOString(), events }),
  })
  assert.equal(res.status, 200)
}
/** The camera sees this right now. */
const boxSees = (table: number, what: 'seated' | 'needs_clearing' | 'free' | 'visit') => {
  const at = new Date().toISOString()
  return fromBox([what === 'visit' ? { kind: 'visit', table, at } : { kind: 'state', state: what, table, at }])
}
/** Time passes without a word from the box. */
const silence = (minutes: number) => mock.timers.setTime(Date.now() + minutes * MINUTE)
/** Time passes, and the box says that it is alive (a real one does so every few seconds). */
async function minutesLater(minutes: number) {
  silence(minutes)
  await fromBox([])
}

const tap = (table: number, what: string, who: Who = team.waiter) => request('POST', `/api/tables/${table}/taps`, { tap: what }, who)
async function table(number: number) {
  const board = await read<Board>(request('GET', '/api/board', undefined, team.manager))
  const found = board.tables.find((t) => t.number === number)
  assert.ok(found)
  return { state: found.state, minutes: (Date.parse(board.now) - Date.parse(found.since)) / MINUTE }
}

/** Minutes after 20:00. */
const minute = (date: Date | null) => (date === null ? null : (date.getTime() - EVENING) / MINUTE)
const alertsOf = () =>
  db
    .select({ alert: alerts, table: diningTables.number })
    .from(alerts)
    .innerJoin(diningTables, eq(diningTables.id, alerts.tableId))
    .orderBy(asc(alerts.id))
    .all()
    .map(({ alert, table }) => ({
      table,
      kind: alert.kind,
      opened: minute(alert.openedAt),
      escalated: minute(alert.escalatedAt),
      resolved: minute(alert.resolvedAt),
      resolution: alert.resolution,
    }))
const history = () =>
  db
    .select()
    .from(tableEvents)
    .orderBy(asc(tableEvents.id))
    .all()
    .map((e) => `${e.source}: ${e.kind === 'visit' ? 'visit' : e.state}`)
const settingsAt = (venueId: number) =>
  db
    .select({ waitingMinutes: venues.waitingThresholdMin, clearingMinutes: venues.clearingThresholdMin })
    .from(venues)
    .where(eq(venues.id, venueId))
    .get()
const changeSettings = (body: unknown, who: Who = team.owner) => request('PATCH', '/api/settings', body, who)

describe('Flow 1: a table waits, and a waiter answers', () => {
  test('BR-09, the most important rule: a table nobody visits for the waiting time turns Waiting and calls, until somebody answers', async () => {
    await boxSees(4, 'seated') // 20:00, step 3: guests sit down
    await minutesLater(4)
    assert.deepEqual(await table(4), { state: 'seated', minutes: 4 })
    assert.deepEqual(alertsOf(), [], 'not yet')

    await minutesLater(1) // 20:05, step 4: five minutes without a visit
    assert.deepEqual(await table(4), { state: 'waiting', minutes: 5 })
    assert.deepEqual(alertsOf(), [{ table: 4, kind: 'waiting', opened: 5, escalated: null, resolved: null, resolution: null }])

    silence(0.5) // 20:05:30, step 5: Ana taps On my way
    const res = await tap(4, 'on_my_way')
    assert.equal(res.status, 200)
    assert.equal((await read<Board>(res)).tables.find((t) => t.number === 4)?.state, 'seated', 'the answer is the new board')
    assert.deepEqual(await table(4), { state: 'seated', minutes: 0 })

    // Step 9: saved for the nightly report. How fast the table was answered, and how; never by whom (BR-06).
    assert.deepEqual(alertsOf(), [{ table: 4, kind: 'waiting', opened: 5, escalated: null, resolved: 5.5, resolution: 'tap' }])
    assert.deepEqual(history(), ['box: seated', 'clock: waiting', 'tap: visit', 'tap: seated'])
  })

  test('a signed-out request is refused with 401 and a clear message, and changes nothing', async () => {
    await boxSees(4, 'seated')
    await minutesLater(6) // table 4 waits
    const signedOutAgain = addPerson(db, rrapi.id, 'waiter', { name: 'Besa' })
    assert.equal((await request('POST', '/api/sign-out', {}, signedOutAgain)).status, 204)
    const before = { history: history(), alerts: alertsOf(), settings: settingsAt(rrapi.id), team: db.select().from(venueMembers).all() }

    const doors: [string, string, unknown?][] = [
      ['GET', '/api/board'],
      ['GET', '/api/board/live'],
      ['POST', '/api/tables/4/taps', { tap: 'on_my_way' }],
      ['GET', '/api/settings'],
      ['PATCH', '/api/settings', { waitingMinutes: 15 }],
      ['GET', '/api/team'],
      ['POST', '/api/team/links', { contact: '044 555 555', role: 'waiter' }],
      ['DELETE', `/api/team/people/${team.waiter.memberId}`],
    ]
    const nobody = [undefined, { cookie: 'sallora_session=made-up' }, signedOutAgain]
    for (const who of nobody) {
      for (const [method, path, body] of doors) {
        const res = await request(method, path, body, who)
        assert.equal(res.status, 401, `${method} ${path}`)
        assert.deepEqual(await res.json(), { error: 'signed_out', message: 'Sign in first.' })
      }
    }
    assert.deepEqual({ history: history(), alerts: alertsOf(), settings: settingsAt(rrapi.id), team: db.select().from(venueMembers).all() }, before)
    assert.equal((await table(4)).state, 'waiting', 'nobody answered it')
  })

  test('BR-09: the waiting time is the one the venue chose', async () => {
    assert.equal((await changeSettings({ waitingMinutes: 3 })).status, 200)
    await boxSees(4, 'seated')
    await minutesLater(2)
    assert.equal((await table(4)).state, 'seated')
    await minutesLater(1)
    assert.equal((await table(4)).state, 'waiting')
  })
})

describe('step 0: the waiting time and the clearing time (BR-09, BR-10)', () => {
  test('the owner and the manager set them; a waiter, the installer and Sallora support may not (403)', async () => {
    assert.deepEqual(await read<SettingsPage>(request('GET', '/api/settings', undefined, team.owner)), {
      settings: { waitingMinutes: 5, clearingMinutes: 3 },
      limits: { waitingMinutes: { min: 2, max: 15 }, clearingMinutes: { min: 1, max: 10 } },
    } satisfies SettingsPage)
    assert.equal((await changeSettings({ waitingMinutes: 7 }, team.owner)).status, 200)
    assert.deepEqual((await read<SettingsPage>(changeSettings({ clearingMinutes: 4 }, team.manager))).settings, { waitingMinutes: 7, clearingMinutes: 4 })

    for (const who of [team.waiter, team.installer, team.support]) {
      for (const res of [await request('GET', '/api/settings', undefined, who), await changeSettings({ waitingMinutes: 15 }, who)]) {
        assert.equal(res.status, 403, who.name)
        assert.deepEqual(await res.json(), { error: 'not_allowed', message: 'Your role at this venue may not do this.' })
      }
    }
    assert.deepEqual(settingsAt(rrapi.id), { waitingMinutes: 7, clearingMinutes: 4 })
  })

  test('a value outside its range, or not a whole number, is refused with 400, and nothing changes', async () => {
    const tries = [
      { waitingMinutes: 20 },
      { waitingMinutes: 1 },
      { waitingMinutes: 4.5 },
      { waitingMinutes: '6' },
      { waitingMinutes: null },
      { clearingMinutes: 11 },
      { waitingMinutes: 6, clearingMinutes: 0 },
    ]
    for (const body of tries) assert.equal(await errorOf(changeSettings(body)), 'out_of_range', JSON.stringify(body))

    const res = await changeSettings({ waitingMinutes: 20 })
    assert.equal(res.status, 400)
    assert.deepEqual(await res.json(), {
      error: 'out_of_range',
      field: 'waitingMinutes',
      min: 2,
      max: 15,
      message: 'waitingMinutes is a whole number from 2 to 15.',
    })
    assert.equal(await errorOf(changeSettings({ somethingElse: 3 })), 'nothing_to_change')
    assert.deepEqual(settingsAt(rrapi.id), { waitingMinutes: 5, clearingMinutes: 3 }, 'one wrong value, and nothing changes')
  })

  test('they are always the settings of your own venue, whatever the request says', async () => {
    await changeSettings({ waitingMinutes: 9, venueId: lipa.id, id: lipa.id })
    assert.deepEqual(settingsAt(rrapi.id), { waitingMinutes: 9, clearingMinutes: 3 })
    assert.deepEqual(settingsAt(lipa.id), { waitingMinutes: 5, clearingMinutes: 3 })
    assert.deepEqual((await read<SettingsPage>(request('GET', '/api/settings', undefined, goran))).settings, { waitingMinutes: 5, clearingMinutes: 3 })
  })

  test('BR-09: a shorter waiting time counts at once', async () => {
    await boxSees(4, 'seated')
    await minutesLater(3)
    assert.equal((await table(4)).state, 'seated')
    await changeSettings({ waitingMinutes: 2 })
    assert.deepEqual(await table(4), { state: 'waiting', minutes: 3 })
  })
})

describe('steps 4 to 8: who is called, and when (BR-10, BR-12, BR-13, BR-23)', () => {
  test('BR-10: cups that stand for the clearing time call for somebody, and Cleared answers', async () => {
    await boxSees(4, 'seated')
    await minutesLater(2)
    await boxSees(4, 'needs_clearing') // 20:02, step 7: the guests are gone, their cups are not
    await minutesLater(2)
    assert.deepEqual(alertsOf(), [], 'the clearing time is 3 minutes')
    await minutesLater(1)
    assert.deepEqual(alertsOf(), [{ table: 4, kind: 'needs_clearing', opened: 5, escalated: null, resolved: null, resolution: null }])

    assert.equal((await tap(4, 'cleared')).status, 200) // step 8
    assert.deepEqual(await table(4), { state: 'free', minutes: 0 })
    assert.equal(alertsOf()[0]?.resolution, 'tap')
  })

  test('BR-12: an alert nobody answers for 2 minutes goes to the manager on duty as well', async () => {
    await boxSees(4, 'seated')
    await minutesLater(5)
    await minutesLater(1)
    assert.equal(alertsOf()[0]?.escalated, null)
    await minutesLater(1) // 20:07
    assert.equal(alertsOf()[0]?.escalated, 7)
    await boxSees(4, 'visit') // the camera sees a waiter at the table
    assert.deepEqual(alertsOf(), [{ table: 4, kind: 'waiting', opened: 5, escalated: 7, resolved: 7, resolution: 'seen' }])
    assert.equal((await table(4)).state, 'seated')
  })

  test('BR-12: a table calls at most once every 5 minutes', async () => {
    await changeSettings({ waitingMinutes: 2 })
    await boxSees(4, 'seated')
    await minutesLater(2) // 20:02: Waiting, the first alert
    await tap(4, 'served')
    await minutesLater(2) // 20:04: Waiting again, but the last alert was 2 minutes ago
    assert.equal((await table(4)).state, 'waiting')
    await minutesLater(2)
    assert.equal(alertsOf().length, 1)
    await minutesLater(1) // 20:07: five minutes after the first one
    assert.deepEqual(alertsOf().map(({ opened, resolution }) => [opened, resolution]), [[2, 'tap'], [7, null]])
  })

  test('BR-13: a table marked Reserved or Closed calls nobody', async () => {
    db.update(diningTables).set({ markedAs: 'reserved' }).where(and(eq(diningTables.venueId, rrapi.id), eq(diningTables.number, 7))).run()
    await boxSees(4, 'seated')
    await boxSees(7, 'seated')
    await minutesLater(6)
    assert.deepEqual(alertsOf().map((a) => a.table), [4])
  })

  test('BR-13, BR-23: while the box is silent nothing calls, open alerts end, and a tap has to wait (409)', async () => {
    await boxSees(4, 'seated')
    await minutesLater(5)
    silence(3) // 20:08: nothing from the box for 3 minutes
    keepTime(db, new Date()) // what the server does every second
    assert.deepEqual(alertsOf(), [{ table: 4, kind: 'waiting', opened: 5, escalated: null, resolved: 8, resolution: 'expired' }])
    assert.equal((await table(4)).state, 'offline')
    const res = await tap(4, 'on_my_way')
    assert.deepEqual([res.status, await errorOf(res)], [409, 'not_now'])
  })

  test('taps that make no sense right now are refused, with the reason', async () => {
    await boxSees(4, 'seated')
    const tries: [number, string, number, string][] = [
      [7, 'on_my_way', 409, 'not_now'], // nobody sits there
      [4, 'cleared', 409, 'not_now'], // the guests are still there
      [99, 'served', 404, 'unknown_table'],
      [4, 'fire_the_waiter', 400, 'unknown_tap'],
    ]
    for (const [number, what, status, error] of tries) {
      const res = await tap(number, what)
      assert.deepEqual([res.status, await errorOf(res)], [status, error], `${number} ${what}`)
    }
    assert.deepEqual(history(), ['box: seated'])
  })
})

describe('the front door: signing up (BR-18, BR-24, BR-25)', () => {
  const lirie = { venue: 'Kafe Lisi', city: 'Tetovë', country: 'MK', name: 'Lirie', contact: '070 555 111', password: 'kafe me qumësht', language: 'sq' }
  const signUp = (fields: object = {}) => request('POST', '/api/sign-up', { ...lirie, ...fields })

  test('a café owner starts a free pilot: the venue, her account, and she is signed in at once', async () => {
    const res = await signUp()
    assert.equal(res.status, 201)
    const her = keepsCookie(res)
    assert.deepEqual(await res.json(), {
      name: 'Lirie',
      role: 'owner',
      venue: 'Kafe Lisi',
      language: 'sq',
      canTap: true,
      canInvite: ['manager', 'waiter'],
      canChangeSettings: true,
    } satisfies Me)
    const board = await read<Board>(request('GET', '/api/board', undefined, her))
    assert.deepEqual([board.venue, board.tables], ['Kafe Lisi', []], 'her own venue, without tables until the box is installed')

    const venue = db.select().from(venues).where(eq(venues.name, 'Kafe Lisi')).get()
    assert.deepEqual([venue?.city, venue?.country, venue?.timezone], ['Tetovë', 'MK', 'Europe/Skopje'])
    assert.deepEqual(db.select({ status: subscriptions.status }).from(subscriptions).all(), [{ status: 'pilot' }])
    const account = db.select().from(users).where(eq(users.phone, '+38970555111')).get()
    assert.match(account?.passwordHash ?? '', /^scrypt\$/)
    assert.ok(!JSON.stringify(db.select().from(users).all()).includes('qumësht'), 'the password itself is stored nowhere')
  })

  test('every field is checked, and the answer says which one is wrong (400)', async () => {
    const tries: [object, string][] = [
      [{ venue: 'K' }, 'bad_venue'],
      [{ venue: undefined }, 'bad_venue'],
      [{ city: '' }, 'bad_city'],
      [{ country: 'AL' }, 'bad_country'],
      [{ name: '   ' }, 'bad_name'],
      [{ contact: 'Lirie' }, 'bad_contact'],
      [{ password: 'kafe' }, 'password_too_short'],
      [{ password: '070555111' }, 'password_too_easy'],
    ]
    for (const [fields, error] of tries) {
      const res = await signUp(fields)
      assert.deepEqual([res.status, await errorOf(res)], [400, error], error)
      assert.equal(res.headers.get('Set-Cookie'), null)
    }
    assert.equal(db.select().from(venues).all().length, 2, 'nothing was made')
  })

  test('one email address or phone number has one account: whoever has one is told to sign in (409)', async () => {
    assert.equal((await signUp()).status, 201)
    for (const contact of ['+389 70 555 111', 'ana@example.com']) {
      const res = await signUp({ venue: 'Kafe Lisi 2', contact })
      assert.deepEqual([res.status, await errorOf(res)], [409, 'already_registered'], contact)
    }
    assert.equal(db.select().from(venues).all().length, 3)
  })

  test('a new owner sees and changes only her own venue: the ids of another venue are not found (404)', async () => {
    const her = keepsCookie(await signUp())
    const { link } = await read<{ link: NewLink }>(request('POST', '/api/team/links', { contact: '044 999 999', role: 'waiter' }, team.owner))
    const rrapiLink = db.select().from(invites).get()
    const tries: [string, string, unknown, number, string][] = [
      ['POST', '/api/tables/4/taps', { tap: 'served' }, 404, 'unknown_table'],
      ['DELETE', `/api/team/people/${team.waiter.memberId}`, undefined, 404, 'not_in_team'],
      ['POST', `/api/team/people/${team.waiter.memberId}/links`, {}, 404, 'not_in_team'],
      ['DELETE', `/api/team/links/${rrapiLink?.id}`, undefined, 404, 'link_over'],
    ]
    for (const [method, path, body, status, error] of tries) {
      const res = await request(method, path, body, her)
      assert.deepEqual([res.status, await errorOf(res)], [status, error], `${method} ${path}`)
    }
    assert.deepEqual((await read<Team>(request('GET', '/api/team', undefined, her))).people.map((p) => p.name), ['Lirie'])
    assert.ok(db.select().from(venueMembers).where(eq(venueMembers.id, team.waiter.memberId)).get(), 'Ana is still in her team')
    assert.equal((await request('POST', '/api/invite/open', { token: link.token })).status, 200, 'the link of Kafe Rrapi still works')
  })
})

describe('the roles table (people/roles.ts)', () => {
  test('each role gets through the doors of its line, and hears 403 at the others', async () => {
    await boxSees(4, 'seated')
    const doors = [
      ['GET', '/api/board'],
      ['POST', '/api/tables/4/taps', { tap: 'served' }],
      ['GET', '/api/team'],
      ['GET', '/api/settings'],
      ['PATCH', '/api/settings', { waitingMinutes: 5 }],
    ] as const
    const expected: Record<Role, number[]> = {
      owner: [200, 200, 200, 200, 200],
      manager: [200, 200, 200, 200, 200],
      waiter: [200, 200, 403, 403, 403],
      installer: [403, 403, 403, 403, 403], // the board only while a setup window is open (Flow 1.3)
      support: [403, 403, 403, 403, 403],
    }
    for (const [role, statuses] of Object.entries(expected) as [Role, number[]][]) {
      const got = []
      for (const [method, path, body] of doors) got.push((await request(method, path, body, team[role])).status)
      assert.deepEqual(got, statuses, role)
      const me = await read<Me>(request('GET', '/api/me', undefined, team[role]))
      assert.deepEqual([me.canTap, me.canChangeSettings], [statuses[1] === 200, statuses[4] === 200], role)
    }
  })
})
