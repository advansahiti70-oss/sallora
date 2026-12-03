/**
 * What the back end agrees on with its two partners: the live board in the browser, and the Sallora Box in the venue.
 * Only types. The front end imports them from '@sallora/backend/contract', and nothing of it ends up in the bundle.
 */

export type TableState = 'free' | 'seated' | 'waiting' | 'needs_clearing' | 'offline'

/** The buttons on the board. BR-06: a tap never says who tapped. */
export type Tap = 'on_my_way' | 'served' | 'cleared'

export type BoardTable = {
  number: number // shown as T04
  section: string | null
  state: TableState
  /** What the table's timer counts from: the last visit if guests are there, otherwise the moment the state began. */
  since: string
  markedAs: 'reserved' | 'closed' | null
}

export type Board = {
  venue: string
  /** The server's clock. Timers count with it, so a phone whose clock is wrong still shows the right minutes. */
  now: string
  tables: BoardTable[]
}

/** BR-01: the table, what happened, the time and the number of people. There is no field for a picture. */
export type BoxEvent = { table: number; at: string; people?: number } & (
  | { kind: 'state'; state: TableState }
  | { kind: 'visit' }
)

/** The box sends this whenever something changes, and at least every 30 seconds to say that it is alive (BR-23). */
export type BoxMessage = {
  /** The box's own clock at the moment of sending. The server corrects every `at` with it. */
  sentAt: string
  events: BoxEvent[]
}

/** The answer says how the tables stand now, so the box hears about taps on the board and restarts its own timers. */
export type BoxAnswer = {
  tables: { number: number; state: TableState; lastVisitAt: string | null }[]
  /** Tables the box talked about that don't exist in the app (any more). */
  unknownTables: number[]
}
