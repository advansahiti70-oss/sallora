import { and, eq, inArray } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import type { Live } from '../board/live.js'
import type { Db } from '../db/client.js'
import { invites } from '../db/schema.js'
import { readFields } from '../json.js'
import { readContact, type Contact } from '../people/contact.js'
import type { NewLink, Role, Team } from '../people/contract.js'
import { makeInvite } from '../people/invites.js'
import { refuse } from '../people/refuse.js'
import { CAN_INVITE } from '../people/roles.js'
import type { SignedIn } from '../people/sessions.js'
import { onlySignedIn, type SessionCookie } from '../people/signed-in.js'
import { findPerson, isTaken, readTeam, removePerson } from '../people/team.js'

type Env = { Variables: { me: SignedIn } }

/** The team of a venue, for the owner and the managers (BR-24, BR-26, BR-27). Every change answers with the new team. */
export function teamRoutes({ db, live, cookie }: { db: Db; live: Live; cookie: SessionCookie }) {
  const signedIn = onlySignedIn(db, cookie)
  const mayInvite = createMiddleware<Env>(async (c, next) => {
    if (CAN_INVITE[c.get('me').role].length === 0) return refuse(c, { error: 'not_allowed' })
    await next()
  })

  const answerWithLink = (c: Context<Env>, role: Role, contact: Contact) => {
    const me = c.get('me')
    const link = makeInvite(db, { venueId: me.venue.id, role, contact, invitedBy: me.user.id }, new Date())
    const answer: { link: NewLink; team: Team } = { link, team: readTeam(db, me, new Date()) }
    return c.json(answer, 201)
  }

  return (
    new Hono()
      .get('/api/team', signedIn, mayInvite, (c) => c.json(readTeam(db, c.get('me'), new Date())))

      .post('/api/team/links', signedIn, mayInvite, async (c) => {
        const me = c.get('me')
        const fields = await readFields(c)
        const contact = readContact(fields.contact)
        if (!contact) return refuse(c, { error: 'bad_contact' })
        const role = CAN_INVITE[me.role].find((allowed) => allowed === fields.role)
        if (!role) return refuse(c, { error: 'not_allowed' })
        if (isTaken(db, me, contact, new Date())) return refuse(c, { error: 'already_in_team' })
        return answerWithLink(c, role, contact)
      })

      // A link that was sent to the wrong number must be possible to cancel.
      .delete('/api/team/links/:id{[0-9]+}', signedIn, mayInvite, (c) => {
        const me = c.get('me')
        db.delete(invites)
          .where(and(eq(invites.id, Number(c.req.param('id'))), eq(invites.venueId, me.venue.id), inArray(invites.role, CAN_INVITE[me.role])))
          .run()
        return c.json(readTeam(db, me, new Date()))
      })

      // BR-26: somebody in the team forgot their password.
      .post('/api/team/people/:id{[0-9]+}/links', signedIn, mayInvite, (c) => {
        const me = c.get('me')
        const person = findPerson(db, me.venue.id, Number(c.req.param('id')))
        if (!person || !CAN_INVITE[me.role].includes(person.role)) return refuse(c, { error: 'not_allowed' })
        return answerWithLink(c, person.role, { email: person.email, phone: person.phone } as Contact)
      })

      .delete('/api/team/people/:id{[0-9]+}', signedIn, mayInvite, (c) => {
        const me = c.get('me')
        const person = findPerson(db, me.venue.id, Number(c.req.param('id')))
        if (person && !CAN_INVITE[me.role].includes(person.role)) return refuse(c, { error: 'not_allowed' })
        if (person) {
          removePerson(db, me.venue.id, person)
          live.changed(me.venue.id) // their open board notices at once that it is over
        }
        return c.json(readTeam(db, me, new Date())) // also when a colleague was faster
      })
  )
}
