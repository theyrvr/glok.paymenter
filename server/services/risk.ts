import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { env } from '../env.js'
import { sql } from '../lib/db.js'
import { ApiError } from '../lib/errors.js'
import { redis } from '../lib/redis.js'
import type { Mode } from './routing.js'

/*
 * Protection against fraud and money laundering, checked before any account is asked to charge (processPayment).
 *
 * The money never passes through SuyPay, and each connected account runs its own KYC and monitoring. What SuyPay
 * adds is what only it can see: the same buyer, card or network address across every account a company connected.
 *
 * - Always on, in live mode: card testing (many declined cards from one address, one buyer or one link) is cut off.
 * - The company's own rules: a ceiling per charge, per buyer per day (count and amount), a blocklist of CPF/CNPJ,
 *   e-mails and IPs, and optionally blocking every sale the signals below mark as high risk.
 * - Signals, stored on the payment (`risk`) and shown in the panel: a buyer paying many times a day, one address
 *   paying for many different buyers, one buyer trying many cards, an amount far above what the company sells.
 * - A suspended company (platform decision, scripts/org-suspend.ts) charges nothing until it is lifted.
 *
 * Blocklist values are kept only as an HMAC (with a short hint to show), never in clear.
 */

export const riskSettingsSchema = z.object({
  /** largest charge, in cents */
  max_amount: z.number().int().min(100).max(100_000_000).nullable().optional(),
  /** charges the same buyer can try in 24 hours */
  payer_daily_count: z.number().int().min(1).max(1000).nullable().optional(),
  /** total the same buyer can be charged in 24 hours, in cents */
  payer_daily_amount: z.number().int().min(100).max(1_000_000_000).nullable().optional(),
  /** refuse a sale the signals mark as high risk, instead of only flagging it */
  block_high_risk: z.boolean().optional(),
}).strict()
export type RiskSettings = z.infer<typeof riskSettingsSchema>

export type RiskFlag = 'payer_velocity' | 'shared_ip' | 'many_cards' | 'unusual_amount'
export type Risk = { level: 'normal' | 'elevated' | 'high'; flags: RiskFlag[]; blocked?: string }

export const FLAG_TEXT: Record<RiskFlag, string> = {
  payer_velocity: 'O mesmo comprador tentou muitas cobranças nas últimas 24 horas.',
  shared_ip: 'O mesmo endereço de internet pagou por muitos compradores diferentes hoje.',
  many_cards: 'O mesmo comprador tentou vários cartões diferentes hoje.',
  unusual_amount: 'O valor está muito acima do que a empresa costuma vender.',
}

// Fixed platform limits: what card testing looks like. Not configurable on purpose.
const CARD_FAILS_PER_IP_HOUR = 5
const CARD_FAILS_PER_PAYER_DAY = 5
const CARD_FAILS_PER_LINK = 3
// Signal thresholds
const PAYER_TRIES_DAY = 6
const PAYERS_PER_IP_DAY = 5
const CARDS_PER_PAYER_DAY = 3
const UNUSUAL_MULTIPLE = 10
const DAY = 86400

export const BLOCK_KINDS = ['document', 'email', 'ip'] as const
export type BlockKind = (typeof BLOCK_KINDS)[number]

export function normalize(kind: BlockKind, value: string) {
  const v = value.trim().toLowerCase()
  return kind === 'document' ? v.replace(/\D/g, '') : v
}

/** Keyed hash: a CPF has few enough possibilities that a plain hash could be reversed by brute force */
export const blockHash = (orgId: string, kind: BlockKind, value: string) =>
  createHmac('sha256', env.ENCRYPTION_KEY).update(`risk:${orgId}:${kind}:${normalize(kind, value)}`).digest('hex')

/** What the panel shows for a blocked value: enough to recognise it, not enough to read it */
export function blockHint(kind: BlockKind, value: string) {
  const v = normalize(kind, value)
  if (kind === 'document') return v.length === 14 ? `••.•••.•••/${v.slice(8, 12)}-${v.slice(12)}` : `•••.•••.${v.slice(6, 9)}-${v.slice(9)}`
  if (kind === 'email') { const [user, domain] = v.split('@'); return `${user.slice(0, 2)}•••@${domain ?? ''}` }
  return v.includes(':') ? `${v.split(':').slice(0, 3).join(':')}:•••` : `${v.split('.').slice(0, 2).join('.')}.•••.•••`
}

