import { serve } from '@hono/node-server'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { createApp } from '../src/app.js'
import type { Board, BoxAnswer, BoxEvent } from '../src/board/contract.js'
import { createLive, type Live } from '../src/board/live.js'
import { migrateDatabase, openDatabase, type Db } from '../src/db/client.js'
import { boxes, diningTables, sections, tableEvents, venues } from '../src/db/schema.js'
import { hashToken } from '../src/tokens.js'
import { addPerson } from './people.js'

const KEY = 'the-box-key'
const EVENING = Date.parse('2026-12-04T20:00:00.000Z')
const MINUTE = 60_000

let app: ReturnType<typeof createApp>
let db: Db
let live: Live
let ana: { cookie: string }

/** A café with tables 4 and 7, its box, and Ana who serves there, at 20:00. */
beforeEach(() => {
  mock.timers.enable({ apis: ['Date'], now: EVENING })
  const opened = openDatabase(':memory:')
  db = opened.db
  migrateDatabase(db)
  live = createLive()
  app = createApp({ ...opened, live })

  const venue = db.insert(venues).values({ name: 'Test café', city: 'Prishtina', country: 'XK' }).returning().get()
  const terrace = db.insert(sections).values({ venueId: venue.id, name: 'Terrace' }).returning().get()
  db.insert(diningTables)
    .values([
      { venueId: venue.id, number: 7, sectionId: terrace.id },
      { venueId: venue.id, number: 4 },
    ])
    .run()
  db.insert(boxes).values({ venueId: venue.id, serial: 'SB-1', tokenHash: hashToken(KEY) }).run()
  ana = addPerson(db, venue.id, 'waiter', { name: 'Ana' })
})
afterEach(() => mock.timers.reset())

const at = (minutesAfterEight: number) => new Date(EVENING + minutesAfterEight * MINUTE).toISOString()

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
const fromBox = (events: unknown[], { key = KEY, sentAt = new Date().toISOString() } = {}) =>
  post('/api/box/events', { sentAt, events }, { Authorization: `Bearer ${key}` })
const tap = (table: number, what: string) => post(`/api/tables/${table}/taps`, { tap: what }, { Cookie: ana.cookie })
const readBoard = async () => (await (await app.request('/api/board', { headers: { Cookie: ana.cookie } })).json()) as Board

/** Time passes without a word from the box. */
const silence = (minutes: number) => mock.timers.setTime(Date.now() + minutes * MINUTE)
/** Time passes, and the box keeps saying that it is alive. */
async function minutesLater(minutes: number) {
  silence(minutes)
  await fromBox([])
}

/** The box says that something happens right now. It never says Waiting: that is the server's clock (BR-09). */
async function boxSees(table: number, what: BoxEvent['kind'] | 'seated' | 'needs_clearing' | 'free') {
  const now = new Date().toISOString()
  const res = await fromBox([what === 'visit' ? { kind: 'visit', table, at: now } : { kind: 'state', state: what, table, at: now }])
  assert.equal(res.status, 200)
  return (await res.json()) as BoxAnswer
}

async function table(number: number) {
  const board = await readBoard()
  const found = board.tables.find((t) => t.number === number)
  assert.ok(found)
  return { state: found.state, minutes: (Date.parse(board.now) - Date.parse(found.since)) / MINUTE }
}
const history = () =>
  db
    .select()
    .from(tableEvents)
    .all()
    .map((e) => `${e.source}: ${e.kind === 'visit' ? 'visit' : e.state}`)

