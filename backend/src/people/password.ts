import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { Contact } from './contact.js'

type Cost = { N: number; r: number; p: number }
/** One of the settings OWASP recommends for scrypt: every guess costs 32 MB of memory and about half a second. */
const COST: Cost = { N: 2 ** 15, r: 8, p: 3 }
const KEY_LENGTH = 32

function stretch(password: string, salt: Buffer, length: number, cost: Cost): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // normalize: "ë" can be typed as one character or as two, and it must be the same password on every keyboard.
    scrypt(password.normalize('NFKC'), salt, length, { ...cost, maxmem: 128 * 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve(key)))
  })
}

/** What is stored instead of the password. The cost is in it, so it can go up later without locking anybody out. */
export async function hashPassword(password: string, cost = COST): Promise<string> {
  const salt = randomBytes(16)
  const key = await stretch(password, salt, KEY_LENGTH, cost)
  return ['scrypt', cost.N, cost.r, cost.p, salt.toString('base64url'), key.toString('base64url')].join('$')
}

export async function isPassword(password: string, stored: string): Promise<boolean> {
  const [kind, N, r, p, salt, key] = stored.split('$')
  if (kind !== 'scrypt' || !salt || !key) return false
  const expected = Buffer.from(key, 'base64url')
  return timingSafeEqual(await stretch(password, Buffer.from(salt, 'base64url'), expected.length, { N: Number(N), r: Number(r), p: Number(p) }), expected)
}

/** Nobody's password. Checking against it takes as long as a real one, so the time of an answer doesn't say who has an account. */
export const NOBODYS_HASH = ['scrypt', COST.N, COST.r, COST.p, 'A'.repeat(22), 'A'.repeat(43)].join('$')

const SHORTEST = 8

const ROWS = ['01234567890', '09876543210', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'qwertzuiop', 'asdfghjkl']
const FIRST_GUESSES = ['password', 'passwort', 'fjalekalimi', 'fjalëkalimi', 'лозинка', 'lozinka', 'sallora', 'qwerty', 'qwertz', 'iloveyou', 'admin', 'welcome']

/** BR-25: at least 8 characters, and not what everybody tries first. Null means that the password is fine. */
export function whatIsWrongWith(password: unknown, { email, phone }: Contact): 'password_too_short' | 'password_too_easy' | null {
  if (typeof password !== 'string' || password.length < SHORTEST) return 'password_too_short'
  const text = password.toLowerCase()
  const easy =
    new Set(text).size < 5 || // 11111111, abababab
    ROWS.some((row) => row.includes(text)) || // 12345678, qwertyui
    FIRST_GUESSES.includes(text.replace(/[^\p{L}]/gu, '')) || // password123, sallora2026!
    (phone !== null && text.replace(/\D/g, '').includes(phone.slice(-8))) || // their own phone number
    (email !== null && (text === email || text === email.split('@')[0]))
  return easy ? 'password_too_easy' : null
}
