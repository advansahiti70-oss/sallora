import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import type { Db } from '../db/client.js'
import { refuse } from '../refuse.js'
import { findSession, type SignedIn } from './sessions.js'

const NAME = 'sallora_session'
/** The longest a browser allows. Whether the cookie still opens anything is up to the sessions table. */
const LASTS_S = 400 * 24 * 60 * 60

/**
 * The cookie that says who is signed in. Scripts on the page can't read it (httpOnly), other websites can't use it
 * (Strict), and once Sallora runs on https it never travels without encryption (secure).
 */
export function sessionCookie(secure: boolean) {
  const options = { httpOnly: true, sameSite: 'Strict', secure, path: '/' } as const
  return {
    read: (c: Context): string | undefined => getCookie(c, NAME),
    give: (c: Context, token: string): void => setCookie(c, NAME, token, { ...options, maxAge: LASTS_S }),
    takeBack: (c: Context): void => void deleteCookie(c, NAME, options),
  }
}
export type SessionCookie = ReturnType<typeof sessionCookie>

/** What a door behind the lock knows: who is asking, with `c.get('me')`. */
export type SignedInEnv = { Variables: { me: SignedIn } }

/**
 * The lock on every door under /api (app.ts). Only signed-in people get through, and the route learns who it is. The
 * doors in `open` are the only exceptions: there people say who they are, or the box shows its own key. So a new door is
 * closed even when nobody thinks of it.
 */
export const closedByDefault = (db: Db, cookie: SessionCookie, open: readonly string[]) =>
  createMiddleware<SignedInEnv>(async (c, next) => {
    if (open.includes(`${c.req.method} ${c.req.path}`)) return next()
    const me = findSession(db, cookie.read(c), new Date())
    if (!me) return refuse(c, { error: 'signed_out' })
    c.set('me', me)
    await next()
  })
