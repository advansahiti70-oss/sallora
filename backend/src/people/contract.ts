/**
 * What the app and the back end say to each other about people: signing in, invite links and the team (BR-24 to BR-27).
 * Only types, like board/contract.ts.
 */

export type Language = 'sq' | 'mk' | 'en'
export type Role = 'owner' | 'manager' | 'waiter' | 'installer' | 'support'

/** Who is signed in here, at which venue, and what the roles table in docs/rules-and-flows.md lets them do. */
export type Me = {
  name: string
  role: Role
  venue: string
  language: Language
  /** On my way, Served and Cleared. */
  canTap: boolean
  /** The roles this person invites and removes. Empty means: no team page. */
  canInvite: Role[]
}

/** What an invite link asks for. One email address or phone number has one account, also for somebody with two jobs. */
export type Asks = 'name_and_password' | 'own_password' | 'new_password'

/** What an invite link shows before anybody has typed anything. */
export type Invitation = { venue: string; role: Role; contact: string; asks: Asks }

export type Team = {
  people: {
    id: number
    name: string
    role: Role
    /** The email address or phone number they sign in with. Null when it is none of your business. */
    contact: string | null
    isMe: boolean
    /** Whether you may make them a new link or remove them. */
    canChange: boolean
  }[]
  /** Links that still work. `name` is there when the link is a new password for somebody in the team (BR-26). */
  links: { id: number; role: Role; contact: string; name: string | null; until: string }[]
}

/** A link that was just made. Only a hash of its token is stored, so this is the one moment when anybody can see it. */
export type NewLink = { token: string; contact: string; until: string }

/** Why the back end says no. The front end has a sentence for each. */
export type Refusal =
  | { error: 'wrong' } // this contact and this password don't belong together
  | { error: 'wait'; minutes: number } // BR-26: too many wrong passwords
  | { error: 'which_venue'; venues: { id: number; name: string }[] } // somebody with two jobs
  | { error: 'bad_contact' }
  | { error: 'bad_name' }
  | { error: 'password_too_short' }
  | { error: 'password_too_easy' }
  | { error: 'link_over' } // used, older than 7 days, or cancelled
  | { error: 'already_in_team' }
  | { error: 'not_allowed' }
  | { error: 'signed_out' }
