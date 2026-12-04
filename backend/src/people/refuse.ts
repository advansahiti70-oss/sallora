import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Refusal } from './contract.js'

const STATUS: Record<Refusal['error'], ContentfulStatusCode> = {
  bad_contact: 400,
  bad_name: 400,
  password_too_short: 400,
  password_too_easy: 400,
  wrong: 401,
  signed_out: 401,
  not_allowed: 403,
  link_over: 404,
  which_venue: 409,
  already_in_team: 409,
  wait: 429,
}

/** Says no, with a word the front end has a sentence for. */
export const refuse = (c: Context, refusal: Refusal) => c.json(refusal, STATUS[refusal.error])
