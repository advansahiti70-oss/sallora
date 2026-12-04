import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { BoardTable } from '@sallora/backend/contract'
import { byUrgency, clock, needsSomebody, sectionsOf, sentenceFor, tableName, tapsFor, wordFor } from '../src/board/logic.ts'
import { fill, LANGUAGES, messages } from '../src/i18n/messages.ts'

const NOW = Date.parse('2026-12-04T20:00:00Z')
const table = (number: number, state: BoardTable['state'], secondsAgo = 0, more: Partial<BoardTable> = {}): BoardTable => ({
  number,
  state,
  section: null,
  since: new Date(NOW - secondsAgo * 1000).toISOString(),
  markedAs: null,
  ...more,
})

describe('the table board', () => {
  test('timers have two digits each, and hours only when there are any', () => {
    assert.deepEqual([0, 9_999, 312_000, 3_599_000, 3_912_000].map(clock), ['00:00', '00:09', '05:12', '59:59', '1:05:12'])
    assert.equal(clock(-2_000), '00:00', 'a clock that is a little behind never shows a minus')
    assert.equal(tableName(4), 'T04')
  })

  test('"Needs you" has the longest waiting guests first, then the cups', () => {
    const tables = [table(1, 'needs_clearing', 900), table(2, 'waiting', 310), table(3, 'seated', 200), table(4, 'waiting', 430), table(5, 'free')]
    assert.deepEqual(tables.filter(needsSomebody).sort(byUrgency).map((t) => t.number), [4, 2, 1])
  })

  test('BR-13: reserved and closed tables call nobody, and a reserved table does not look free', () => {
    assert.equal(needsSomebody(table(1, 'waiting', 400, { markedAs: 'closed' })), false)
    assert.equal(wordFor(table(1, 'free', 0, { markedAs: 'reserved' })), 'reserved')
    assert.equal(wordFor(table(1, 'seated', 0, { markedAs: 'reserved' })), 'seated')
  })

  test('each state has its own buttons, and free or offline tables have none', () => {
    assert.deepEqual(tapsFor('waiting'), ['on_my_way', 'served'])
    assert.deepEqual(tapsFor('seated'), ['served'])
    assert.deepEqual(tapsFor('needs_clearing'), ['cleared'])
    assert.deepEqual([...tapsFor('free'), ...tapsFor('offline')], [])
  })

  test('sections come in the order of their tables, without tables that have none', () => {
    const tables = [table(1, 'free', 0, { section: 'Salla' }), table(2, 'free'), table(3, 'free', 0, { section: 'Tarraca' }), table(4, 'free', 0, { section: 'Salla' })]
    assert.deepEqual(sectionsOf(tables), ['Salla', 'Tarraca'])
  })

  test('the alert says the same as the brand book, with the right plural in every language', () => {
    const waited = (minutes: number) => LANGUAGES.map((language) => sentenceFor(table(4, 'waiting', minutes * 60), NOW, language))
    assert.deepEqual(waited(5), ['Tavolina 4 po pret 5 minuta.', 'Маса 4 чека 5 минути.', 'Table 4 has waited 5 minutes.'])
    assert.deepEqual(waited(1), ['Tavolina 4 po pret 1 minutë.', 'Маса 4 чека 1 минута.', 'Table 4 has waited 1 minute.'])
    assert.equal(waited(21)[1], 'Маса 4 чека 21 минута.', 'Macedonian counts 21 like 1')
  })
})

test('every language has every text, with the same words to fill in, and nothing is left empty', () => {
  const gaps = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()
  for (const language of LANGUAGES) {
    for (const [key, text] of Object.entries(messages[language])) {
      assert.ok(text.trim(), `${language}.${key} is empty`)
      assert.deepEqual(gaps(text), gaps(messages.en[key as keyof typeof messages.en]), `${language}.${key}`)
    }
  }
})

test('the name of a venue is filled in as it is written', () => {
  assert.equal(fill('Welcome to {venue}', { venue: 'Bar $& {name}' }), 'Welcome to Bar $& {name}')
})
