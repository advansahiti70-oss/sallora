import { eq } from 'drizzle-orm'
import assert from 'node:assert/strict'
import { afterEach, before, beforeEach, describe, mock, test } from 'node:test'
import { createApp, OPEN_DOORS } from '../src/app.js'
import type { Board } from '../src/board/contract.js'
import { migrateDatabase, openDatabase, type Db, type Sqlite } from '../src/db/client.js'
import { accessWindows, alerts, boxes, diningTables, invites, sessions, tableEvents, users, venueMembers, venues } from '../src/db/schema.js'
import { contactText, readContact } from '../src/people/contact.js'
import type { Invitation, Me, NewLink, Refusal, Role, Team } from '../src/people/contract.js'
import { createGuessLimit } from '../src/people/guesses.js'
import { makeInvite } from '../src/people/invites.js'
import { hashPassword, isPassword, whatIsWrongWith } from '../src/people/password.js'
import { addJob, addPerson } from './people.js'

const EVENING = Date.parse('2026-12-04T20:00:00.000Z')
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const PASSWORD = 'two macchiatos'

let passwordHash = ''
let sqlite: Sqlite
let db: Db
let app: ReturnType<typeof createApp>
let rrapi: { id: number; name: string }
let lipa: { id: number; name: string }

before(async () => {
  passwordHash = await hashPassword(PASSWORD, { N: 16, r: 8, p: 1 }) // cheap, because the tests check it very often
})

/** Two cafés, both with a table 4 where guests sit, at 20:00. */
beforeEach(() => {
  mock.timers.enable({ apis: ['Date'], now: EVENING })
  ;({ sqlite, db } = openDatabase(':memory:'))
  migrateDatabase(db)
  app = createApp({ sqlite, db })
  const open = (name: string) => {
    const venue = db.insert(venues).values({ name, city: 'Prishtina', country: 'XK' }).returning().get()
    const now = new Date()
    db.insert(diningTables).values({ venueId: venue.id, number: 4, state: 'seated', stateSince: now, lastVisitAt: now }).run()
    db.insert(boxes).values({ venueId: venue.id, serial: name, lastSeenAt: now }).run()
    return venue
  }
  rrapi = open('Kafe Rrapi')
  lipa = open('Kafe Lipa')
})
afterEach(() => mock.timers.reset())

const later = (milliseconds: number) => mock.timers.setTime(Date.now() + milliseconds)

