const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

const FREE_TRIES = 5
const LONGEST_WAIT_MIN = 15
const FORGIVEN_AFTER = DAY
/** So that somebody who tries a million invented addresses can't fill the memory. */
const MOST_CONTACTS = 10_000

/**
 * BR-26: slows down whoever guesses passwords. It counts per email address or phone number and not per internet address,
 * because everybody in a café shares one. It lives in memory, so a restart of the server forgives everything.
 */
export function createGuessLimit() {
  const wrong = new Map<string, { times: number; last: number; waitUntil: number }>()

  return {
    /**
     * Asks for permission to look at a password: 0 means go ahead, otherwise these are the minutes to wait.
     * The try counts as wrong until `wasRight` says otherwise, so a thousand tries at the same moment count too.
     */
    minutesToWait(contact: string, now: number): number {
      const entry = wrong.get(contact)
      const before = entry && now - entry.last < FORGIVEN_AFTER ? entry : undefined
      if (before && now < before.waitUntil) return Math.ceil((before.waitUntil - now) / MINUTE)

      const times = (before?.times ?? 0) + 1
      const wait = times < FREE_TRIES ? 0 : Math.min(2 ** (times - FREE_TRIES), LONGEST_WAIT_MIN) * MINUTE
      wrong.delete(contact) // the map stays in order: the one we heard from longest ago comes first
      wrong.set(contact, { times, last: now, waitUntil: now + wait })
      const [oldest] = wrong.keys()
      if (wrong.size > MOST_CONTACTS && oldest !== undefined) wrong.delete(oldest)
      return 0
    },

    wasRight(contact: string): void {
      wrong.delete(contact)
    },
  }
}