describe('the board follows the box', () => {
  test('shows every table in order, with its section', async () => {
    await fromBox([])
    const board = await readBoard()
    assert.equal(board.venue, 'Test café')
    assert.deepEqual(
      board.tables.map((t) => [t.number, t.section, t.state]),
      [
        [4, null, 'free'],
        [7, 'Terrace', 'free'],
      ],
    )
  })

  test('Flow 2.1: when guests sit down, the timer starts at 00:00', async () => {
    await boxSees(4, 'seated')
    assert.deepEqual(await table(4), { state: 'seated', minutes: 0 })
  })

  test('BR-09: a table nobody visited for 5 minutes waits, and keeps counting from the last visit', async () => {
    await boxSees(4, 'seated')
    await minutesLater(4)
    assert.equal((await table(4)).state, 'seated')
    await minutesLater(1)
    await minutesLater(1)
    assert.deepEqual(await table(4), { state: 'waiting', minutes: 6 })
    assert.deepEqual(history(), ['box: seated', 'clock: waiting'])
  })

  test('BR-09: the box still seeing the same guests does not end the waiting', async () => {
    await boxSees(4, 'seated')
    await minutesLater(6)
    await boxSees(4, 'seated')
    assert.deepEqual(await table(4), { state: 'waiting', minutes: 6 })
    assert.deepEqual(history(), ['box: seated', 'clock: waiting'])
  })

  test('BR-08: a visit ends the waiting and restarts the timer, and is in the history once', async () => {
    await boxSees(4, 'seated')
    await minutesLater(6)
    await minutesLater(1)
    const now = new Date().toISOString()
    await fromBox([
      { kind: 'visit', table: 4, at: now },
      { kind: 'state', state: 'seated', table: 4, at: now },
    ])
    await minutesLater(1)
    assert.deepEqual(await table(4), { state: 'seated', minutes: 1 })
    assert.deepEqual(history(), ['box: seated', 'clock: waiting', 'box: visit', 'box: seated'])
  })

  test('BR-08: a visit the box saw just before the waiting time counts, also when it arrives a moment later', async () => {
    await boxSees(4, 'seated')
    await minutesLater(5)
    assert.equal((await table(4)).state, 'waiting', 'the clock knows of no visit')
    await fromBox([{ kind: 'visit', table: 4, at: new Date(Date.now() - 10_000).toISOString() }])
    assert.equal((await table(4)).state, 'seated')
    assert.deepEqual(history(), ['box: seated', 'clock: waiting', 'box: visit', 'box: seated'])
  })

  test('BR-10: when the guests have gone, the timer counts how long the cups have been there', async () => {
    await boxSees(4, 'seated')
    await minutesLater(30)
    await boxSees(4, 'needs_clearing')
    await minutesLater(2)
    assert.deepEqual(await table(4), { state: 'needs_clearing', minutes: 2 })
  })

  test('news that arrives late goes into the history, but does not turn the board back', async () => {
    await minutesLater(10)
    await boxSees(4, 'needs_clearing')
    await fromBox([{ kind: 'state', state: 'seated', table: 4, at: at(2) }])
    assert.equal((await table(4)).state, 'needs_clearing')
    assert.deepEqual(history(), ['box: needs_clearing', 'box: seated'])
  })

  test('a message sent twice, because our answer got lost, counts once', async () => {
    const message = [
      { kind: 'state', state: 'seated', table: 4, at: at(0), people: 2 },
      { kind: 'visit', table: 4, at: at(1) },
    ]
    await minutesLater(8)
    await fromBox(message)
    await fromBox(message)
    assert.deepEqual(history(), ['box: seated', 'box: visit', 'clock: waiting'])
    assert.deepEqual(await table(4), { state: 'waiting', minutes: 7 })
  })

  test('a box whose clock is three hours slow still gives the right minutes', async () => {
    const wrong = (time: string) => new Date(Date.parse(time) - 180 * MINUTE).toISOString()
    await minutesLater(4)
    await fromBox([{ kind: 'state', state: 'seated', table: 4, at: wrong(at(1)) }], { sentAt: wrong(at(4)) })
    assert.deepEqual(await table(4), { state: 'seated', minutes: 3 })
  })

  test('a table the app does not know is reported back, and the others still count', async () => {
    const res = await fromBox([
      { kind: 'state', state: 'seated', table: 99, at: at(0) },
      { kind: 'state', state: 'seated', table: 4, at: at(0) },
    ])
    assert.deepEqual(((await res.json()) as BoxAnswer).unknownTables, [99])
    assert.equal((await table(4)).state, 'seated')
  })

  test('BR-23: after 2 silent minutes every table is offline, until the box speaks again', async () => {
    await boxSees(4, 'seated')
    silence(2)
    assert.equal((await table(4)).state, 'seated')
    silence(1)
    assert.deepEqual(await table(4), { state: 'offline', minutes: 3 })
    assert.equal((await table(7)).state, 'offline')
    await fromBox([]) // only "I am alive"
    assert.deepEqual(await table(4), { state: 'seated', minutes: 3 })
  })
})

