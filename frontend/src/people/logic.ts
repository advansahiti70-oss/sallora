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
    case 'password_too_short':
      return t.passwordTooShort
    case 'password_too_easy':
      return t.passwordTooEasy
    case 'already_in_team':
      return t.alreadyInTeam
    case 'link_over':
      return t.linkOver
    default:
      return t.tapFailed
  }
}
