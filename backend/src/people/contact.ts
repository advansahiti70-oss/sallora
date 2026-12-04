/** What somebody signs in with: an email address or a phone number, always stored in the same spelling. */
export type Contact = { email: string; phone: null } | { email: null; phone: string }

/**
 * Reads an email address or phone number the way people type it: "Ana@Example.com ", "044 123 456", "+383 (0)44/123-456".
 * Null means that it is neither.
 */
export function readContact(written: unknown): Contact | null {
  if (typeof written !== 'string') return null
  const text = written.trim().toLowerCase()
  if (text.includes('@')) return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(text) && text.length <= 254 ? { email: text, phone: null } : null
  if (/\p{L}/u.test(text)) return null

  const digits = text
    .replace('(0)', '')
    .replace(/[^\d+]/g, '') // also the invisible characters that come along when a number is copied
    .replace(/^00/, '+')
    .replace(/^0(4\d{7})$/, '+383$1') // a mobile number as people write it in Kosovo: 044 123 456
    .replace(/^0(7\d{7})$/, '+389$1') // and in North Macedonia: 070 123 456
    .replace(/^(38[39]\d{8})$/, '+$1')
    .replace(/^\+(38[39])0/, '+$1')
  return /^\+[1-9]\d{7,14}$/.test(digits) ? { email: null, phone: digits } : null
}

/** For the screen, and as the one name of an account. */
export const contactText = ({ email, phone }: { email: string | null; phone: string | null }): string => phone ?? email ?? ''
