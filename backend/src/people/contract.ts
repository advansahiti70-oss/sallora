/**
 * What the app and the back end say to each other about people: signing up and in, invite links, the team
 * (BR-24 to BR-27), and the venue's settings. Only types, like board/contract.ts.
 */

export type Language = 'sq' | 'mk' | 'en'
export type Role = 'owner' | 'manager' | 'waiter' | 'installer' | 'support'
export type Country = 'XK' | 'MK'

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
  /** The waiting time and the clearing time (BR-09, BR-10). False means: no settings page. */
  canChangeSettings: boolean
}

/** What a café owner fills in to start a free pilot (BR-18). `language` is the one the page was in. */
export type SignUp = {
  venue: string
  city: string
  country: Country
  name: string
  contact: string
  password: string
  language?: Language
}

/** The fields of the sign-up form, also the ones the back end can complain about. */
export type SignUpField = keyof Omit<SignUp, 'language'>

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

/** The timers of a venue, in whole minutes. One value for every table in v1 (BR-09). */
export type Settings = {
  /** BR-09: a seated table nobody has visited for this long turns Waiting. */
  waitingMinutes: number
  /** BR-10: a table that needs clearing calls for somebody after this long. */
  clearingMinutes: number
}
export type SettingsField = keyof Settings

/** The settings, and what each of them may be. The form checks the same limits as the back end. */
export type SettingsPage = { settings: Settings; limits: Record<SettingsField, { min: number; max: number }> }

/** Why the back end says no. The front end has a sentence for each. */
export type Refusal =
  | { error: 'wrong' } // this contact and this password don't belong together
  | { error: 'wait'; minutes: number } // BR-26: too many wrong passwords
  | { error: 'which_venue'; venues: { id: number; name: string }[] } // somebody with two jobs
  | { error: 'bad_contact' }
  | { error: 'bad_name' }
  | { error: 'bad_venue' }
  | { error: 'bad_city' }
  | { error: 'bad_country' }
  | { error: 'password_too_short' }
  | { error: 'password_too_easy' }
  | { error: 'already_registered' } // this email address or phone number has an account: sign in instead
  | { error: 'link_over' } // used, older than 7 days, or cancelled
  | { error: 'already_in_team' }
  | { error: 'not_in_team' } // an id from somebody else's team, or one that is gone
  | { error: 'out_of_range'; field: SettingsField; min: number; max: number } // BR-09, BR-10
  | { error: 'nothing_to_change' }
  | { error: 'not_allowed' }
  | { error: 'signed_out' }
