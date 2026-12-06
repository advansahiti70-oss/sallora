import { and, eq, inArray } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import type { Live } from '../board/live.js'
import type { Db } from '../db/client.js'
import { invites } from '../db/schema.js'
import { readFields } from '../json.js'
import { readContact, type Contact } from '../people/contact.js'
import type { NewLink, Role, Team } from '../people/contract.js'
import { makeInvite, stillWorks } from '../people/invites.js'
import { CAN_INVITE, onlyFor } from '../people/roles.js'
import type { SignedInEnv } from '../people/signed-in.js'
import { findPerson, isTaken, readTeam, removePerson } from '../people/team.js'
import { refuse } from '../refuse.js'

/**
 * The team of a venue, for the owner and the managers (BR-24, BR-26, BR-27). Every change answers with the new team.
 * The ids in these addresses are looked for in the venue of whoever asks: an id from another venue is answered with 404.
 */
export function teamRoutes({ db, live }: { db: Db; live: Live }) {
  const mayLookAfter = onlyFor(db, 'lookAfterTeam') // owner, manager

  const answerWithLink = (c: Context<SignedInEnv>, role: Role, contact: Contact) => {
    const me = c.get('me')
    const link = makeInvite(db, { venueId: me.venue.id, role, contact, invitedBy: me.user.id }, new Date())
    const answer: { link: NewLink; team: Team } = { link, team: readTeam(db, me, new Date()) }
    return c.json(answer, 201)
  }

  return (
    new Hono<SignedInEnv>()
      .get('/api/team', mayLookAfter, (c) => c.json(readTeam(db, c.get('me'), new Date())))

      .post('/api/team/links', mayLookAfter, async (c) => {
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
      .delete('/api/team/links/:id{[0-9]+}', mayLookAfter, (c) => {
        const me = c.get('me')
        const now = new Date()
        const { changes } = db
          .delete(invites)
          .where(
            and(
              eq(invites.id, Number(c.req.param('id'))),
              eq(invites.venueId, me.venue.id),
              inArray(invites.role, CAN_INVITE[me.role]),
              stillWorks(now),
            ),
          )
          .run()
        // Used, too old, cancelled by a colleague, or a link of another venue or of a role this person has no say in.
        if (changes === 0) return refuse(c, { error: 'link_over' })
        return c.json(readTeam(db, me, now))
      })

      // BR-26: somebody in the team forgot their password.
      .post('/api/team/people/:id{[0-9]+}/links', mayLookAfter, (c) => {
        const me = c.get('me')
        const person = findPerson(db, me.venue.id, Number(c.req.param('id')))
        if (!person) return refuse(c, { error: 'not_in_team' })
        if (!CAN_INVITE[me.role].includes(person.role)) return refuse(c, { error: 'not_allowed' })
        return answerWithLink(c, person.role, { email: person.email, phone: person.phone } as Contact)
      })

      .delete('/api/team/people/:id{[0-9]+}', mayLookAfter, (c) => {
        const me = c.get('me')
        const person = findPerson(db, me.venue.id, Number(c.req.param('id')))
        if (!person) return refuse(c, { error: 'not_in_team' }) // somebody of another venue, or a colleague was faster
        if (!CAN_INVITE[me.role].includes(person.role)) return refuse(c, { error: 'not_allowed' })
        removePerson(db, me.venue.id, person)
        live.changed(me.venue.id) // their open board notices at once that it is over
        return c.json(readTeam(db, me, new Date()))
      })
  )
}