describe('the door for the box', () => {
  const seated = { kind: 'state', state: 'seated', table: 4, at: at(0) }

  test('opens only with the key of a box that is installed in a venue', async () => {
    assert.equal((await post('/api/box/events', { sentAt: at(0), events: [seated] })).status, 401)
    assert.equal((await fromBox([seated], { key: 'wrong' })).status, 401)
    db.insert(boxes).values({ serial: 'SB-2', tokenHash: hashToken('in-stock') }).run()
    assert.equal((await fromBox([seated], { key: 'in-stock' })).status, 403)
    assert.deepEqual(history(), [])
  })

  test('BR-01: takes the table, the state, the time and the number of people, and nothing else', async () => {
    const refused: [string, unknown][] = [
      ['a picture', { ...seated, picture: 'data:image/jpeg;base64,AAAA' }],
      ['who it was', { ...seated, person: 'Ana' }],
      ['an unknown state', { ...seated, state: 'angry' }],
      ['Waiting, which is up to the server (BR-09)', { ...seated, state: 'waiting' }],
      ['Offline, which is up to the server (BR-23)', { ...seated, state: 'offline' }],
      ['a visit with a state', { ...seated, kind: 'visit' }],
      ['no time', { kind: 'visit', table: 4 }],
      ['half a person', { ...seated, people: 0.5 }],
      ['no event at all', null],
    ]
    for (const [what, event] of refused) {
      assert.equal((await fromBox([seated, event])).status, 400, what)
    }
    assert.deepEqual(history(), [], 'one bad event refuses the whole message')
    assert.equal((await fromBox([{ ...seated, people: 3 }])).status, 200)
  })

  test('BR-01: is too small for a picture', async () => {
    const res = await post('/api/box/events', { sentAt: at(0), events: [], extra: 'x'.repeat(70_000) }, { Authorization: `Bearer ${KEY}` })
    assert.equal(res.status, 413)
  })
})

