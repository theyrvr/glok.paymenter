import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { env } from '../env.js'

function keys(): Map<number, Buffer> {
  const out = new Map<number, Buffer>()
  for (const [n, b64] of env.ENCRYPTION_KEYS) {
    const k = Buffer.from(b64, 'base64')
    if (k.length !== 32) throw new Error(`${n === 1 ? 'ENCRYPTION_KEY' : `ENCRYPTION_KEY_V${n}`} must be 32 bytes base64`)
    out.set(n, k)
  }
  return out
}

function key(n: number): Buffer {
  const k = keys().get(n)
  if (!k) throw new Error(`Encrypted with key ${n}, but ENCRYPTION_KEY${n === 1 ? '' : `_V${n}`} is not set`)
  return k
}

/**
 * What a ciphertext belongs to, bound as AAD: a blob copied to another row, org or column no longer decrypts.
 * Ex.: bound('provider_accounts', org_id, account_id, 'credentials')
 */
export const bound = (table: string, orgId: string, rowId: string, column: string) => `${table}:${orgId}:${rowId}:${column}`

/**
 * AES-256-GCM → "v2.<key n>.<iv>.<tag>.<ciphertext>" (base64url parts), with the newest key and `aad` bound.
 * Older blobs are "v1.<iv>.<tag>.<ciphertext>": key 1, no AAD. They keep decrypting until `npm run db:reencrypt`.
 */
export function encrypt(plain: unknown, aad: string): string {
  const n = Math.max(...keys().keys())
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(n), iv)
  c.setAAD(Buffer.from(aad, 'utf8'))
  const data = Buffer.concat([c.update(JSON.stringify(plain), 'utf8'), c.final()])
  return ['v2', String(n), iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.')
}

export function decrypt<T = Record<string, string>>(blob: string, aad: string): T {
  const parts = blob.split('.')
  const [n, iv, tag, data] = parts[0] === 'v2' ? [Number(parts[1]), ...parts.slice(2)] : [1, ...parts.slice(1)]
  const d = createDecipheriv('aes-256-gcm', key(n as number), Buffer.from(iv as string, 'base64url'))
  if (parts[0] === 'v2') d.setAAD(Buffer.from(aad, 'utf8'))
  d.setAuthTag(Buffer.from(tag as string, 'base64url'))
  return JSON.parse(Buffer.concat([d.update(Buffer.from(data as string, 'base64url')), d.final()]).toString('utf8'))
}

export const isEncrypted = (s: string) => s.startsWith('v1.') || s.startsWith('v2.')

/** True when the blob is not yet on the newest key with AAD (what db:reencrypt rewrites) */
export const needsReencrypt = (s: string) => !s.startsWith(`v2.${Math.max(...keys().keys())}.`)

/**
 * For short secrets (webhook tokens). Rows written before they were encrypted still hold the plain value:
 * it is returned as is until db:reencrypt seals it. Random tokens never contain a dot, so they can't look encrypted.
 */
export const openSecret = (stored: string, aad: string) => (isEncrypted(stored) ? decrypt<string>(stored, aad) : stored)

export const hmacHex = (secret: string, payload: string) => createHmac('sha256', secret).update(payload).digest('hex')

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}