const key = (h: string) => createHmac('sha256', env.ENCRYPTION_KEY).update(h).digest('hex').slice(0, 32)

export async function riskSettings(orgId: string) {
  const [o] = await sql`select risk_settings, suspended_at, suspended_reason from organizations where id = ${orgId}`
  return { settings: (o?.risk_settings ?? {}) as RiskSettings, suspended: o?.suspended_at ? (o.suspended_reason as string | null) ?? '' : null }
}

export const SUSPENDED = 'Esta empresa está suspensa na SuyPay e não pode cobrar nem sacar agora. Fale com o suporte.'

/** At link creation: only what can be decided without the buyer (suspension, the ceiling per charge) */
export async function assertCanCharge(orgId: string, amount: number) {
  const { settings, suspended } = await riskSettings(orgId)
  if (suspended !== null) throw new ApiError(403, 'permission', SUSPENDED, { code: 'org_suspended' })
  if (settings.max_amount && amount > settings.max_amount) throw new ApiError(422, 'invalid_request', `A empresa limitou cada cobrança a ${brl(settings.max_amount)} (Proteção).`, { param: 'amount', code: 'risk_blocked' })
}

const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

type Attempt = { orgId: string; mode: Mode; paymentId: string; method: string; amount: number; document?: string; email?: string; ip?: string | null; card?: string | null }

/**
 * Screen one charge attempt. Returns the risk to store on the payment; `blocked` (a reason for the company, never
 * shown to the buyer) means no account is called and the payment fails with failure_code "risk_blocked".
 */
