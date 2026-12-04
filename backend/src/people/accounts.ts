import { eq } from 'drizzle-orm'
import type { Db, Queries } from '../db/client.js'
import { LANGUAGES, users } from '../db/schema.js'
import { contactText, type Contact } from './contact.js'
import type { Language, Refusal } from './contract.js'
import { createGuessLimit } from './guesses.js'
import { isPassword, NOBODYS_HASH } from './password.js'

export const findAccount = (db: Queries, { email, phone }: { email: string | null; phone: string | null }) =>
  db
    .select()
    .from(users)
    .where(email !== null ? eq(users.email, email) : eq(users.phone, phone ?? ''))
    .get()

export const readLanguage = (value: unknown): Language | undefined => LANGUAGES.find((language) => language === value)

/** The only way to check a password, so that guessing is slow everywhere (BR-26). */
export function createPasswordCheck(db: Db) {
  const guesses = createGuessLimit()

  return async function checkPassword(contact: Contact, password: unknown): Promise<{ accountId: number } | Refusal> {
    if (typeof password !== 'string' || password === '') return { error: 'wrong' } // a slip of the finger and not a guess
    const minutes = guesses.minutesToWait(contactText(contact), Date.now())
    if (minutes > 0) return { error: 'wait', minutes }

    const account = findAccount(db, contact)
    const right = await isPassword(password, account?.passwordHash ?? NOBODYS_HASH)
    if (!account || !right) return { error: 'wrong' } // the same answer for a wrong password and for nobody
    guesses.wasRight(contactText(contact))
    return { accountId: account.id }
  }
}
export type CheckPassword = ReturnType<typeof createPasswordCheck>