type Who = { cookie: string }
const request = (method: string, path: string, body?: unknown, who?: Who) =>
  app.request(path, {
    method,
    headers: { ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }), ...(who && { Cookie: who.cookie }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const get = (path: string, who?: Who) => request('GET', path, undefined, who)
const post = (path: string, body: unknown, who?: Who) => request('POST', path, body, who)
const remove = (path: string, who?: Who) => request('DELETE', path, undefined, who)
const read = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T

/** The cookie a phone keeps after this answer. */
const keepsCookie = (res: Response): Who => ({ cookie: res.headers.get('Set-Cookie')?.split(';')[0] ?? '' })
const signIn = (contact: string, password = PASSWORD, more = {}) => post('/api/sign-in', { contact, password, ...more })
const isSignedIn = async (who: Who) => (await read<Me | null>(get('/api/me', who))) !== null
const errorOf = async (res: Response | Promise<Response>) => (await read<Refusal>(res)).error
/** A refusal, without the sentence for people who read the API: that one only has to be there. */
async function refusalOf(res: Response | Promise<Response>): Promise<Refusal> {
  const { message, ...refusal } = await read<Refusal & { message: string }>(res)
  assert.ok(typeof message === 'string' && message.length > 10, 'every refusal says in words what is wrong')
  return refusal as Refusal
}

const invite = async (by: Who, contact: string, role: Role) => (await read<{ link: NewLink }>(post('/api/team/links', { contact, role }, by))).link.token
const accept = (token: string, more = {}) => post('/api/invite/accept', { token, name: 'Besa', password: 'five espressos', language: 'mk', ...more })

describe('email addresses and phone numbers', () => {
  const known = (written: string) => {
    const contact = readContact(written)
    return contact && contactText(contact)
  }

  test('are found again however somebody types them', () => {
    const spellings = [
      '+383 44 123 456',
      '044 123 456',
      '044/123-456',
      '00383 44 123 456',
      '+383 (0)44 123 456',
      '+383 044123456',
      '38344123456',
      '‪+383 44 123 456‬', // copied from a phone's contacts
    ]
    for (const written of spellings) assert.equal(known(written), '+38344123456', written)
    assert.equal(known('070 123 456'), '+38970123456', 'a number from North Macedonia')
    assert.equal(known('+49 151 23456789'), '+4915123456789', 'any other country needs its code')
    assert.equal(known(' Ana@Example.COM '), 'ana@example.com')
  })

  test('anything else is neither', () => {
    const neither = ['', 'ana', 'ana@', 'ana@example', '@example.com', 'a b@example.com', '12345', '0151 23456789', '044 123 456 Ana', '044+123456', '+38344123456789012']
    for (const written of neither) assert.equal(known(written), null, written)
    assert.equal(readContact(undefined), null)
  })
})

describe('passwords', () => {
  test('are stored so that nobody can read them, and never twice the same', async () => {
    const stored = await hashPassword(PASSWORD)
    assert.match(stored, /^scrypt\$32768\$8\$3\$[\w-]{22}\$[\w-]{43}$/)
    assert.notEqual(await hashPassword(PASSWORD), stored)
    assert.equal(await isPassword(PASSWORD, stored), true)
    assert.equal(await isPassword('two macchiato', stored), false)
    assert.equal(await isPassword(PASSWORD, passwordHash), true, 'also one that was stored at another cost')
    assert.equal(await isPassword('', 'not a hash'), false)
  })

  test('"ë" is the same on every keyboard', async () => {
    assert.equal(await isPassword('kafëja ime', await hashPassword('kafëja ime')), true)
  })

  test('BR-25: at least 8 characters, and not what everybody tries first', () => {
    const ana = { email: null, phone: '+38344123456' } as const
    for (const short of ['', 'kafe123', undefined, 12345678]) assert.equal(whatIsWrongWith(short, ana), 'password_too_short')
    for (const easy of ['12345678', '87654321', '11111111', 'abababab', 'qwertyui', 'Password123!', 'sallora2026', '044123456', '+383 44 123 456']) {
      assert.equal(whatIsWrongWith(easy, ana), 'password_too_easy', easy)
    }
    assert.equal(whatIsWrongWith('ana@example.com', { email: 'ana@example.com', phone: null }), 'password_too_easy')
    for (const fine of [PASSWORD, 'Лозинка за Ана', 'rrapi-1974']) assert.equal(whatIsWrongWith(fine, ana), null, fine)
  })

  test('BR-26: after 5 wrong tries the waiting starts, and it gets longer up to 15 minutes', () => {
    const guesses = createGuessLimit()
    let now = EVENING
    for (let i = 1; i <= 5; i++) assert.equal(guesses.minutesToWait('ana', now), 0, `try ${i}`)
    for (const minutes of [1, 2, 4, 8, 15, 15]) {
      assert.equal(guesses.minutesToWait('ana', now), minutes)
      assert.equal(guesses.minutesToWait('besa', now), 0, 'nobody else has to wait')
      guesses.wasRight('besa')
      now += minutes * MINUTE
      assert.equal(guesses.minutesToWait('ana', now), 0, 'one try after the wait')
    }
    now += DAY + 15 * MINUTE
    for (let i = 1; i <= 5; i++) assert.equal(guesses.minutesToWait('ana', now), 0, 'a day later it starts anew')
  })
})

describe('signing in', () => {
  beforeEach(() => {
    addPerson(db, rrapi.id, 'waiter', { name: 'Ana', phone: '+38344123456', passwordHash })
  })

  test('with a phone number and a password, the phone gets a cookie that no script and no other website can use', async () => {
    const res = await signIn('044 123 456')
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { name: 'Ana', role: 'waiter', venue: 'Kafe Rrapi', language: 'sq', canTap: true, canInvite: [], canChangeSettings: false } satisfies Me)
    assert.match(res.headers.get('Set-Cookie') ?? '', /^sallora_session=[\da-f]{48}; Max-Age=\d+; Path=\/; HttpOnly; SameSite=Strict$/)
    assert.equal(await isSignedIn(keepsCookie(res)), true)
    assert.equal((await get('/api/board', keepsCookie(res))).status, 200)
  })

  test('once Sallora runs on https, the cookie never travels without encryption', async () => {
    app = createApp({ sqlite, db, appUrl: 'https://app.example.com' })
    assert.match((await signIn('044 123 456')).headers.get('Set-Cookie') ?? '', /; Secure/)
  })

  test('only a hash of the cookie is stored', async () => {
    const token = keepsCookie(await signIn('044 123 456')).cookie.split('=')[1]
    assert.ok(token)
    assert.ok(!JSON.stringify(db.select().from(sessions).all()).includes(token))
  })

  test('gives the same answer for a wrong password and for somebody who has no account', async () => {
    for (const res of [await signIn('044 123 456', 'wrong password'), await signIn('044 999 999'), await signIn('nobody@example.com')]) {
      assert.equal(res.status, 401)
      assert.deepEqual(await refusalOf(res), { error: 'wrong' })
      assert.equal(res.headers.get('Set-Cookie'), null)
    }
    assert.equal(await errorOf(signIn('Ana')), 'bad_contact')
  })

  test('BR-26: after 5 wrong passwords the right one has to wait too, also when all tries come at the same moment', async () => {
    const answers = await Promise.all(Array.from({ length: 8 }, () => signIn('044 123 456', 'wrong password')))
    assert.deepEqual(answers.map((res) => res.status).sort(), [401, 401, 401, 401, 401, 429, 429, 429])
    const res = await signIn('044 123 456')
    assert.equal(res.status, 429)
    assert.deepEqual(await refusalOf(res), { error: 'wait', minutes: 1 })
    later(MINUTE)
    assert.equal((await signIn('044 123 456')).status, 200)
    assert.equal((await signIn('044 123 456', 'wrong password')).status, 401, 'and then the counting starts anew')
  })

  test('an empty password is a slip of the finger, and nobody has to wait for it', async () => {
    for (let i = 0; i < 10; i++) assert.equal(await errorOf(signIn('044 123 456', '')), 'wrong')
    assert.equal((await signIn('044 123 456')).status, 200)
  })

  test('BR-26: whoever is signed in already does not notice that somebody is guessing', async () => {
    const ana = keepsCookie(await signIn('044 123 456'))
    for (let i = 0; i < 6; i++) await signIn('044 123 456', 'wrong password')
    assert.equal((await get('/api/board', ana)).status, 200)
  })

  test('BR-25: a phone that is used once a month stays signed in, and a forgotten one does not', async () => {
    const ana = keepsCookie(await signIn('044 123 456'))
    for (let month = 1; month <= 14; month++) {
      later(31 * DAY)
      assert.equal(await isSignedIn(ana), true, `month ${month}`)
    }
    later(61 * DAY)
    assert.equal(await isSignedIn(ana), false)
    assert.equal((await get('/api/board', ana)).status, 401)
  })

  test('BR-06: the database does not say who worked when', async () => {
    const ana = keepsCookie(await signIn('044 123 456'))
    const before = db.select().from(sessions).all()
    for (let day = 1; day <= 20; day++) {
      later(DAY)
      db.update(boxes).set({ lastSeenAt: new Date() }).run()
      assert.equal((await post('/api/tables/4/taps', { tap: 'served' }, ana)).status, 200)
    }
    assert.deepEqual(db.select().from(sessions).all(), before, '20 working days leave no trace')
    assert.deepEqual(Object.keys(before[0] ?? {}), ['id', 'memberId', 'tokenHash', 'expiresAt'])
    const events = db.select().from(tableEvents).all()
    assert.equal(events.filter((e) => e.source === 'tap' && e.kind === 'visit').length, 20)
    assert.deepEqual(Object.keys(events[0] ?? {}).sort(), ['id', 'kind', 'occurredAt', 'peopleCount', 'source', 'state', 'tableId', 'venueId'])
    // Every day the table waited (BR-09), and a tap answered the alert: how, and how fast, but never by whom.
    const answered = db.select().from(alerts).all()
    assert.deepEqual([answered.length, answered.every((a) => a.resolution === 'tap')], [20, true])
    assert.deepEqual(Object.keys(answered[0] ?? {}).sort(), ['escalatedAt', 'id', 'kind', 'openedAt', 'resolution', 'resolvedAt', 'tableId', 'venueId'])
  })

  test('signing out ends it on the server too, so a copied cookie is worth nothing', async () => {
    const ana = keepsCookie(await signIn('044 123 456'))
    const res = await post('/api/sign-out', {}, ana)
    assert.equal(res.status, 204)
    assert.match(res.headers.get('Set-Cookie') ?? '', /^sallora_session=; Max-Age=0/)
    assert.equal(await isSignedIn(ana), false)
  })

  test('when somebody else signs in on the same phone, the first person is signed out', async () => {
    const ana = keepsCookie(await signIn('044 123 456'))
    addPerson(db, rrapi.id, 'owner', { name: 'Vjosa', passwordHash })
    const vjosa = keepsCookie(await post('/api/sign-in', { contact: 'vjosa@example.com', password: PASSWORD }, ana))
    assert.equal(await isSignedIn(ana), false)
    assert.equal(await isSignedIn(vjosa), true)
  })

  test('somebody with two jobs says where they are, and sees only that venue', async () => {
    const [ana] = db.select().from(users).all()
    addJob(db, lipa.id, 'manager', ana!.id)
    const question = await signIn('044 123 456')
    assert.equal(question.status, 409)
    assert.deepEqual(await refusalOf(question), {
      error: 'which_venue',
      venues: [
        { id: rrapi.id, name: 'Kafe Rrapi' },
        { id: lipa.id, name: 'Kafe Lipa' },
      ],
    } satisfies Refusal)
    const res = await signIn('044 123 456', PASSWORD, { venue: lipa.id })
    assert.equal((await read<Board>(get('/api/board', keepsCookie(res)))).venue, 'Kafe Lipa')
    assert.equal((await read<Me>(res)).role, 'manager')
  })

  test('BR-15: the language somebody chooses on the board is the language of their account', async () => {
    const ana = keepsCookie(await signIn('044 123 456'))
    assert.equal((await read<Me>(request('PATCH', '/api/me', { language: 'mk' }, ana))).language, 'mk')
    assert.equal((await read<Me>(get('/api/me', ana))).language, 'mk')
    assert.equal((await request('PATCH', '/api/me', { language: 'de' }, ana)).status, 400)
  })

  test('a language somebody chooses while they sign in counts too, and otherwise their account keeps its own', async () => {
    assert.equal((await read<Me>(signIn('044 123 456', PASSWORD, { language: 'en' }))).language, 'en')
    assert.equal((await read<Me>(signIn('044 123 456'))).language, 'en')
    assert.equal((await signIn('044 123 456', 'wrong password', { language: 'mk' })).status, 401)
    assert.equal((await read<Me>(signIn('044 123 456'))).language, 'en', 'only with the right password')
  })
})

describe('who may do what (the roles table)', () => {
  test('every door of the API is closed until somebody signs in, except the ones where people and boxes say who they are', async () => {
    const open = ['POST /api/sign-up', 'POST /api/sign-in', 'POST /api/sign-out', 'GET /api/me', 'POST /api/invite/open', 'POST /api/invite/accept', 'POST /api/box/events']
    assert.deepEqual([...OPEN_DOORS].sort(), [...open].sort(), 'opening a door to everybody is a decision, made in this test too')
    const doors = new Set(app.routes.filter(({ method }) => method !== 'ALL').map(({ method, path }) => `${method} ${path}`))
    for (const door of open) assert.ok(doors.has(door), door)
    let closed = 0
    for (const door of doors) {
      const [method = '', path = ''] = door.split(' ')
      if (!path.startsWith('/api/') || open.includes(door)) continue
      const res = await request(method, path.replace(/:\w+(\{.*?\})?/g, '4'), method === 'GET' ? undefined : {})
      assert.equal(res.status, 401, door)
      assert.deepEqual(await refusalOf(res), { error: 'signed_out' }, door)
      closed++
    }
    assert.ok(closed >= 10, `${closed} closed doors`)
    assert.equal((await get('/api/a-door-nobody-has-made-yet')).status, 401, 'also one that comes tomorrow')
  })

  test('a form on another website can do nothing in the name of somebody who is signed in', async () => {
    const vjosa = addPerson(db, rrapi.id, 'owner')
    const person = addPerson(db, rrapi.id, 'waiter')
    const doors = [
      ['POST', '/api/sign-out'],
      ['POST', '/api/team/links'],
      ['DELETE', `/api/team/people/${person.memberId}`],
    ] as const
    for (const [method, path] of doors) {
      const headers = { Cookie: vjosa.cookie, 'Content-Type': 'text/plain' }
      assert.equal((await app.request(path, { method, headers, body: '{}' })).status, 415, path)
      assert.equal((await app.request(path, { method, headers: { Cookie: vjosa.cookie } })).status, 415, path)
    }
    assert.equal(await isSignedIn(vjosa), true)
    assert.equal(await isSignedIn(person), true)
  })

  test('owner, manager and waiter see the board and tap on it', async () => {
    for (const role of ['owner', 'manager', 'waiter'] as const) {
      const person = addPerson(db, rrapi.id, role)
      assert.equal((await get('/api/board', person)).status, 200, role)
      assert.equal((await post('/api/tables/4/taps', { tap: 'served' }, person)).status, 200, role)
    }
  })

  test('each venue stands alone: a tap on table 4 is a tap on your own table 4', async () => {
    const ana = addPerson(db, lipa.id, 'waiter')
    later(MINUTE)
    await post('/api/tables/4/taps', { tap: 'served' }, ana)
    assert.equal((await read<Board>(get('/api/board', ana))).venue, 'Kafe Lipa')
    assert.deepEqual(db.select({ venueId: tableEvents.venueId }).from(tableEvents).all(), [{ venueId: lipa.id }])
  })

  test('Flow 1.3: the installer sees the board only while the setup window is open, and never taps', async () => {
    const installer = addPerson(db, rrapi.id, 'installer')
    const sees = async () => (await get('/api/board', installer)).status
    const open = (venueId: number, kind: 'setup' | 'support', days: number) =>
      db.insert(accessWindows).values({ venueId, kind, startsAt: new Date(), endsAt: new Date(EVENING + days * DAY) }).returning().get()

    assert.equal(await sees(), 403, 'no window')
    open(lipa.id, 'setup', 1)
    open(rrapi.id, 'support', 1)
    assert.equal(await sees(), 403, 'another venue opened one, and here it is only a support pass')

    const window = open(rrapi.id, 'setup', 2)
    assert.equal(await sees(), 200)
    assert.equal((await post('/api/tables/4/taps', { tap: 'served' }, installer)).status, 403)
    later(2 * DAY)
    assert.equal(await sees(), 403, 'the time is over')
    later(-DAY)
    assert.equal(await sees(), 200)
    db.update(accessWindows).set({ closedAt: new Date() }).where(eq(accessWindows.id, window.id)).run()
    assert.equal(await sees(), 403, 'the owner closed it early')
  })

  test('Sallora support does not see the board', async () => {
    const support = addPerson(db, rrapi.id, 'support')
    assert.equal((await get('/api/board', support)).status, 403)
    assert.equal((await get('/api/board/live', support)).status, 403)
  })

  test('waiters, installers and support have no team page', async () => {
    for (const role of ['waiter', 'installer', 'support'] as const) {
      const person = addPerson(db, rrapi.id, role)
      assert.equal((await get('/api/team', person)).status, 403, role)
      assert.equal((await post('/api/team/links', { contact: '044 555 555', role: 'waiter' }, person)).status, 403, role)
    }
  })
})

describe('invite links (BR-24)', () => {
  let vjosa: ReturnType<typeof addPerson>
  let dritan: ReturnType<typeof addPerson>
  beforeEach(() => {
    vjosa = addPerson(db, rrapi.id, 'owner', { name: 'Vjosa' })
    dritan = addPerson(db, rrapi.id, 'manager', { name: 'Dritan' })
  })

  test('the owner invites managers and waiters, a manager only waiters, and nobody invites an owner', async () => {
    const tries: [Who, Role, number][] = [
      [vjosa, 'manager', 201],
      [vjosa, 'waiter', 201],
      [vjosa, 'owner', 403],
      [vjosa, 'installer', 403],
      [dritan, 'waiter', 201],
      [dritan, 'manager', 403],
      [dritan, 'owner', 403],
    ]
    for (const [i, [who, role, status]] of tries.entries()) {
      assert.equal((await post('/api/team/links', { contact: `04455500${i}`, role }, who)).status, status, `${i}: ${role}`)
    }
    assert.equal(await errorOf(post('/api/team/links', { contact: 'Besa', role: 'waiter' }, vjosa)), 'bad_contact')
  })

  test('Flow 1.8: whoever opens the link writes a name, chooses a password and is in the team', async () => {
    const token = await invite(dritan, '044 777 777', 'waiter')
    assert.deepEqual(await read<Invitation>(post('/api/invite/open', { token })), {
      venue: 'Kafe Rrapi',
      role: 'waiter',
      contact: '+38344777777',
      asks: 'name_and_password',
    } satisfies Invitation)
    assert.equal(await errorOf(accept(token, { name: '  ' })), 'bad_name')
    assert.equal(await errorOf(accept(token, { password: 'kafe' })), 'password_too_short')
    assert.equal(await errorOf(accept(token, { password: '044777777' })), 'password_too_easy')

    const res = await accept(token, { name: '  Besa  ' })
    const besa = keepsCookie(res)
    assert.deepEqual(await res.json(), { name: 'Besa', role: 'waiter', venue: 'Kafe Rrapi', language: 'mk', canTap: true, canInvite: [], canChangeSettings: false } satisfies Me)
    assert.equal((await get('/api/board', besa)).status, 200)
    assert.equal((await signIn('044 777 777', 'five espressos')).status, 200, 'from then on the number and the password are enough')
  })

  test('works once, for 7 days, and only a hash of it is stored', async () => {
    const used = await invite(vjosa, '044 777 777', 'waiter')
    assert.match(used, /^[\da-f]{48}$/, 'no - and no _, where a chat app could cut the link')
    assert.ok(!JSON.stringify(db.select().from(invites).all()).includes(used))
    assert.equal((await accept(used)).status, 200)
    assert.equal(await errorOf(accept(used)), 'link_over')

    const old = await invite(vjosa, '044 888 888', 'waiter')
    later(7 * DAY - 1000)
    assert.equal((await post('/api/invite/open', { token: old })).status, 200)
    later(1000)
    assert.equal((await post('/api/invite/open', { token: old })).status, 404)
    assert.equal(await errorOf(accept(old)), 'link_over')
    for (const token of ['', 'nonsense', undefined, 5]) assert.equal(await errorOf(post('/api/invite/open', { token })), 'link_over')
  })

  test('two people who use the same link at the same moment: one is in the team, the other is too late', async () => {
    const token = await invite(vjosa, '044 777 777', 'waiter')
    const answers = await Promise.all([accept(token, { name: 'Besa' }), accept(token, { name: 'Arben' })])
    assert.deepEqual(answers.map((res) => res.status).sort(), [200, 404])
    assert.equal((await read<Team>(get('/api/team', vjosa))).people.length, 3)
  })

  test('a newer link for the same person replaces the older one, and a link can be cancelled', async () => {
    const first = await invite(vjosa, '044 777 777', 'waiter')
    const second = await invite(vjosa, '+383 44 777 777', 'waiter')
    assert.equal((await post('/api/invite/open', { token: first })).status, 404)
    const [link] = (await read<Team>(get('/api/team', vjosa))).links
    assert.deepEqual(link, { id: link!.id, role: 'waiter', contact: '+38344777777', name: null, until: new Date(EVENING + 7 * DAY).toISOString() })
    assert.deepEqual((await read<Team>(remove(`/api/team/links/${link!.id}`, vjosa))).links, [])
    assert.equal(await errorOf(accept(second)), 'link_over')
  })

  test('a manager can neither see, cancel nor replace what the owner decided', async () => {
    const token = await invite(vjosa, '044 777 777', 'manager')
    const [link] = (await read<Team>(get('/api/team', vjosa))).links
    assert.deepEqual((await read<Team>(get('/api/team', dritan))).links, [])
    assert.equal(await errorOf(remove(`/api/team/links/${link!.id}`, dritan)), 'link_over')
    assert.equal(await errorOf(post('/api/team/links', { contact: '044 777 777', role: 'waiter' }, dritan)), 'already_in_team')
    assert.equal((await post('/api/invite/open', { token })).status, 200)
  })

  test('nobody can cancel a link of another venue', async () => {
    const token = await invite(addPerson(db, lipa.id, 'owner', { name: 'Goran' }), '070 777 777', 'waiter')
    const [link] = db.select().from(invites).all()
    const res = await remove(`/api/team/links/${link!.id}`, vjosa)
    assert.deepEqual([res.status, await errorOf(res)], [404, 'link_over'])
    assert.equal((await post('/api/invite/open', { token })).status, 200)
  })

  test('somebody with a job at another venue keeps their account: the link asks for the password they have', async () => {
    const besa = addPerson(db, lipa.id, 'waiter', { name: 'Besa', phone: '+38344777777', passwordHash })
    const token = await invite(vjosa, '044 777 777', 'waiter')
    assert.equal((await read<Invitation>(post('/api/invite/open', { token }))).asks, 'own_password')
    assert.equal(await errorOf(accept(token, { password: 'five espressos' })), 'wrong')
    const res = await accept(token, { password: PASSWORD, name: 'Somebody else' })
    const atRrapi = await read<Me>(res)
    assert.deepEqual([atRrapi.venue, atRrapi.name], ['Kafe Rrapi', 'Besa'])
    assert.equal(await isSignedIn(besa), true, 'nothing changed at the other venue')
    assert.equal(db.select().from(users).where(eq(users.phone, '+38344777777')).all().length, 1)
  })

  test('BR-26: a link is no way to guess a password quickly either', async () => {
    addPerson(db, lipa.id, 'waiter', { name: 'Besa', phone: '+38344777777', passwordHash })
    const token = await invite(vjosa, '044 777 777', 'waiter')
    for (let i = 0; i < 5; i++) assert.equal(await errorOf(accept(token, { password: `guess number ${i}` })), 'wrong')
    assert.equal(await errorOf(accept(token, { password: PASSWORD })), 'wait')
    assert.equal(await errorOf(signIn('044 777 777')), 'wait')
  })

  test('old links are deleted, and the phone numbers in them', async () => {
    await invite(vjosa, '044 777 777', 'waiter')
    later(8 * DAY)
    await accept(await invite(vjosa, '044 888 888', 'waiter'))
    assert.deepEqual(db.select({ phone: invites.phone }).from(invites).all(), [{ phone: '+38344888888' }])
  })
})

describe('a forgotten password (BR-26)', () => {
  let vjosa: ReturnType<typeof addPerson>
  let besa: ReturnType<typeof addPerson>
  beforeEach(() => {
    vjosa = addPerson(db, rrapi.id, 'owner', { name: 'Vjosa' })
    besa = addPerson(db, rrapi.id, 'waiter', { name: 'Besa', phone: '+38344777777', passwordHash })
  })
  const newLink = async (by: Who, memberId: number) => (await read<{ link: NewLink }>(post(`/api/team/people/${memberId}/links`, {}, by))).link.token

  test('with a new link from the owner they choose a new one, and are signed out everywhere else', async () => {
    const token = await newLink(vjosa, besa.memberId)
    assert.equal((await read<Invitation>(post('/api/invite/open', { token }))).asks, 'new_password')
    assert.equal((await read<Team>(get('/api/team', vjosa))).links[0]?.name, 'Besa')
    assert.equal(await isSignedIn(besa), true, 'until the link is used, nothing changes')

    const res = await accept(token, { name: 'Ignored', password: 'five espressos' })
    assert.equal((await read<Me>(res)).name, 'Besa')
    assert.equal(await isSignedIn(besa), false, 'the lost phone')
    assert.equal(await isSignedIn(keepsCookie(res)), true, 'the new one')
    assert.equal((await signIn('044 777 777')).status, 401)
    assert.equal((await signIn('044 777 777', 'five espressos')).status, 200)
    assert.equal((await read<Team>(get('/api/team', vjosa))).people.length, 2, 'in the team once, not twice')
  })

  test('a manager helps waiters, not the owner and not other managers', async () => {
    const dritan = addPerson(db, rrapi.id, 'manager', { name: 'Dritan' })
    const arta = addPerson(db, rrapi.id, 'manager', { name: 'Arta' })
    const goran = addPerson(db, lipa.id, 'waiter', { name: 'Goran' })
    const tries = [[besa, 201], [vjosa, 403], [arta, 403], [dritan, 403], [goran, 404]] as const // Goran works at another venue
    for (const [person, status] of tries) {
      assert.equal((await post(`/api/team/people/${person.memberId}/links`, {}, dritan)).status, status, person.name)
    }
  })

  test('one venue can not open an account that another venue uses too, but Sallora can', async () => {
    addJob(db, lipa.id, 'owner', besa.id)
    const token = await newLink(vjosa, besa.memberId)
    assert.equal((await read<Invitation>(post('/api/invite/open', { token }))).asks, 'own_password')
    assert.equal(await errorOf(accept(token, { password: 'five espressos' })), 'wrong')

    const contact = { email: null, phone: '+38344777777' } as const
    const ours = makeInvite(db, { venueId: lipa.id, role: 'owner', contact, invitedBy: null }, new Date())
    assert.equal((await read<Invitation>(post('/api/invite/open', { token: ours.token }))).asks, 'new_password')
    assert.equal((await accept(ours.token)).status, 200)
  })

  test('a link made for a waiter never opens the account of somebody who has become a manager since', async () => {
    const dritan = addPerson(db, rrapi.id, 'manager', { name: 'Dritan' })
    const token = await newLink(dritan, besa.memberId)
    db.update(venueMembers).set({ role: 'manager' }).where(eq(venueMembers.id, besa.memberId)).run()
    assert.equal(await errorOf(accept(token)), 'link_over')
  })
})

describe('leaving the team (BR-27)', () => {
  let vjosa: ReturnType<typeof addPerson>
  let dritan: ReturnType<typeof addPerson>
  let besa: ReturnType<typeof addPerson>
  beforeEach(() => {
    vjosa = addPerson(db, rrapi.id, 'owner', { name: 'Vjosa' })
    dritan = addPerson(db, rrapi.id, 'manager', { name: 'Dritan' })
    besa = addPerson(db, rrapi.id, 'waiter', { name: 'Besa', phone: '+38344777777' })
  })

  test('the board that is open on their phone ends at once', async () => {
    const res = await get('/api/board/live', besa)
    const reader = res.body!.getReader()
    await reader.read()
    assert.equal((await remove(`/api/team/people/${besa.memberId}`, vjosa)).status, 200)
    assert.equal((await reader.read()).done, true)
    assert.equal((await get('/api/board', besa)).status, 401)
  })

  test('the account is deleted, with everything that says who it was', async () => {
    await post(`/api/team/people/${besa.memberId}/links`, {}, dritan)
    const team = await read<Team>(remove(`/api/team/people/${besa.memberId}`, dritan))
    assert.deepEqual(team.people.map(({ name }) => name), ['Vjosa', 'Dritan'])
    assert.ok(!JSON.stringify([db.select().from(users).all(), db.select().from(invites).all()]).includes('+38344777777'))
    assert.equal(await errorOf(remove(`/api/team/people/${besa.memberId}`, dritan)), 'not_in_team', 'when a colleague was faster')
    assert.equal((await post('/api/team/links', { contact: '044 777 777', role: 'waiter' }, dritan)).status, 201, 'and they can come back')
  })

  test('the account stays when they work at another venue too', async () => {
    const atLipa = addJob(db, lipa.id, 'waiter', besa.id)
    await remove(`/api/team/people/${besa.memberId}`, vjosa)
    assert.equal(await isSignedIn(besa), false)
    assert.equal(await isSignedIn(atLipa), true)
  })

  test('the links they made stop working', async () => {
    const token = await invite(dritan, '044 888 888', 'waiter')
    await remove(`/api/team/people/${dritan.memberId}`, vjosa)
    assert.equal(await errorOf(accept(token)), 'link_over')
  })

  test('the owner removes managers and waiters, a manager only waiters, and nobody removes the owner', async () => {
    const arta = addPerson(db, rrapi.id, 'manager', { name: 'Arta' })
    const goran = addPerson(db, lipa.id, 'waiter', { name: 'Goran' })
    const tries: [Who, number, number][] = [
      [dritan, arta.memberId, 403],
      [dritan, dritan.memberId, 403],
      [dritan, vjosa.memberId, 403],
      [vjosa, vjosa.memberId, 403],
      [vjosa, arta.memberId, 200],
      [dritan, besa.memberId, 200],
    ]
    for (const [who, memberId, status] of tries) assert.equal((await remove(`/api/team/people/${memberId}`, who)).status, status)
    assert.equal((await remove(`/api/team/people/${goran.memberId}`, vjosa)).status, 404, 'not in this team')
    assert.equal(await isSignedIn(goran), true, 'people at another venue are out of reach')
  })

  test('everybody who looks after the team sees who is in it, but contacts only of the people they look after', async () => {
    const seenBy = async (who: Who) => (await read<Team>(get('/api/team', who))).people.map((p) => [p.name, p.role, p.contact, p.isMe, p.canChange])
    assert.deepEqual(await seenBy(vjosa), [
      ['Vjosa', 'owner', 'vjosa@example.com', true, false],
      ['Dritan', 'manager', 'dritan@example.com', false, true],
      ['Besa', 'waiter', '+38344777777', false, true],
    ])
    assert.deepEqual(await seenBy(dritan), [
      ['Vjosa', 'owner', null, false, false],
      ['Dritan', 'manager', 'dritan@example.com', true, false],
      ['Besa', 'waiter', '+38344777777', false, true],
    ])
  })
})
