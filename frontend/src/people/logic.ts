import type { SettingsField, SettingsPage, SignUp, SignUpField } from '@sallora/backend/contract'
import type { Problem } from '../call.ts'
import { fill, type Messages } from '../i18n/messages.ts'

const NO_BREAK_SPACE = String.fromCharCode(160)

/** +38344123456 is +383 44 123 456 on the screen, and stays on one line. An email address stays as it is. */
export const showContact = (contact: string) =>
  contact.replace(/^(\+38[39])(\d\d)(\d{3})(\d{3})$/, ['$1', '$2', '$3', '$4'].join(NO_BREAK_SPACE))

/** The last day of a link: 11 dhjetor, 11 декември, 11 December. By hand, because Chrome can't write dates in Albanian or Macedonian. */
export function day(written: string, t: Messages): string {
  const date = new Date(written)
  return `${date.getDate()}${NO_BREAK_SPACE}${t.months.split(' ')[date.getMonth()]}`
}

/** The token stands behind the #. Browsers keep that part to themselves, so it is in nobody's log files. */
export const inviteUrl = (origin: string, token: string) => `${origin}/invite#${token}`
export const tokenIn = (hash: string) => hash.match(/^#([\da-z]+)/i)?.[1] ?? '' // without the full stop of the sentence it stood in

/** What we say when something didn't work. */
export function complaint(problem: Problem, t: Messages): string {
  switch (problem.error) {
    case 'wrong':
      return t.wrongPassword
    case 'wait':
      return fill(t.tooManyTries, { m: problem.minutes })
    case 'bad_contact':
      return t.badContact
    case 'bad_name':
      return t.badName
    case 'bad_venue':
      return t.badVenue
    case 'bad_city':
      return t.badCity
    case 'bad_country':
      return t.badCountry
    case 'password_too_short':
      return t.passwordTooShort
    case 'password_too_easy':
      return t.passwordTooEasy
    case 'already_registered':
      return t.alreadyRegistered
    case 'already_in_team':
      return t.alreadyInTeam
    case 'link_over':
      return t.linkOver
    case 'not_in_team':
      return t.notInTeam
    case 'out_of_range':
      return fill(t.outOfRange, { min: problem.min, max: problem.max })
    case 'not_allowed':
      return t.notAllowedHere
    case 'no_connection':
      return t.noConnectionNow
    default:
      return t.tapFailed
  }
}

/** Which field of a form a refusal of the back end is about, so that it shows right under it. */
export function fieldOf(problem: Problem): SignUpField | SettingsField | null {
  switch (problem.error) {
    case 'bad_venue':
      return 'venue'
    case 'bad_city':
      return 'city'
    case 'bad_country':
      return 'country'
    case 'bad_name':
      return 'name'
    case 'bad_contact':
    case 'already_registered':
      return 'contact'
    case 'password_too_short':
    case 'password_too_easy':
      return 'password'
    case 'out_of_range':
      return problem.field
    default:
      return null
  }
}

/** What somebody typed, with the spaces tidied up, the way the back end reads it. */
const words = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')
const fits = (text: string, shortest: number, longest: number) => text.length >= shortest && text.length <= longest
/** An email address, or something with the digits of a phone number. The back end has the last word. */
const looksLikeContact = (text: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) || (/^[\d\s+()/.-]+$/.test(text) && text.replace(/\D/g, '').length >= 8)

/**
 * The sign-up form, checked before it is sent: one problem per field, in the order of the form. The same limits as
 * backend/src/people/sign-up.ts. Whether a password is easy to guess, or the contact has an account, only the back end knows.
 */
export function checkSignUp(fields: Partial<Record<keyof SignUp, unknown>>): Partial<Record<SignUpField, Problem>> {
  const found: Partial<Record<SignUpField, Problem>> = {}
  if (!fits(words(fields.venue), 2, 60)) found.venue = { error: 'bad_venue' }
  if (!fits(words(fields.city), 2, 40)) found.city = { error: 'bad_city' }
  if (fields.country !== 'XK' && fields.country !== 'MK') found.country = { error: 'bad_country' }
  if (!fits(words(fields.name), 1, 40)) found.name = { error: 'bad_name' }
  if (!looksLikeContact(words(fields.contact))) found.contact = { error: 'bad_contact' }
  if (typeof fields.password !== 'string' || fields.password.length < 8) found.password = { error: 'password_too_short' }
  return found
}

/** One field of the settings: a whole number within its limits (BR-09, BR-10), or the problem with it. */
export function checkMinutes(field: SettingsField, written: string, limits: SettingsPage['limits']): number | Problem {
  const value = Number(written.trim())
  const { min, max } = limits[field]
  if (written.trim() === '' || !Number.isInteger(value) || value < min || value > max) return { error: 'out_of_range', field, min, max }
  return value
}
