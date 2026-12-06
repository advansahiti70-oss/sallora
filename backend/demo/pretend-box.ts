/**
 * Plays the part of the Sallora Box: guests who don't exist come, are served and leave, in real time. Like a real box it
 * only says what a camera sees: guests, visits, cups. Whether a table waits is the server's clock (BR-09).
 * It knows nothing about the database. It knocks on the same door as a real box and listens to the answer.
 */
import type { BoxAnswer, BoxEvent, BoxMessage, SeenState } from '../src/board/contract.js'

const SECOND = 1000
const MINUTE = 60 * SECOND

const between = (from: number, to: number) => from + Math.random() * (to - from)
const soon = (now: number) => now + between(8 * SECOND, 4 * MINUTE)
/** A pretend waiter comes by. After the venue's waiting time (5 minutes, unless somebody changed it) the table waits. */
const nextRound = (now: number) => now + between(1.5 * MINUTE, 7 * MINUTE)
/** When a table waits, the people on the board get a moment to tap On my way before a pretend waiter comes. */
const timeForPeople = (now: number) => now + between(45 * SECOND, 2.5 * MINUTE)

type Table = {
  number: number
  /** What the server said last, and what the camera saw since. */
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
      waiterComes: state === 'waiting' ? timeForPeople(start) : start + between(40 * SECOND, 4 * MINUTE),
      next: state === 'seated' || state === 'waiting' ? start + between(1 * MINUTE, 12 * MINUTE) : soon(start),
    }))

  /** What the camera sees at this table in this second. */
  function live(table: Table, now: number): BoxEvent[] {
    const base = { table: table.number, at: new Date(now).toISOString() }
    const becomes = (state: SeenState, people?: number): BoxEvent => {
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
    // Guests are there, waiting or not.
    if (now >= table.next) {
      const cupsLeft = Math.random() < 0.75
      table.next = cupsLeft ? now + between(1 * MINUTE, 4 * MINUTE) : soon(now)
      return [becomes(cupsLeft ? 'needs_clearing' : 'free', 0)]
    }
    if (now >= table.waiterComes) {
      Object.assign(table, { state: 'seated', lastVisit: now, waiterComes: nextRound(now) })
      return [{ kind: 'visit', ...base }]
    }
    return []
  }

  /** What the server answered: somebody tapped on the board, or its clock says that a table waits. */
  function listen(answer: BoxAnswer, now: number): void {
    for (const told of answer.tables) {
      const table = tables.find(({ number }) => number === told.number)
      if (!table) continue
      const visit = told.lastVisitAt ? Date.parse(told.lastVisitAt) : 0
      const withGuests = table.state === 'seated' || table.state === 'waiting'
      if (withGuests && visit > table.lastVisit) {
        Object.assign(table, { state: 'seated', lastVisit: visit, waiterComes: nextRound(now) }) // On my way, or Served
      } else if (told.state === 'waiting' && table.state === 'seated') {
        Object.assign(table, { state: 'waiting', waiterComes: Math.max(table.waiterComes, timeForPeople(now)) })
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
