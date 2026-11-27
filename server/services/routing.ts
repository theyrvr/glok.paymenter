import { sql } from '../lib/db.js'
import { getProvider, type Method } from '../providers/index.js'
import { approvalRates, getHealth, type Health } from './health.js'
import { walletRouteAccounts } from './wallet-routes.js'

export type Mode = 'test' | 'live'
export type Strategy = 'lowest_cost' | 'priority' | 'availability' | 'approval' | 'fixed'

export interface AccountRow {
  id: string; org_id: string; provider: string; label: string; environment: 'sandbox' | 'production'
  credentials: string; methods: Method[]; fees: Record<string, FeeRule>
  priority: number; enabled: boolean; webhook_secret: string; checkout: 'suypay' | 'provider'
  pix_automatic_status: 'unknown' | 'available' | 'unavailable'; created_at: Date
  /** Omitted for a merchant-connected gateway. A wallet route stays private. */
  account_kind?: 'provider' | 'wallet'
  wallet_id?: string
}

export interface FeeAmount { pct: number; fixed: number; min?: number | null; max?: number | null }
export interface FeeRule extends FeeAmount {
  installments?: Record<string, FeeAmount>
  /** Pix only. The base rule is immediate; a due-date QR may use another rule. */
  with_due?: FeeAmount
  /** Free settled Pix receipts per calendar month, shared by immediate and due-date QR. */
  free_monthly?: number
  /**
   * Smallest charge this account takes for the method, in cents, when the contract differs from the provider's
   * published minimum (a negotiated plan, a raised floor). Replaces the provider's figure; the fee floor still applies.
   */
  minimum_amount?: number | null
}

export interface RuleRow {
  id: string; name: string; position: number; enabled: boolean; strategy: Strategy; accounts: string[]; failover: boolean
  conditions: { methods?: Method[]; min_amount?: number; max_amount?: number; metadata?: Record<string, string> }
}

export interface Candidate {
  account: AccountRow
  estimatedFee: number
  health: Health
  /** Card approval of this account for the company, last 30 days, smoothed (only with the "approval" strategy) */
  approval?: number
}

export interface RouteDecision {
  rule: Pick<RuleRow, 'id' | 'name' | 'strategy' | 'failover'> | null
  strategy: Strategy
  failover: boolean
  candidates: Candidate[]
  excluded: { account_id: string; label: string; reason: string; minimum_amount?: number }[]
}

/** Where an account's minimum comes from: the provider's rule, the merchant's contract, or a fee that would eat the whole charge. */
export type MinimumSource = 'provider' | 'account' | 'installment' | 'fee'
export interface Minimum { amount: number; source: MinimumSource }

/** Beyond this the fee always takes the whole charge (pct of 100% or more): the account can't take the method at all. */
const NEVER = 100_000_000_00

/** Smallest amount whose estimated fee leaves at least one cent to the merchant. amount - fee never decreases with the amount. */
function feeFloor(account: Pick<AccountRow, 'provider' | 'fees'>, method: Method, installments: number, options: Parameters<typeof estimateFee>[4]) {
  const leaves = (amount: number) => amount - estimateFee(account, method, amount, installments, options) >= 1
  if (leaves(1)) return 1
  if (!leaves(NEVER)) return NEVER
  let lo = 1, hi = NEVER
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (leaves(mid)) hi = mid; else lo = mid }
  return hi
}

/**
 * The smallest amount this account takes for a method, known before any charge is sent:
 * - the provider's published minimum (capabilities.minimumAmount), or the account's own figure (fees[method].minimum_amount)
 * - card in installments: the provider's minimum installment times the number of installments
 * - the fee floor: a fee as large as the charge leaves nothing, and the providers refuse it or the merchant loses money.
 *   Fees are the account's (fetched or typed), so a fee change moves this minimum at once.
 * Without `options.freeUsed` the Pix monthly allowance is ignored: the floor is the one that holds after it runs out.
 */
export function minimumAmount(account: Pick<AccountRow, 'provider' | 'fees'>, method: Method, installments = 1, options: Parameters<typeof estimateFee>[4] = {}): Minimum {
  const caps = getProvider(account.provider).capabilities
  const own = account.fees?.[method]?.minimum_amount
  const rules: Minimum[] = [
    own != null ? { amount: Number(own), source: 'account' } : { amount: caps?.minimumAmount?.[method] ?? 1, source: 'provider' },
    { amount: method === 'card' && installments > 1 && caps?.minimumInstallment ? caps.minimumInstallment * installments : 1, source: 'installment' },
    { amount: feeFloor(account, method, installments, options), source: 'fee' },
  ]
  return rules.reduce((a, b) => (b.amount > a.amount ? b : a))
}

export const neverAccepts = (m: Minimum) => m.amount >= NEVER

/** Why an account can't take an amount below its minimum, in the words of `excluded[].reason` */
export function minimumReason(m: Minimum) {
  if (neverAccepts(m)) return 'fee takes the whole amount at any value'
  return m.source === 'fee' ? `fee leaves nothing below ${m.amount} cents` : m.source === 'installment' ? `minimum for these installments is ${m.amount} cents` : `minimum amount is ${m.amount} cents`
}

