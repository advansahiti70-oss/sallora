import type { BoardRefusal, Refusal } from '@sallora/backend/contract'

const PATIENCE_MS = 8_000
const TRY_AGAIN_MS = 3_000

/** Why something didn't work: the back end's own word for it, or no answer at all. */
export type Problem = Refusal | BoardRefusal | { error: 'no_connection' }
export type Answer<T> = { ok: true; data: T } | { ok: false; problem: Problem }

const NO_CONNECTION: Answer<never> = { ok: false, problem: { error: 'no_connection' } }

/** Asks the back end something, or tells it something. Never throws: without a connection, that is the answer. */
export async function call<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: object): Promise<Answer<T>> {
  try {
    const res = await fetch(path, {
      method,
      // Every change says that it is JSON, also without a body. A form on a strange website can't, so the back end refuses those.
      headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(PATIENCE_MS),
    })
    if (res.status >= 500) return NO_CONNECTION // the server is starting again, or something on the way can't reach it
    const data: unknown = res.status === 204 ? null : await res.json()
    return res.ok ? { ok: true, data: data as T } : { ok: false, problem: data as Problem }
  } catch {
    return NO_CONNECTION
  }
}

/** Asks, and while there is no connection asks again every 3 seconds. `hear` gets every answer. Returns how to stop. */
export function keepAsking<T>(hear: (answer: Answer<T>) => void, ...question: Parameters<typeof call>): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  const ask = async () => {
    const answer = await call<T>(...question)
    if (stopped) return
    if (!answer.ok && answer.problem.error === 'no_connection') timer = setTimeout(ask, TRY_AGAIN_MS)
    hear(answer)
  }
  void ask()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
