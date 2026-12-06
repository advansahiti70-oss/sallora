import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import { call, keepAsking, type Answer, type Problem } from '../src/call.ts'
import { LANGUAGES, messages } from '../src/i18n/messages.ts'
import { checkMinutes, checkSignUp, complaint, day, fieldOf, inviteUrl, showContact, tokenIn } from '../src/people/logic.ts'

describe('signing in and the team', () => {
  test('a phone number is easy to read and stays on one line, and an email address stays as it is', () => {
    assert.equal(showContact('+38344123456'), '+383 44 123 456'.replaceAll(' ', String.fromCharCode(160)))
    assert.equal(showContact('+38970123456').length, '+389 70 123 456'.length)
    assert.equal(showContact('+4915112345678'), '+4915112345678', 'a number from another country')
    assert.equal(showContact('ana@example.com'), 'ana@example.com')
  })

  test('BR-24: the token of a link stands behind the #, where no server and no log file sees it', () => {
    const url = new URL(inviteUrl('https://sallora.example', '0a1b2c'))
    assert.equal(url.pathname + url.search, '/invite')
    assert.equal(tokenIn(url.hash), '0a1b2c')
    assert.equal(tokenIn('#0a1b2c.'), '0a1b2c', 'the link stood at the end of a sentence')
    assert.equal(tokenIn(''), '')
  })

  test('BR-24: people read the last day of a link in their own language', () => {
    const days = LANGUAGES.map((language) => day('2026-12-11T12:00:00Z', messages[language]))
    assert.deepEqual(days, ['11 dhjetor', '11 декември', '11 December'].map((text) => text.replace(' ', String.fromCharCode(160))))
    for (const language of LANGUAGES) assert.equal(messages[language].months.split(' ').length, 12, language)
  })

  test('every refusal has a sentence of its own in every language, and the wait says how long (BR-26)', () => {
    const refusals: Problem[] = [
      { error: 'wrong' },
      { error: 'wait', minutes: 4 },
      { error: 'bad_contact' },
      { error: 'bad_name' },
      { error: 'password_too_short' },
      { error: 'password_too_easy' },
      { error: 'already_in_team' },
      { error: 'link_over' },
      { error: 'no_connection' },
      { error: 'bad_venue' },
      { error: 'bad_city' },
      { error: 'bad_country' },
      { error: 'already_registered' },
      { error: 'not_in_team' },
      { error: 'not_allowed' },
      { error: 'out_of_range', field: 'waitingMinutes', min: 2, max: 15 },
    ]
    for (const language of LANGUAGES) {
      const sentences = refusals.map((refusal) => complaint(refusal, messages[language]))
      assert.equal(new Set(sentences).size, refusals.length, `${language}: two refusals sound the same`)
      assert.match(sentences[1] ?? '', /4\s(min|мин)/)
      assert.match(sentences.at(-1) ?? '', /2\D+15/, 'the range is in the sentence')
    }
  })
})

