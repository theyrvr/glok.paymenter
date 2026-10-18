import { randomBytes, createHash } from 'node:crypto'

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

export function randomString(len: number): string {
  const bytes = randomBytes(len)
  let out = ''
  for (let i = 0; i < len; i++) out += ALPHABET[bytes[i] % 62]
  return out
}

/** Stripe-style prefixed ids: pay_3kXy..., evt_..., pa_... */
export const id = (prefix: string) => `${prefix}_${randomString(24)}`

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
