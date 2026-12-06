import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { BoardRefusal } from './board/contract.js'
import type { Refusal } from './people/contract.js'

type No = Refusal | BoardRefusal

const STATUS: Record<No['error'], ContentfulStatusCode> = {
  bad_contact: 400,
  bad_name: 400,
  bad_venue: 400,
  bad_city: 400,
  bad_country: 400,
  password_too_short: 400,
  password_too_easy: 400,
  out_of_range: 400,
  nothing_to_change: 400,
  unknown_tap: 400,
  bad_message: 400,
  wrong: 401,
  signed_out: 401,
  unknown_box: 401,
  not_allowed: 403,
  box_has_no_venue: 403,
  link_over: 404,
  not_in_team: 404,
  unknown_table: 404,
  which_venue: 409,
  already_in_team: 409,
  already_registered: 409,
  not_now: 409,
  wait: 429,
}

/** For whoever calls the API directly, e.g. with curl. The app shows its own sentence, in the language of the person. */
const MESSAGE: Record<Exclude<No['error'], 'wait' | 'out_of_range'>, string> = {
  bad_contact: 'Write an email address, or a phone number like +383 44 123 456.',
  bad_name: 'Write a name, at most 40 characters.',
  bad_venue: 'Write the name of the café or restaurant, 2 to 60 characters.',
  bad_city: 'Write the city, 2 to 40 characters.',
  bad_country: 'The country is XK (Kosovo) or MK (North Macedonia).',
  password_too_short: 'The password needs at least 8 characters (BR-25).',
  password_too_easy: 'That password is easy to guess (BR-25).',
  nothing_to_change: 'Send waitingMinutes, clearingMinutes or both.',
  unknown_tap: 'A tap is on_my_way, served or cleared.',
  bad_message: 'A box sends sentAt, and events with only kind, table, at, state and people (BR-01).',
  wrong: 'This email address or phone number and this password do not belong together.',
  signed_out: 'Sign in first.',
  unknown_box: 'This is not the key of a Sallora Box.',
  not_allowed: 'Your role at this venue may not do this.',
  box_has_no_venue: 'This box is not installed at a venue.',
  link_over: 'This link was used already, is too old, or was cancelled.',
  not_in_team: 'There is nobody with this id in your team.',
  unknown_table: 'Your venue has no table with this number.',
  which_venue: 'You work at more than one venue: say which one.',
  already_in_team: 'This person is in the team already, or invited.',
  already_registered: 'This email address or phone number has a Sallora account already. Sign in instead.',
  not_now: 'This table has nothing to answer right now, or the box is silent (BR-23).',
}

function messageFor(no: No): string {
  if (no.error === 'wait') return `Too many wrong passwords. Try again in ${no.minutes} min (BR-26).`
  if (no.error === 'out_of_range') return `${no.field} is a whole number from ${no.min} to ${no.max}.`
  return MESSAGE[no.error]
}

/** Says no: the status code, a word the front end has a sentence for, and a message for people who read the API. */
export const refuse = (c: Context, no: No) => c.json({ ...no, message: messageFor(no) }, STATUS[no.error])