describe('taps on the board', () => {
  test('Flow 2.4: "On my way" ends the waiting for everyone, and the box hears about it', async () => {
    await boxSees(4, 'seated')
    await minutesLater(6)
    const res = await tap(4, 'on_my_way')
    const board = (await res.json()) as Board
    assert.equal(board.tables[0]?.state, 'seated')
    assert.deepEqual(await table(4), { state: 'seated', minutes: 0 })
    assert.deepEqual(history(), ['box: seated', 'clock: waiting', 'tap: visit', 'tap: seated'])

    const answer = (await (await fromBox([])).json()) as BoxAnswer
    assert.deepEqual(answer.tables[0], { number: 4, state: 'seated', lastVisitAt: at(6) })
  })

  test('the box, which still sees the same guests after a tap, does not undo it', async () => {
    await boxSees(4, 'seated')
    await minutesLater(5)
    await tap(4, 'served')
    await boxSees(4, 'seated')
    await minutesLater(1)
    assert.deepEqual(await table(4), { state: 'seated', minutes: 1 })
  })

  test('BR-08: "Served" restarts the timer of a seated table', async () => {
    await boxSees(4, 'seated')
    await minutesLater(3)
    assert.equal((await tap(4, 'served')).status, 200)
    await minutesLater(1)
    assert.deepEqual(await table(4), { state: 'seated', minutes: 1 })
  })

  test('Flow 2.7: "Cleared" frees the table, also when a colleague was faster', async () => {
    await boxSees(4, 'seated')
    await minutesLater(20)
    await boxSees(4, 'needs_clearing')
    assert.equal((await tap(4, 'cleared')).status, 200)
    assert.equal((await tap(4, 'cleared')).status, 200)
    assert.equal((await table(4)).state, 'free')
    assert.deepEqual(history(), ['box: seated', 'clock: waiting', 'box: needs_clearing', 'tap: free'])
  })

  test('refuses a tap that makes no sense right now', async () => {
    await fromBox([])
    assert.equal((await tap(4, 'on_my_way')).status, 409, 'nobody sits there')
    await boxSees(4, 'seated')
    assert.equal((await tap(4, 'cleared')).status, 409, 'guests are still there')
    assert.equal((await tap(99, 'served')).status, 404)
    assert.equal((await tap(4, 'fire_the_waiter')).status, 400)
    silence(3)
    assert.equal((await tap(4, 'served')).status, 409, 'BR-23: the box is silent')
  })

  test('refuses a tap sent by a form on another website', async () => {
    await boxSees(4, 'seated')
    const headers = { 'Content-Type': 'text/plain', Cookie: ana.cookie }
    const res = await app.request('/api/tables/4/taps', { method: 'POST', headers, body: '{"tap":"served"}' })
    assert.equal(res.status, 415)
  })
})

describe('live updates', () => {
  /** Opens a board and reads the messages it gets. */
  async function openBoard() {
    const res = await app.request('/api/board/live', { headers: { Cookie: ana.cookie } })
    assert.equal(res.headers.get('Content-Type'), 'text/event-stream')
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
    let text = ''
    return {
      async next(): Promise<Board> {
        while (!text.includes('\n\n')) text += (await reader.read()).value ?? ''
        const end = text.indexOf('\n\n')
        const message = text.slice(0, end)
        text = text.slice(end + 2)
        return JSON.parse(message.split('\n').find((line) => line.startsWith('data: '))!.slice(6)) as Board
      },
      close: () => reader.cancel(),
    }
  }

  test('an open board gets everything at once, and again at every change by the box, the clock or a colleague', async () => {
    await boxSees(4, 'seated')
    const [anas, besas] = [await openBoard(), await openBoard()]
    assert.equal((await anas.next()).tables[0]?.state, 'seated')
    assert.equal((await besas.next()).tables[0]?.state, 'seated')

    await minutesLater(2) // nothing changes, so nothing is sent
    await minutesLater(2)
    await minutesLater(1) // the clock: Waiting
    assert.equal((await anas.next()).tables[0]?.state, 'waiting')
    assert.equal((await besas.next()).tables[0]?.state, 'waiting')

    await tap(4, 'on_my_way')
    assert.equal((await anas.next()).tables[0]?.state, 'seated')
    assert.equal((await besas.next()).tables[0]?.state, 'seated')

    assert.equal(live.open, 2)
    await anas.close()
    await besas.close()
    assert.equal(live.open, 0, 'closed boards are forgotten')
  })

  test('a phone that drops its connection is forgotten', async () => {
    const server = serve({ fetch: app.fetch, port: 0, hostname: 'localhost' })
    await once(server, 'listening')
    const phone = new AbortController()
    const url = `http://localhost:${(server.address() as AddressInfo).port}/api/board/live`
    const res = await fetch(url, { signal: phone.signal, headers: { Cookie: ana.cookie } })
    await res.body!.getReader().read()
    assert.equal(live.open, 1)

    phone.abort()
    for (let i = 0; i < 100 && live.open > 0; i++) await sleep(20)
    assert.equal(live.open, 0)
    server.close()
  })
})