export const envForMode = (mode: Mode) => (mode === 'live' ? 'production' : 'sandbox')

export function estimateFee(account: Pick<AccountRow, 'provider' | 'fees'>, method: Method, amount: number, installments = 1, options: { pixType?: 'immediate' | 'with_due' | 'automatic'; freeUsed?: number } = {}) {
  const base: AccountRow['fees'][string] = account.fees?.[method] ?? getProvider(account.provider).defaultFees[method] ?? { pct: 0, fixed: 0 }
  if (method === 'pix' && options.pixType !== 'automatic' && base.free_monthly != null && options.freeUsed != null && options.freeUsed < base.free_monthly) return 0
  const f = method === 'card' && installments > 1 ? { ...base, ...base.installments?.[String(installments)] }
    : method === 'pix' && options.pixType === 'with_due' ? base.with_due ?? base : base
  const calculated = Math.round((amount * Number(f.pct)) / 100) + Number(f.fixed)
  return Math.min(f.max ?? Infinity, Math.max(f.min ?? 0, calculated))
}

/** Only receipts known to Sarah count. The provider may have other receipts consuming the same allowance. */
export async function freePixUsed(accountId: string, at = new Date(), excludePaymentId?: string, db: any = sql): Promise<number> {
  const [row] = await db`select count(*)::int as used from payments
    where (provider_account_id = ${accountId} or wallet_route_id = ${accountId}) and method = 'pix' and subscription_id is null
      and status in ('succeeded', 'partially_refunded', 'refunded')
      and paid_at >= date_trunc('month', ${at}::timestamptz at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
      and paid_at < (date_trunc('month', ${at}::timestamptz at time zone 'America/Sao_Paulo') + interval '1 month') at time zone 'America/Sao_Paulo'
      and (${excludePaymentId ?? null}::text is null or id <> ${excludePaymentId ?? null})`
  return Number(row.used)
}

function matches(rule: RuleRow, method: Method, amount: number, metadata: Record<string, unknown>) {
  const c = rule.conditions ?? {}
  if (c.methods?.length && !c.methods.includes(method)) return false
  if (c.min_amount != null && amount < c.min_amount) return false
  if (c.max_amount != null && amount > c.max_amount) return false
  if (c.metadata) for (const [k, v] of Object.entries(c.metadata)) if (String(metadata[k] ?? '') !== String(v)) return false
  return true
}

/**
 * Picks an ordered list of provider accounts for a payment.
 * 1. first enabled rule (by position) whose conditions match — or the default (lowest_cost + failover)
 * 2. candidates = enabled accounts of this mode supporting the method (optionally restricted by the rule)
 * 3. accounts with an open circuit go to the back of the line
 * 4. order by the strategy
 */
