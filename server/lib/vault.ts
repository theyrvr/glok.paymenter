import { createHash, createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto'
import type { Environment } from '../providers/types.js'
import { redis } from './redis.js'

// Client of SuyPay's own card vault (vault/ in this repo, a separate Vercel project with its own database and keys).
// The buyer types the card into the vault's frame (suy.js), which hands back a token (tok_...). SuyPay keeps only
// that id and what is safe to show. To charge, the request to the account goes through the vault's proxy with
// expressions in place of the card data; the vault fills them in, so the number never reaches this app (PCI SAQ A
// for the app; the vault is the cardholder data environment). Requests are signed with the app's Ed25519 key and
// every answer must carry the vault's signature.
export const CVC_TTL_MS = 60 * 60_000

const cfg = (env: Environment) => {
  const live = env === 'production'
  const pick = (name: string) => (live ? process.env[name] : process.env[`${name}_TEST`] || process.env[name])
  return { url: pick('VAULT_URL')?.replace(/\/$/, ''), appKey: pick('VAULT_APP_PRIVATE_KEY'), vaultKey: pick('VAULT_SIGNING_PUBLIC_KEY') }
}

export const vaultConfigured = (env: Environment) => { const c = cfg(env); return !!(c.url && c.appKey && c.vaultKey) }

export class VaultError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message) }
}

const keys = new Map<string, KeyObject>()
const keyOf = (b64: string, kind: 'private' | 'public') => {
  let k = keys.get(b64)
  if (!k) {
    const der = Buffer.from(b64, 'base64')
    k = kind === 'private' ? createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }) : createPublicKey({ key: der, format: 'der', type: 'spki' })
    keys.set(b64, k)
  }
  return k
}
const sha = (s: string) => createHash('sha256').update(s).digest('base64url')

async function call(env: Environment, method: string, path: string, body?: unknown, timeoutMs = 15_000) {
  const c = cfg(env)
  if (!c.url || !c.appKey || !c.vaultKey) throw new VaultError('Cofre de cartões não configurado.', 503, 'vault_not_configured')
  const text = body === undefined ? '' : JSON.stringify(body)
  const ts = String(Math.floor(Date.now() / 1000))
  const signature = sign(null, Buffer.from(`${ts}.${method}.${path}.${sha(text)}`), keyOf(c.appKey, 'private')).toString('base64url')
  let res: Response
  try {
    res = await fetch(`${c.url}${path}`, {
      method, body: text || undefined, signal: AbortSignal.timeout(timeoutMs),
      headers: { 'content-type': 'application/json', 'x-suy-timestamp': ts, 'x-suy-signature': signature },
    })
  } catch (e) {
    throw new VaultError((e as Error).name === 'TimeoutError' ? 'O cofre de cartões demorou demais.' : 'O cofre de cartões não respondeu.', 503, 'vault_unavailable')
  }
  const out = await res.text()
  // an answer the vault didn't sign is not trusted, whatever it says
  const vts = res.headers.get('x-suy-vault-timestamp') ?? '', vsig = res.headers.get('x-suy-vault-signature') ?? ''
  const signed = /^\d+$/.test(vts) && Math.abs(Date.now() / 1000 - Number(vts)) <= 300 && !!vsig
    && verify(null, Buffer.from(`${vts}.${sha(out)}`), keyOf(c.vaultKey, 'public'), Buffer.from(vsig, 'base64url'))
  if (!signed) throw new VaultError('Resposta do cofre sem assinatura válida.', 502, 'vault_unavailable')
  const json = out ? JSON.parse(out) : null
  if (!res.ok) throw new VaultError(json?.error?.message ?? `cofre respondeu ${res.status}`, res.status, json?.error?.code)
  return json
}

/** The vault's id for a SuyPay company in one mode */
export const vaultMerchant = (orgId: string, mode: 'test' | 'live') => `${mode}_${orgId}`

type VaultMerchant = { publishable_key: string; allowed_origins: string[] }

/** The company in the vault (created on first use): its publishable key and the sites that may show its card fields */
async function merchantOf(env: Environment, merchant: string): Promise<VaultMerchant> {
  const cacheKey = `vaultm:${merchant}`
  const cached = await redis().get(cacheKey).catch(() => null)
  if (cached) return JSON.parse(cached)
  const m = await call(env, 'POST', '/v1/merchants', { id: merchant })
  const out = { publishable_key: m.publishable_key, allowed_origins: m.allowed_origins ?? [] }
  await redis().set(cacheKey, JSON.stringify(out), 'EX', 86400).catch(() => null)
  return out
}

