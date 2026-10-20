import { randomBytes } from 'node:crypto'
import { allow, audit } from './audit.js'
import { validate } from './card.js'
import { hmac, open, randomId, seal } from './crypto.js'
import { sql } from './db.js'
import { env } from './env.js'
import { dekOf, fingerprintKeyOf, newWrappedDek } from './keys.js'

/** How long the CVC stays (PCI: only until the authorization). The app erases it sooner, right after approval. */
export const CVC_TTL_S = 3600

export const cardAad = (merchant: string, id: string) => `card:${merchant}:${id}`
export const cvcAad = (merchant: string, id: string) => `cvc:${merchant}:${id}`

/** What the app may know about a card: never the number or the CVC */
export const publicCard = (c: any) => ({
  id: c.id, object: 'vault_card', merchant: c.merchant_id, brand: c.brand, bin: c.bin, last4: c.last4, exp_month: c.exp_month, exp_year: c.exp_year,
  fingerprint: c.fingerprint, cvc_expires_at: c.cvc_enc && new Date(c.cvc_expires_at) > new Date() ? c.cvc_expires_at : null,
  created_at: c.created_at, deleted: !!c.deleted_at,
})

export async function ensureMerchant(id: string, allowedOrigins?: string[]) {
  const [found] = await sql`select * from merchants where id = ${id}`
  if (found) {
    if (allowedOrigins) await sql`update merchants set allowed_origins = ${allowedOrigins} where id = ${id}`
    return { id, publishable_key: found.publishable_key, allowed_origins: allowedOrigins ?? found.allowed_origins }
  }
  const dek = randomBytes(32)
  const row = { id, dek_enc: newWrappedDek(id, dek), publishable_key: `pk_${env.MODE}_${randomBytes(24).toString('base64url').replace(/[-_]/g, '')}`, allowed_origins: allowedOrigins ?? [] }
  dek.fill(0)
  const [m] = await sql`insert into merchants ${sql(row)} on conflict (id) do nothing returning *`
  const [cur] = m ? [m] : await sql`select * from merchants where id = ${id}`
  await audit('merchant.create', 'app', true, { merchant: id })
  return { id, publishable_key: cur.publishable_key, allowed_origins: cur.allowed_origins }
}

export type TokenizeResult = { status: number; body: unknown }

/** Browser → vault (from the card fields): the only place a card number comes in */
export async function tokenize(input: any, ip: string | null): Promise<TokenizeResult> {
  const pk = String(input?.publishable_key ?? '')
  if (!(await allow(`ip:${ip ?? '?'}`, 20, 60))) return { status: 429, body: { error: { message: 'Muitas tentativas. Espere um minuto.' } } }
  const [m] = /^pk_(test|live)_\w{20,}$/.test(pk) ? await sql`select * from merchants where publishable_key = ${pk} and disabled_at is null` : []
  if (!m) { await audit('card.tokenize', 'browser', false, { ip, detail: 'unknown publishable key' }); return { status: 401, body: { error: { message: 'Chave pública inválida.' } } } }
  if (!(await allow(`pk:${m.id}`, 600, 60))) return { status: 429, body: { error: { message: 'Muitas tentativas. Espere um minuto.' } } }
  if (m.allowed_origins.length && !m.allowed_origins.includes(String(input?.origin ?? '').toLowerCase())) {
    await audit('card.tokenize', 'browser', false, { merchant: m.id, ip, detail: 'origin not allowed' })
    return { status: 403, body: { error: { message: 'Este site não pode usar estes campos de cartão.' } } }
  }
  const v = validate(input)
  // the reason only, never what was typed: many refusals from one place is how card testing shows up in the trail
  if ('error' in v) {
    await audit('card.tokenize', 'browser', false, { merchant: m.id, ip, detail: `invalid ${v.field}` })
    return { status: 400, body: { error: { message: v.error, field: v.field } } }
  }
  const dek = await dekOf(m.id)
  if (!dek) return { status: 401, body: { error: { message: 'Chave pública inválida.' } } }
  const id = randomId('tok')
  const row = {
    id, merchant_id: m.id, data_enc: seal(dek, JSON.stringify(v.card), cardAad(m.id, id)),
    cvc_enc: v.cvc ? seal(dek, v.cvc, cvcAad(m.id, id)) : null, cvc_expires_at: v.cvc ? new Date(Date.now() + CVC_TTL_S * 1000) : null,
    fingerprint: hmac(await fingerprintKeyOf(), v.card.number), bin: v.card.number.slice(0, 6), last4: v.card.number.slice(-4), brand: v.brand,
    exp_month: v.card.exp_month, exp_year: v.card.exp_year,
  }
  const [c] = await sql`insert into cards ${sql(row)} returning *`
  await audit('card.tokenize', 'browser', true, { merchant: m.id, card: id, ip })
  const out = publicCard(c)
  return { status: 201, body: { id: out.id, card: { brand: out.brand, bin: out.bin, last4: out.last4, exp_month: out.exp_month, exp_year: out.exp_year }, cvc_expires_at: out.cvc_expires_at } }
}

export async function cardOf(merchant: string, id: string) {
  // a disabled merchant's cards can't be read or charged
  const [c] = await sql`select c.* from cards c join merchants m on m.id = c.merchant_id where c.id = ${id} and c.merchant_id = ${merchant} and m.disabled_at is null`
  return c ?? null
}

/** Plain card data, only for the proxy, only in memory */
export async function reveal(c: any, withCvc: boolean) {
  const dek = await dekOf(c.merchant_id)
  if (!dek || !c.data_enc) return null
  const card = JSON.parse(open(dek, c.data_enc, cardAad(c.merchant_id, c.id)).toString('utf8')) as { number: string; exp_month: number; exp_year: number }
  let cvc: string | null = null
  if (withCvc) {
    if (!c.cvc_enc || new Date(c.cvc_expires_at) <= new Date()) return { ...card, cvc: undefined }
    cvc = open(dek, c.cvc_enc, cvcAad(c.merchant_id, c.id)).toString('utf8')
  }
  return { ...card, cvc }
}
