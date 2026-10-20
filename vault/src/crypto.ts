import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'

// AES-256-GCM with a 96-bit random IV and the context bound as AAD: a ciphertext copied to another card, merchant or
// column does not open. Sealed values are "<iv>.<tag>.<ciphertext>" in base64url.
export function seal(key: Buffer, plain: Buffer | string, aad: string) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  c.setAAD(Buffer.from(aad, 'utf8'))
  const data = Buffer.concat([c.update(typeof plain === 'string' ? Buffer.from(plain, 'utf8') : plain), c.final()])
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64url')).join('.')
}

export function open(key: Buffer, sealed: string, aad: string): Buffer {
  const [iv, tag, data] = sealed.split('.').map((p) => Buffer.from(p, 'base64url'))
  const d = createDecipheriv('aes-256-gcm', key, iv)
  d.setAAD(Buffer.from(aad, 'utf8'))
  d.setAuthTag(tag)
  return Buffer.concat([d.update(data), d.final()])
}

/** A key for one purpose, derived from the master key: the master key itself never encrypts card data */
export const derive = (master: Buffer, purpose: string) => Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), `suypay-vault:${purpose}`, 32))

export const hmac = (key: Buffer, data: string) => createHmac('sha256', key).update(data).digest('base64url')

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export const randomId = (prefix: string, bytes = 18) => `${prefix}_${randomBytes(bytes).toString('base64url').replace(/[-_]/g, '').slice(0, 24)}`

/** Overwrite a buffer that held key material or card data once it is no longer needed */
export const wipe = (...bufs: (Buffer | null | undefined)[]) => { for (const b of bufs) b?.fill(0) }
