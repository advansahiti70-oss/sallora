/**
 * What the back end agrees on with its two partners: the live board in the browser, and the Sallora Box in the venue.
 * Only types. The front end imports them from '@sallora/backend/contract', and nothing of it ends up in the bundle.
 */

export type TableState = 'free' | 'seated' | 'waiting' | 'needs_clearing' | 'offline'

/**
 * What a camera can see. The other two states are the server's: Waiting is its clock (BR-09: nobody visited for the
 * venue's waiting time), and Offline is the silence of the box (BR-23).
 */
export type SeenState = 'free' | 'seated' | 'needs_clearing'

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
  | { kind: 'state'; state: SeenState }
  | { kind: 'visit' }
)

/** The box sends this whenever something changes, and at least every 30 seconds to say that it is alive (BR-23). */
export type BoxMessage = {
  /** The box's own clock at the moment of sending. The server corrects every `at` with it. */
  sentAt: string
  events: BoxEvent[]
}

/** The answer says how the tables stand now, so the box hears about taps on the board and about the clock. */
export type BoxAnswer = {
  tables: { number: number; state: TableState; lastVisitAt: string | null }[]
  /** Tables the box talked about that don't exist in the app (any more). */
  unknownTables: number[]
}

/** Why the back end says no to a tap, or to the box. */
export type BoardRefusal =
  | { error: 'unknown_tap'; taps: Tap[] }
  | { error: 'unknown_table' }
  | { error: 'not_now' } // the table changed a moment ago, or the box is silent (BR-23)
  | { error: 'unknown_box' }
  | { error: 'box_has_no_venue' }
  | { error: 'bad_message' }
