import { createHash, randomBytes } from 'node:crypto'

/**
 * A key nobody can guess, for an invite link or a signed-in phone. Only letters and digits, because chat apps can cut
 * or format a link at other signs.
 */
export const newToken = (): string => randomBytes(24).toString('hex')

/** Keys are stored only like this, so a copied database opens no doors (see docs/data-model.md). */
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex')
