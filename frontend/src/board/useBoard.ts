import type { Board, Tap } from '@sallora/backend/contract'
import { useCallback, useEffect, useState } from 'react'

/** The server repeats the board every 15 seconds. After this long without a word, the connection is gone. */
const SILENT_FOR_MS = 35_000
const TRY_AGAIN_MS = 3_000
const PATIENCE_MS = 8_000

export type Connection = 'connecting' | 'live' | 'lost' | 'no_venue'

/** The live board from the server. It reconnects by itself, also after the phone was asleep in a pocket. */
export function useBoard() {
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

    const lose = (reason: Connection) => {
      stream?.close()
      setConnection(reason)
      wait(TRY_AGAIN_MS, connect)
    }

    async function connect() {
      const mine = ++attempt // a newer attempt makes this one stop
      stream?.close()
      clearTimeout(timer)
      try {
        const res = await fetch('/api/board', { signal: AbortSignal.timeout(PATIENCE_MS) })
        const answer: unknown = await res.json().catch(() => null)
        if (mine !== attempt) return
        if (res.status === 404) return lose('no_venue')
        if (!res.ok) return lose('lost')
        hear(answer as Board)
      } catch {
        if (mine === attempt) lose('lost')
        return
      }
      stream = new EventSource('/api/board/live')
      stream.addEventListener('board', (event) => hear(JSON.parse(event.data) as Board))
      stream.addEventListener('error', () => mine === attempt && lose('lost'))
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
  }, [show])

  /** Sends a tap. False means that it didn't arrive, and the person should try again. */
  const tap = useCallback(
    async (table: number, what: Tap): Promise<boolean> => {
      try {
        const res = await fetch(`/api/tables/${table}/taps`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tap: what }),
          signal: AbortSignal.timeout(PATIENCE_MS),
        })
        if (res.ok) show((await res.json()) as Board)
        return res.ok || res.status === 409 // 409: the table changed a moment ago, and the board already shows it
      } catch {
        return false
      }
    },
    [show],
  )

  return { board, connection, clockError, tap }
}