export async function decideRoute(orgId: string, mode: Mode, method: Method, amount: number, metadata: Record<string, unknown> = {}, installments = 1, pixType: 'immediate' | 'with_due' = 'immediate'): Promise<RouteDecision> {
  const [merchantAccounts, walletAccounts, rules] = await Promise.all([
    sql<AccountRow[]>`select * from provider_accounts where org_id = ${orgId} and environment = ${envForMode(mode)}`,
    walletRouteAccounts(orgId, mode),
    sql<RuleRow[]>`select * from routing_rules where org_id = ${orgId} and enabled order by position, created_at`,
  ])
  // A private BaaS route is eligible only after its owner explicitly enables
  // it in Carteira. It participates like an account for ordering/failover but
  // remains absent from provider_accounts and all connection APIs.
  const accounts = [...merchantAccounts, ...walletAccounts]
  const rule = rules.find((r) => matches(r, method, amount, metadata)) ?? null
  const strategy: Strategy = rule?.strategy ?? 'lowest_cost'
  const failover = rule?.failover ?? true

  const excluded: RouteDecision['excluded'] = []
  let pool = accounts.filter((a) => {
    const adapter = getProvider(a.provider)
    const minimum = minimumAmount(a, method, installments, { pixType: method === 'pix' ? pixType : undefined })
    const reason = !a.enabled ? 'disabled' : !a.methods.includes(method) ? `does not accept ${method}`
      : rule?.accounts.length && !rule.accounts.includes(a.id) ? `not in rule "${rule.name}"`
        : method === 'pix' && pixType === 'with_due' && !adapter.capabilities?.pixDueDate ? 'does not support Pix with due date'
          : method === 'card' && installments > (adapter.capabilities?.maxInstallments ?? 1) ? `supports up to ${adapter.capabilities?.maxInstallments ?? 1} installments`
            : amount < minimum.amount ? minimumReason(minimum) : null
    // minimum_amount tells the caller the amount that would have worked here
    const belowMinimum = reason === minimumReason(minimum) && !neverAccepts(minimum)
    if (reason) excluded.push({ account_id: a.id, label: a.label, reason, ...(belowMinimum ? { minimum_amount: minimum.amount } : {}) })
    return !reason
  })

  const health = await getHealth(pool.map((a) => a.id))
  const used = method === 'pix' ? await Promise.all(pool.map((a) => a.fees?.pix?.free_monthly != null ? freePixUsed(a.id) : Promise.resolve(undefined))) : []
  let candidates: Candidate[] = pool.map((a, i) => ({ account: a, estimatedFee: estimateFee(a, method, amount, installments, { pixType: method === 'pix' ? pixType : undefined, freeUsed: used[i] }), health: health[a.id] }))

  const byPriority = (x: Candidate, y: Candidate) => x.account.priority - y.account.priority || +new Date(x.account.created_at) - +new Date(y.account.created_at) || x.account.id.localeCompare(y.account.id)
  if (strategy === 'lowest_cost') candidates.sort((x, y) => x.estimatedFee - y.estimatedFee || byPriority(x, y))
  else if (strategy === 'priority') candidates.sort(byPriority)
  else if (strategy === 'availability') candidates.sort((x, y) => y.health.successRate - x.health.successRate || (x.health.avgLatencyMs ?? 1e9) - (y.health.avgLatencyMs ?? 1e9) || byPriority(x, y))
  else if (strategy === 'approval') {
    // Card: the account whose banks approve most of this company's cards. Pix and boleto are never declined by a
    // bank, so there it is the cheapest one.
    if (method === 'card') {
      const rates = await approvalRates(orgId, mode, pool.map((a) => a.id))
      candidates = candidates.map((c) => ({ ...c, approval: rates[c.account.id] }))
      candidates.sort((x, y) => (y.approval ?? 0) - (x.approval ?? 0) || x.estimatedFee - y.estimatedFee || byPriority(x, y))
    } else candidates.sort((x, y) => x.estimatedFee - y.estimatedFee || byPriority(x, y))
  } else if (strategy === 'fixed' && rule) candidates.sort((x, y) => rule.accounts.indexOf(x.account.id) - rule.accounts.indexOf(y.account.id))

  // Circuit breaker: keep open accounts only as a last resort
  candidates = [...candidates.filter((c) => !c.health.circuitOpen), ...candidates.filter((c) => c.health.circuitOpen)]
  if (!failover) candidates = candidates.slice(0, 1)

  return { rule: rule && { id: rule.id, name: rule.name, strategy: rule.strategy, failover: rule.failover }, strategy, failover, candidates, excluded }
}

export interface MethodCoverage {
  /** Smallest amount some enabled account takes: below it Sarah has nowhere to send the charge. Null without any account. */
  minimum: number | null
  /** From this amount on, at least two accounts take the charge, so a failure still has somewhere to go. */
  failover_from: number | null
  accounts: { account_id: string; label: string; provider: string; minimum: number | null; source: MinimumSource }[]
}

/**
 * What the company can charge per method right now, from the accounts' minimums and fees. The dashboard shows it
 * next to the accounts, and a fee or account change that raises it is reported when it is saved, not when a sale fails.
 */
export function coverage(accounts: Pick<AccountRow, 'id' | 'label' | 'provider' | 'fees' | 'methods' | 'enabled'>[]): Record<Method, MethodCoverage> {
  const out = {} as Record<Method, MethodCoverage>
  for (const method of ['pix', 'card', 'boleto'] as Method[]) {
    const list = accounts.filter((a) => a.enabled && a.methods.includes(method)).map((a) => {
      const m = minimumAmount(a, method)
      return { account_id: a.id, label: a.label, provider: a.provider, minimum: neverAccepts(m) ? null : m.amount, source: m.source }
    })
    const amounts = list.flatMap((a) => (a.minimum != null ? [a.minimum] : [])).sort((x, y) => x - y)
    out[method] = { minimum: amounts[0] ?? null, failover_from: amounts[1] ?? null, accounts: list }
  }
  return out
}

/** Methods whose smallest chargeable amount went up (or vanished) between two coverages, in words for the dashboard */
export function coverageWarnings(before: Record<Method, MethodCoverage>, after: Record<Method, MethodCoverage>) {
  const label: Record<Method, string> = { pix: 'Pix', card: 'cartão', boleto: 'boleto' }
  const brl = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`
  const warnings: string[] = []
  for (const method of ['pix', 'card', 'boleto'] as Method[]) {
    const was = before[method].minimum, now = after[method].minimum
    if (was == null) continue
    if (now == null) warnings.push(`Nenhuma conta ativa recebe ${label[method]} agora.`)
    else if (now > was) warnings.push(`Com essa mudança, ${label[method]} abaixo de ${brl(now)} não tem conta para receber (antes: a partir de ${brl(was)}).`)
    else {
      const wasF = before[method].failover_from, nowF = after[method].failover_from
      if (wasF != null && (nowF == null || nowF > wasF)) warnings.push(nowF == null
        ? `${label[method]} ficou com uma conta só: se ela falhar, não há outra para tentar.`
        : `${label[method]} abaixo de ${brl(nowF)} agora só tem uma conta: se ela falhar, não há outra para tentar.`)
    }
  }
  return warnings
}
