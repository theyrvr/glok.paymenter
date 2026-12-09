import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

// Versioned, self-describing hashes leave room for stronger parameters later.
// Keep the accepted parameters fixed when verifying to prevent a corrupted
// database value from requesting unbounded memory or CPU.
const N = 32768
const r = 8
const p = 3
const maxmem = 64 * 1024 * 1024
const KEY_BYTES = 32
const SALT_BYTES = 16
const MAX_PASSWORD_BYTES = 1024
const PREFIX = 'scrypt$32768$8$3'

function validPasswordInput(password: string) {
  return Buffer.byteLength(password, 'utf8') <= MAX_PASSWORD_BYTES
}

async function key(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_BYTES, { N, r, p, maxmem }, (error, derived) => {
      if (error) reject(error)
      else resolve(derived)
    })
  })
}

/** Hash a password without normalizing or truncating it. Policy belongs at the endpoint. */
export async function hashPassword(password: string): Promise<string> {
  if (!validPasswordInput(password)) throw new RangeError('Password is too long')
  const salt = randomBytes(SALT_BYTES)
  const hash = await key(password, salt)
  return `${PREFIX}$${salt.toString('hex')}$${hash.toString('hex')}`
}

/** Return false for unsupported or malformed database values. */
export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  if (!validPasswordInput(password)) return false
  const match = /^scrypt\$32768\$8\$3\$([0-9a-f]{32})\$([0-9a-f]{64})$/.exec(encoded)
  if (!match) return false
  const actual = await key(password, Buffer.from(match[1], 'hex'))
  return timingSafeEqual(actual, Buffer.from(match[2], 'hex'))
}