describe('starting a free pilot (BR-18) and the settings (BR-09, BR-10)', () => {
  const lirie = { venue: 'Kafe Lisi', city: 'Tetovë', country: 'MK', name: 'Lirie', contact: '070 555 111', password: 'kafe me qumësht' }

  test('the sign-up form says, field by field, what is wrong, before anything is sent', () => {
    assert.deepEqual(checkSignUp(lirie), {})
    assert.deepEqual(checkSignUp({ ...lirie, contact: 'lirie@example.com' }), {})
    assert.deepEqual(checkSignUp({}), {
      venue: { error: 'bad_venue' },
      city: { error: 'bad_city' },
      country: { error: 'bad_country' },
      name: { error: 'bad_name' },
      contact: { error: 'bad_contact' },
      password: { error: 'password_too_short' },
    })
    const wrong: [object, string][] = [
      [{ venue: ' K ' }, 'venue'],
      [{ venue: 'K'.repeat(61) }, 'venue'],
      [{ city: '' }, 'city'],
      [{ country: 'AL' }, 'country'],
      [{ name: '   ' }, 'name'],
      [{ contact: 'Lirie' }, 'contact'],
      [{ contact: '070 55' }, 'contact'],
      [{ contact: 'lirie@example' }, 'contact'],
      [{ password: 'kafe' }, 'password'],
    ]
    for (const [change, field] of wrong) assert.deepEqual(Object.keys(checkSignUp({ ...lirie, ...change })), [field], JSON.stringify(change))
  })

  test('a refusal of the back end stands under the field it is about', () => {
    assert.equal(fieldOf({ error: 'already_registered' }), 'contact')
    assert.equal(fieldOf({ error: 'password_too_easy' }), 'password')
    assert.equal(fieldOf({ error: 'out_of_range', field: 'clearingMinutes', min: 1, max: 10 }), 'clearingMinutes')
    assert.equal(fieldOf({ error: 'no_connection' }), null)
  })

  test('the waiting time and the clearing time are whole minutes within their limits', () => {
    const limits = { waitingMinutes: { min: 2, max: 15 }, clearingMinutes: { min: 1, max: 10 } }
    assert.equal(checkMinutes('waitingMinutes', ' 7 ', limits), 7)
    assert.equal(checkMinutes('clearingMinutes', '1', limits), 1)
    for (const written of ['', '1', '16', '4.5', 'five', '-3']) {
      const problem = { error: 'out_of_range', field: 'waitingMinutes', min: 2, max: 15 }
      assert.deepEqual(checkMinutes('waitingMinutes', written, limits), problem, written)
    }
  })
})

describe('talking to the back end', () => {
  afterEach(() => mock.restoreAll())
  const answers = (...responses: (() => Response)[]) => mock.method(globalThis, 'fetch', async () => (responses.shift() ?? Response.error)())

  test('every change says that it is JSON, also without a body, because the back end refuses everything else', async () => {
    const fetched = answers(() => new Response(null, { status: 204 }), () => Response.json({ people: [], links: [] }))
    assert.deepEqual(await call('POST', '/api/sign-out'), { ok: true, data: null })
    assert.deepEqual(await call('DELETE', '/api/team/people/3'), { ok: true, data: { people: [], links: [] } })
    for (const { arguments: [, init] } of fetched.mock.calls) assert.deepEqual(init?.headers, { 'Content-Type': 'application/json' })
  })

  test('a refusal arrives as it is; a server in trouble, and a page that is not ours, count as no connection', async () => {
    answers(
      () => Response.json({ error: 'wait', minutes: 2 }, { status: 429 }),
      () => Response.json({ error: 'internal_error' }, { status: 500 }),
      () => new Response('<!doctype html>', { status: 200 }), // the sign-in page of the café's Wi-Fi
      () => {
        throw new TypeError('fetch failed')
      },
    )
    assert.deepEqual(await call('POST', '/api/sign-in', {}), { ok: false, problem: { error: 'wait', minutes: 2 } })
    for (let i = 0; i < 3; i++) assert.deepEqual(await call('GET', '/api/me'), { ok: false, problem: { error: 'no_connection' } })
  })

  test('without a connection it asks again every 3 seconds, until there is an answer or the page is closed', async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    const settle = () => new Promise((resolve) => setImmediate(resolve))
    const fetched = answers(() => new Response('', { status: 502 }), () => Response.json(null), () => new Response('', { status: 502 }))
    try {
      const heard: Answer<unknown>[] = []
      keepAsking((answer) => heard.push(answer), 'GET', '/api/me')
      await settle()
      mock.timers.tick(3_000)
      await settle()
      mock.timers.tick(60_000)
      await settle()
      assert.deepEqual(heard, [{ ok: false, problem: { error: 'no_connection' } }, { ok: true, data: null }])

      const stop = keepAsking((answer) => heard.push(answer), 'GET', '/api/me')
      await settle()
      stop()
      mock.timers.tick(60_000)
      await settle()
      assert.equal(fetched.mock.callCount(), 3)
    } finally {
      mock.timers.reset()
    }
  })
})
