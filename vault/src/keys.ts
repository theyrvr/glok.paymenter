import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto'
import { derive, open, seal, wipe } from './crypto.js'
import { sql } from './db.js'
import { env } from './env.js'

// Key hierarchy (as in Hyperswitch's card vault):
//   custodian key = custodian 1 XOR custodian 2  →  opens the master key (VAULT_MASTER_KEY_ENC)
//   master key  →  wraps one data key (DEK) per merchant, and the fingerprint key (keyring)
//   merchant DEK  →  encrypts that merchant's cards and CVCs
// Neither custodian half alone says anything about the master key. The master key and the DEKs exist only in the
// memory of a running instance; the database holds them wrapped.
//
// Rotation (scripts/rotate.ts): a new master key goes in VAULT_MASTER_KEY_ENC and the old one in
// VAULT_PREVIOUS_MASTER_KEY_ENC, both opened by the same custodians. Whatever is still wrapped by the old key opens
// with it and is wrapped again by the new one on first use; `npm run rewrap -w vault` does all of it at once.
// Card data itself never needs re-encrypting: only the DEKs that protect it are re-wrapped.

const DEK_TTL_MS = 10 * 60_000

function custodianKey() {
  const k1 = Buffer.from(env.CUSTODIAN_KEY_1, 'base64'), k2 = Buffer.from(env.CUSTODIAN_KEY_2, 'base64')
  if (k1.length !== 32 || k2.length !== 32) throw new Error('custodian keys must be 32 bytes each')
  const custodian = Buffer.alloc(32)
  for (let i = 0; i < 32; i++) custodian[i] = k1[i] ^ k2[i]
  wipe(k1, k2)
  return custodian
}

function openMaster(enc: string) {
  const custodian = custodianKey()
  try {
    const m = open(custodian, enc, 'suypay-vault:master')
    if (m.length !== 32) throw new Error('master key must be 32 bytes')
    return m
  } finally {
    wipe(custodian)
  }
}

let master: Buffer | null = null
let previous: Buffer | null | undefined
const masterKey = () => (master ??= openMaster(env.MASTER_KEY_ENC))
const previousKey = () => (previous === undefined ? (previous = env.PREVIOUS_MASTER_KEY_ENC ? openMaster(env.PREVIOUS_MASTER_KEY_ENC) : null) : previous)

/** Open something wrapped by the master key; `rewrapped` is set when it was still on the previous one */
function unwrap(sealed: string, aad: string): { key: Buffer; rewrapped?: string } {
  try {
    return { key: open(masterKey(), sealed, aad) }
  } catch (e) {
    const old = previousKey()
    if (!old) throw e
    const key = open(old, sealed, aad)
    return { key, rewrapped: seal(masterKey(), key, aad) }
  }
}

/** Card fingerprints: keyed, so a fingerprint can't be turned back into a card number by trying every number */
let fingerprintKey: Buffer | null = null
export async function fingerprintKeyOf() {
  if (fingerprintKey) return fingerprintKey
  const [row] = await sql`select value_enc from keyring where id = 'fingerprint'`
  if (row) {
    const { key, rewrapped } = unwrap(row.value_enc, 'key:fingerprint')
    if (rewrapped) await sql`update keyring set value_enc = ${rewrapped}, rotated_at = now() where id = 'fingerprint'`
    return (fingerprintKey = key)
  }
  // first run: the key the vault always derived from the master key, now kept apart so it survives a rotation
  const key = derive(masterKey(), 'fingerprint')
  await sql`insert into keyring (id, value_enc) values ('fingerprint', ${seal(masterKey(), key, 'key:fingerprint')}) on conflict (id) do nothing`
  return fingerprintKeyOf()
}

const deks = new Map<string, { key: Buffer; at: number }>()

/** A new merchant's DEK, wrapped by the master key for storage */
export function newWrappedDek(merchantId: string, dek: Buffer) {
  return seal(masterKey(), dek, `dek:${merchantId}`)
}

/** The merchant's DEK, or null when it doesn't exist or was disabled. Cached for a few minutes, so disabling holds. */
export async function dekOf(merchantId: string) {
  const cached = deks.get(merchantId)
  if (cached && Date.now() - cached.at < DEK_TTL_MS) return cached.key
  deks.delete(merchantId)
  const [m] = await sql`select dek_enc from merchants where id = ${merchantId} and disabled_at is null`
  if (!m) return null
  const { key, rewrapped } = unwrap(m.dek_enc, `dek:${merchantId}`)
  if (rewrapped) await sql`update merchants set dek_enc = ${rewrapped} where id = ${merchantId}`
  deks.set(merchantId, { key, at: Date.now() })
  return key
}

/** Wrap every DEK and keyring entry still on the previous master key with the current one */
export async function rewrapAll() {
  let rewrapped = 0
  for (const m of await sql`select id, dek_enc from merchants`) {
    const r = unwrap(m.dek_enc, `dek:${m.id}`)
    wipe(r.key)
    if (r.rewrapped) { await sql`update merchants set dek_enc = ${r.rewrapped} where id = ${m.id}`; rewrapped++ }
  }
  for (const k of await sql`select id, value_enc from keyring`) {
    const r = unwrap(k.value_enc, `key:${k.id}`)
    wipe(r.key)
    if (r.rewrapped) { await sql`update keyring set value_enc = ${r.rewrapped}, rotated_at = now() where id = ${k.id}`; rewrapped++ }
  }
  return rewrapped
}

export const appPublicKey: () => KeyObject = (() => { let k: KeyObject | null = null; return () => (k ??= createPublicKey({ key: Buffer.from(env.APP_PUBLIC_KEY, 'base64'), format: 'der', type: 'spki' })) })()
export const signingKey: () => KeyObject = (() => { let k: KeyObject | null = null; return () => (k ??= createPrivateKey({ key: Buffer.from(env.SIGNING_PRIVATE_KEY, 'base64'), format: 'der', type: 'pkcs8' })) })()
