/**
 * Plays the part of the Sallora Box: guests who don't exist come, wait, are served and leave, in real time.
 * It knows nothing about the database. It knocks on the same door as a real box and listens to the answer.
 */
import type { BoxAnswer, BoxEvent, BoxMessage } from '../src/board/contract.js'

const SECOND = 1000
const MINUTE = 60 * SECOND
const WAITING_AFTER = 5 * MINUTE // BR-09

const between = (from: number, to: number) => from + Math.random() * (to - from)
const soon = (now: number) => now + between(8 * SECOND, 4 * MINUTE)
const nextRound = (now: number) => now + between(1.5 * MINUTE, 7 * MINUTE) // a waiter comes by; after 5 minutes it is late

type Table = {
  number: number
  state: 'free' | 'seated' | 'waiting' | 'needs_clearing'
  lastVisit: number
  waiterComes: number
  /** When the guests arrive, when they leave, or when the table gets cleared: whatever comes next. */
  next: number
}

export async function pretendToBeABox(url: string, key: string, leaveAlone: number[] = []): Promise<void> {
  const tell = async (events: BoxEvent[]): Promise<BoxAnswer> => {
    const message: BoxMessage = { sentAt: new Date().toISOString(), events }
    const res = await fetch(`${url}/api/box/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(5 * SECOND),
    })
    if (!res.ok) throw new Error(`The server refused the box: ${res.status} ${await res.text()}`)
    return (await res.json()) as BoxAnswer
  }

  const start = Date.now()
  const tables = (await tell([])).tables
    .filter(({ number }) => !leaveAlone.includes(number))
    .map(({ number, state, lastVisitAt }): Table => ({
      number,
      state: state === 'offline' ? 'free' : state,
      lastVisit: lastVisitAt ? Date.parse(lastVisitAt) : 0,
      waiterComes: start + between(40 * SECOND, 4 * MINUTE),
      next: state === 'seated' || state === 'waiting' ? start + between(1 * MINUTE, 12 * MINUTE) : soon(start),
    }))

  /** What happens at this table in this second. */
  function live(table: Table, now: number): BoxEvent[] {
    const base = { table: table.number, at: new Date(now).toISOString() }
    const becomes = (state: Table['state'], people?: number): BoxEvent => {
      table.state = state
      return { kind: 'state', state, ...base, ...(people === undefined ? {} : { people }) }
    }

    if (table.state === 'free') {
      if (now < table.next) return []
      Object.assign(table, { lastVisit: now, waiterComes: nextRound(now), next: now + between(6 * MINUTE, 18 * MINUTE) })
      return [becomes('seated', Math.ceil(between(0, 5)))]
    }
    if (table.state === 'needs_clearing') {
      if (now < table.next) return []
      table.next = soon(now)
      return [becomes('free', 0)]
    }
    if (now >= table.next) {
      const cupsLeft = Math.random() < 0.75
      table.next = cupsLeft ? now + between(1 * MINUTE, 4 * MINUTE) : soon(now)
      return [becomes(cupsLeft ? 'needs_clearing' : 'free', 0)]
    }
    if (now >= table.waiterComes) {
      const waited = table.state === 'waiting'
      Object.assign(table, { lastVisit: now, waiterComes: nextRound(now) })
      return [{ kind: 'visit', ...base }, ...(waited ? [becomes('seated')] : [])]
    }
    if (table.state === 'seated' && now - table.lastVisit >= WAITING_AFTER) {
      table.waiterComes = Math.max(table.waiterComes, now + between(30 * SECOND, 2 * MINUTE))
      return [becomes('waiting')]
    }
    return []
  }

  /** People tapped on the board: the box restarts its own timers (see BoxAnswer). */
  function listen(answer: BoxAnswer, now: number): void {
    for (const told of answer.tables) {
      const table = tables.find(({ number }) => number === told.number)
      if (!table) continue
      const visit = told.lastVisitAt ? Date.parse(told.lastVisitAt) : 0
      if (visit > table.lastVisit && (table.state === 'seated' || table.state === 'waiting')) {
        Object.assign(table, { state: 'seated', lastVisit: visit, waiterComes: nextRound(now) })
      }
      if (told.state === 'free' && table.state === 'needs_clearing') Object.assign(table, { state: 'free', next: soon(now) })
    }
  }

  // A box keeps its news until the server has it, however long the internet is gone. Sending it twice is fine.
  const unsent: BoxEvent[] = []
  let lastTold = start

  async function workAllEvening(): Promise<never> {
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, SECOND))
      const now = Date.now()
      unsent.push(...tables.flatMap((table) => live(table, now)))
      if (unsent.length === 0 && now - lastTold < 3 * SECOND) continue
      const news = unsent.slice(0, 200)
      try {
        listen(await tell(news), now)
        unsent.splice(0, news.length)
        lastTold = now
      } catch (error) {
        console.error(`The pretend box could not reach the server and tries again: ${(error as Error).message}`)
      }
    }
  }
  void workAllEvening()
}
