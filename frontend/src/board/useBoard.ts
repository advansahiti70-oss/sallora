import type { Board, Tap } from '@sallora/backend/contract'
import { useCallback, useEffect, useState } from 'react'
import { call } from '../call'

/** The server repeats the board every 15 seconds. After this long without a word, the connection is gone. */
const SILENT_FOR_MS = 35_000
const TRY_AGAIN_MS = 3_000

/** `not_allowed` is for an installer, until the owner opens a setup window. */
export type Connection = 'connecting' | 'live' | 'lost' | 'not_allowed'

/** The live board from the server. It reconnects by itself, also after the phone was asleep in a pocket. */
export function useBoard(onSignedOut: () => void) {
  const [board, setBoard] = useState<Board | null>(null)
  const [connection, setConnection] = useState<Connection>('connecting')
  const [clockError, setClockError] = useState(0)

  const show = useCallback((next: Board) => {
    setClockError(Date.parse(next.now) - Date.now())
    setBoard((current) => (current && current.now > next.now ? current : next)) // never go back in time
  }, [])

  useEffect(() => {
    let stream: EventSource | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let attempt = 0
    let lastWord = 0

    const wait = (milliseconds: number, then: () => void) => {
      clearTimeout(timer)
      timer = setTimeout(then, milliseconds)
    }

    const hear = (next: Board) => {
      lastWord = Date.now()
      show(next)
      setConnection('live')
      wait(SILENT_FOR_MS, () => lose('lost'))
    }

    const lose = (reason: Connection, tryAgainIn = TRY_AGAIN_MS) => {
      stream?.close()
      setConnection(reason)
      wait(tryAgainIn, connect)
    }

    async function connect() {
      const mine = ++attempt // a newer attempt makes this one stop
      stream?.close()
      clearTimeout(timer)
      const answer = await call<Board>('GET', '/api/board')
      if (mine !== attempt) return
      if (!answer.ok) {
        const { error } = answer.problem
        if (error === 'signed_out') return onSignedOut()
        if (error !== 'not_allowed') return lose('lost')
        setBoard(null)
        return lose('not_allowed')
      }
      hear(answer.data)
      const openedAt = Date.now()
      stream = new EventSource('/api/board/live')
      stream.addEventListener('board', (event) => hear(JSON.parse(event.data) as Board))
      stream.addEventListener('error', () => {
        if (mine !== attempt) return
        // When a stream that lasted is over, we ask at once: perhaps this person was removed from the team (BR-27).
        // If it broke right away, we wait, so that a board never asks in an endless hurry.
        const lasted = Date.now() - openedAt > TRY_AGAIN_MS
        lose('lost', lasted ? 0 : TRY_AGAIN_MS)
      })
    }

    const wakeUp = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastWord > SILENT_FOR_MS / 2) void connect()
    }

    void connect()
    document.addEventListener('visibilitychange', wakeUp)
    window.addEventListener('online', wakeUp)
    return () => {
      attempt++
      stream?.close()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wakeUp)
      window.removeEventListener('online', wakeUp)
    }
  }, [show, onSignedOut])

  /** Sends a tap. False means that it didn't arrive, and the person should try again. */
  const tap = useCallback(
    async (table: number, what: Tap): Promise<boolean> => {
      const answer = await call<Board>('POST', `/api/tables/${table}/taps`, { tap: what })
      if (answer.ok) show(answer.data)
      else if (answer.problem.error === 'signed_out') onSignedOut()
      return answer.ok || answer.problem.error === 'not_now' // the table changed a moment ago, and the board already shows it
    },
    [show, onSignedOut],
  )

  return { board, connection, clockError, tap }
}
