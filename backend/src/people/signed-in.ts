import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import type { Db } from '../db/client.js'
import { refuse } from './refuse.js'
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

/** Lets only signed-in people through, and tells the route who it is: `c.get('me')`. */
export const onlySignedIn = (db: Db, cookie: SessionCookie) =>
  createMiddleware<{ Variables: { me: SignedIn } }>(async (c, next) => {
    const me = findSession(db, cookie.read(c), new Date())
    if (!me) return refuse(c, { error: 'signed_out' })
    c.set('me', me)
    await next()
  })
