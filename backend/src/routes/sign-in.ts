import { eq } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Db } from '../db/client.js'
import { LANGUAGES, users, venueMembers, venues } from '../db/schema.js'
import { readFields } from '../json.js'
import { createPasswordCheck, readLanguage } from '../people/accounts.js'
import { readContact } from '../people/contact.js'
import type { Me } from '../people/contract.js'
import { acceptInvite, readInvitation } from '../people/invites.js'
import { CAN_INVITE, canTap, may } from '../people/roles.js'
import { endSession, findSession, startSession, tidyUp, type SignedIn } from '../people/sessions.js'
import type { SessionCookie, SignedInEnv } from '../people/signed-in.js'
import { signUp } from '../people/sign-up.js'
import { refuse } from '../refuse.js'

const toMe = ({ role, user, venue }: SignedIn): Me => ({
  name: user.name,
  role,
  venue: venue.name,
  language: user.language,
  canTap: canTap(role),
  canInvite: CAN_INVITE[role],
  canChangeSettings: may('changeSettings', role),
})

/**
 * Signing up, in and out, and what an invite link opens. All of these except PATCH /api/me are open doors (OPEN_DOORS in
 * app.ts): here people say who they are.
 */
export function signInRoutes({ db, cookie }: { db: Db; cookie: SessionCookie }) {
  const checkPassword = createPasswordCheck(db)

  /** From here on this phone is signed in. The answer says who it is. */
  const welcome = (c: Context, memberId: number, status: ContentfulStatusCode = 200) => {
    const now = new Date()
    tidyUp(db, now)
    endSession(db, cookie.read(c)) // whoever used this phone before is signed out
    const token = startSession(db, memberId, now)
    cookie.give(c, token)
    const me = findSession(db, token, now)
    return c.json(me ? toMe(me) : null, status)
  }

  return (
    new Hono<SignedInEnv>()
      // BR-18, BR-24: a café owner starts a free pilot. Answers 201 with who is signed in now.
      .post('/api/sign-up', async (c) => {
        const made = await signUp(db, await readFields(c))
        return 'error' in made ? refuse(c, made) : welcome(c, made.memberId, 201)
      })

      .post('/api/sign-in', async (c) => {
        const fields = await readFields(c)
        const contact = readContact(fields.contact)
        if (!contact) return refuse(c, { error: 'bad_contact' })
        const checked = await checkPassword(contact, fields.password)
        if ('error' in checked) return refuse(c, checked)

        // Each venue stands alone in v1. Somebody with two jobs says where they are, and sees that venue only.
        const jobs = db
          .select({ memberId: venueMembers.id, id: venues.id, name: venues.name })
          .from(venueMembers)
          .innerJoin(venues, eq(venues.id, venueMembers.venueId))
          .where(eq(venueMembers.userId, checked.accountId))
          .all()
        const job = jobs.length === 1 ? jobs[0] : jobs.find(({ id }) => id === fields.venue)
        if (job) {
          const language = readLanguage(fields.language) // only there when they just chose one on the sign-in page
          if (language) db.update(users).set({ language }).where(eq(users.id, checked.accountId)).run()
          return welcome(c, job.memberId)
        }
        return refuse(c, jobs.length === 0 ? { error: 'wrong' } : { error: 'which_venue', venues: jobs.map(({ id, name }) => ({ id, name })) })
      })

      .post('/api/sign-out', (c) => {
        endSession(db, cookie.read(c))
        cookie.takeBack(c)
        return c.body(null, 204)
      })

      // Null when nobody is signed in. The cookie is given again, so it lasts as long as the phone is used (BR-25).
      .get('/api/me', (c) => {
        const token = cookie.read(c)
        const me = findSession(db, token, new Date())
        if (token && me) cookie.give(c, token)
        return c.json(me ? toMe(me) : null)
      })

      // Behind the lock. The language of the board is also the language of the alerts and reports (BR-15).
      .patch('/api/me', async (c) => {
        const me = c.get('me')
        const language = readLanguage((await readFields(c)).language)
        if (!language) return c.json({ error: 'unknown_language', languages: LANGUAGES, message: 'The language is sq, mk or en.' }, 400)
        db.update(users).set({ language }).where(eq(users.id, me.user.id)).run()
        return c.json(toMe({ ...me, user: { ...me.user, language } }))
      })

      // The token of an invite link comes in the message and never in the address, so it is in nobody's log files.
      .post('/api/invite/open', async (c) => {
        const { token } = await readFields(c)
        const invitation = typeof token === 'string' ? readInvitation(db, token, new Date()) : undefined
        return invitation ? c.json(invitation) : refuse(c, { error: 'link_over' })
      })

      .post('/api/invite/accept', async (c) => {
        const { token, ...answers } = await readFields(c)
        const accepted = await acceptInvite(db, checkPassword, typeof token === 'string' ? token : '', answers)
        return 'error' in accepted ? refuse(c, accepted) : welcome(c, accepted.memberId)
      })
  )
}