/**
 * Only these sites may hold the company's card fields (the vault sets frame-ancestors and checks the origin of each
 * token). Empty: any site. SuyPay's own payment page is always added by the caller.
 */
export async function setAllowedOrigins(env: Environment, merchant: string, origins: string[]) {
  const m = await call(env, 'POST', '/v1/merchants', { id: merchant, allowed_origins: origins })
  const out = { publishable_key: m.publishable_key, allowed_origins: m.allowed_origins ?? [] }
  await redis().set(`vaultm:${merchant}`, JSON.stringify(out), 'EX', 86400).catch(() => null)
  return out
}

/** What a merchant's page needs to show the card fields */
export async function vaultPublicConfig(env: Environment, merchant: string) {
  const c = cfg(env)
  if (!vaultConfigured(env)) return null
  const m = await merchantOf(env, merchant)
  return { provider: 'suypay', url: c.url!, script: `${c.url}/elements/v1/suy.js`, publishable_key: m.publishable_key, allowed_origins: m.allowed_origins }
}

export interface VaultCardInfo {
  tokenId: string
  brand: string | null
  bin: string | null
  last4: string
  expMonth: number
  expYear: number
  fingerprint: string | null
  createdAt: string
  cvcExpiresAt: string | null
}

/** The safe part of a vault card of this merchant (a card of another merchant is "not found") */
export async function readCard(env: Environment, merchant: string, tokenId: string): Promise<VaultCardInfo> {
  const c = await call(env, 'GET', `/v1/cards/${encodeURIComponent(tokenId)}?merchant=${encodeURIComponent(merchant)}`)
  if (c.deleted) throw new VaultError('Esse cartão foi apagado.', 404)
  return {
    tokenId: c.id, brand: c.brand, bin: c.bin, last4: c.last4, expMonth: c.exp_month, expYear: c.exp_year,
    fingerprint: c.fingerprint, createdAt: c.created_at, cvcExpiresAt: c.cvc_expires_at,
  }
}

export async function deleteCard(env: Environment, merchant: string, tokenId: string) {
  await call(env, 'DELETE', `/v1/cards/${encodeURIComponent(tokenId)}?merchant=${encodeURIComponent(merchant)}`)
    .catch((e) => { if (!(e instanceof VaultError && e.status === 404)) throw e })
}

/** PCI DSS 3.3.1: the CVC goes away as soon as a charge is approved */
export async function releaseCvc(env: Environment, merchant: string, tokenId: string) {
  await call(env, 'DELETE', `/v1/cards/${encodeURIComponent(tokenId)}/cvc?merchant=${encodeURIComponent(merchant)}`)
}

const expr = (tokenId: string, field: string) => `{{vault:${tokenId}:${field}}}`

/** Expressions the vault proxy turns into the card data. Month always 2 digits; year with 4 digits and with 2. */
export const cardExpressions = (tokenId: string, withCvc: boolean) => ({
  number: expr(tokenId, 'number'),
  expMonth: expr(tokenId, 'exp_month'),
  expYear: expr(tokenId, 'exp_year'),
  expYear2: expr(tokenId, 'exp_year2'),
  cvc: withCvc ? expr(tokenId, 'cvc') : null,
})

/**
 * Send a request to an account through the vault proxy. The vault answers with the account's status and body (card
 * numbers blanked), turned back into a Response here. `merchant` comes from the request: the vault checks the card
 * in the expressions belongs to it.
 */
export async function proxyFetch(env: Environment, url: string, init: RequestInit & { vaultMerchant?: string }) {
  const merchant = init.vaultMerchant
  if (!merchant) throw new VaultError('Cobrança com cartão salvo sem a empresa do cartão.', 400)
  const headers = Object.fromEntries(new Headers(init.headers as HeadersInit).entries())
  const r = await call(env, 'POST', '/v1/proxy', { merchant, url, method: init.method ?? 'POST', headers, body: typeof init.body === 'string' ? init.body : undefined }, 30_000)
  return new Response(r.body, { status: r.status, headers: r.headers })
}