export async function screen(a: Attempt): Promise<Risk> {
  const { settings, suspended } = await riskSettings(a.orgId)
  const block = (reason: string, flags: RiskFlag[] = []): Risk => ({ level: 'high', flags, blocked: reason })
  if (suspended !== null) return block(SUSPENDED)
  if (settings.max_amount && a.amount > settings.max_amount) return block(`Acima do limite por cobrança da empresa (${brl(settings.max_amount)}).`)

  const doc = a.document ? normalize('document', a.document) : ''
  const email = a.email ? normalize('email', a.email) : ''
  const ip = a.ip?.trim() || ''
  const probes = [doc && ['document', doc], email && ['email', email], ip && ['ip', ip]].filter(Boolean) as [BlockKind, string][]
  if (probes.length) {
    const [hit] = await sql`select kind from risk_blocks where org_id = ${a.orgId} and value_hash in ${sql(probes.map(([k, v]) => blockHash(a.orgId, k, v)))} limit 1`
    if (hit) return block(`O ${hit.kind === 'document' ? 'CPF/CNPJ' : hit.kind === 'email' ? 'e-mail' : 'endereço de internet'} do comprador está na lista de bloqueio da empresa.`)
  }

  const r = redis()
  const scope = `risk:${a.mode}:${a.orgId}`
  const payer = doc || email
  const payerKey = payer ? `${scope}:payer:${key(payer)}` : null

  // card testing, live only: test mode is where people try declined cards on purpose
  if (a.mode === 'live' && a.method === 'card') {
    const [byIp, byPayer, byLink] = await Promise.all([
      ip ? r.get(`risk:cardfail:ip:${key(ip)}`) : null,
      payer ? r.get(`${scope}:cardfail:${key(payer)}`) : null,
      r.get(`risk:cardfail:pay:${a.paymentId}`),
    ])
    if (Number(byIp) >= CARD_FAILS_PER_IP_HOUR) return block('Muitos cartões recusados a partir do mesmo endereço de internet na última hora (teste de cartões).')
    if (Number(byPayer) >= CARD_FAILS_PER_PAYER_DAY) return block('Muitos cartões recusados para o mesmo comprador hoje (teste de cartões).')
    if (Number(byLink) >= CARD_FAILS_PER_LINK) return block('Este link já teve cartões recusados demais.')
  }

  // velocity: every attempt counts, approved or not. Windows slide: each attempt keeps the last 24 hours open.
  const flags: RiskFlag[] = []
  const m = r.multi()
  if (payerKey) m.hincrby(payerKey, 'n', 1).hincrby(payerKey, 'amount', a.amount).expire(payerKey, DAY)
  if (ip && payer) m.pfadd(`${scope}:ip:${key(ip)}`, key(payer)).expire(`${scope}:ip:${key(ip)}`, DAY)
  if (a.card && payer) m.pfadd(`${scope}:cards:${key(payer)}`, a.card).expire(`${scope}:cards:${key(payer)}`, DAY)
  await m.exec()
  const [tries, payers, cards] = await Promise.all([
    payerKey ? r.hgetall(payerKey) : null,
    ip && payer ? r.pfcount(`${scope}:ip:${key(ip)}`) : 0,
    a.card && payer ? r.pfcount(`${scope}:cards:${key(payer)}`) : 0,
  ])
  const n = Number(tries?.n ?? 0), total = Number(tries?.amount ?? 0)
  if (settings.payer_daily_count && n > settings.payer_daily_count) return block(`O comprador passou do limite de ${settings.payer_daily_count} cobranças por dia da empresa.`, ['payer_velocity'])
  if (settings.payer_daily_amount && total > settings.payer_daily_amount) return block(`O comprador passou do limite de ${brl(settings.payer_daily_amount)} por dia da empresa.`, ['payer_velocity'])
  if (n >= PAYER_TRIES_DAY) flags.push('payer_velocity')
  if (payers >= PAYERS_PER_IP_DAY) flags.push('shared_ip')
  if (cards >= CARDS_PER_PAYER_DAY) flags.push('many_cards')
  const typical = await typicalAmount(a.orgId, a.mode)
  if (typical && a.amount > typical * UNUSUAL_MULTIPLE) flags.push('unusual_amount')

  const level = flags.length >= 2 ? 'high' : flags.length ? 'elevated' : 'normal'
  if (level === 'high' && settings.block_high_risk) return { level, flags, blocked: `Risco alto: ${flags.map((f) => FLAG_TEXT[f].replace(/\.$/, '').toLowerCase()).join('; ')}.` }
  return { level, flags }
}

/** A declined card counts against the address, the buyer and the link it came from */
export async function noteCardDecline(a: Pick<Attempt, 'orgId' | 'mode' | 'paymentId' | 'document' | 'email' | 'ip'>) {
  if (a.mode !== 'live') return
  const payer = a.document ? normalize('document', a.document) : a.email ? normalize('email', a.email) : ''
  const m = redis().multi()
  if (a.ip) m.incr(`risk:cardfail:ip:${key(a.ip.trim())}`).expire(`risk:cardfail:ip:${key(a.ip.trim())}`, 3600)
  if (payer) m.incr(`risk:${a.mode}:${a.orgId}:cardfail:${key(payer)}`).expire(`risk:${a.mode}:${a.orgId}:cardfail:${key(payer)}`, DAY)
  m.incr(`risk:cardfail:pay:${a.paymentId}`).expire(`risk:cardfail:pay:${a.paymentId}`, DAY)
  await m.exec()
}

/** The company's median paid amount over 90 days (with at least 20 sales), cached for an hour */
async function typicalAmount(orgId: string, mode: Mode) {
  const k = `risk:${mode}:${orgId}:median`
  const cached = await redis().get(k)
  if (cached !== null) return Number(cached) || null
  const [row] = await sql`select count(*)::int as n, percentile_cont(0.5) within group (order by amount) as median from payments
    where org_id = ${orgId} and mode = ${mode} and status in ('succeeded', 'partially_refunded', 'refunded') and created_at > now() - interval '90 days'`
  const median = row && row.n >= 20 ? Math.round(Number(row.median)) : 0
  await redis().set(k, String(median), 'EX', 3600)
  return median || null
}
