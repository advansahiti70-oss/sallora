import { createHash } from 'node:crypto'

/** Keys are stored only like this, so a copied database opens no doors (see docs/data-model.md). */
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex')
