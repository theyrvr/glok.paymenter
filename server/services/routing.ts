import { sql } from '../lib/db.js'
import { getProvider, type Method } from '../providers/index.js'
import { approvalRates, getHealth, type Health } from './health.js'

export type Mode = 'test' | 'live'
export type Strategy = 'lowest_cost' | 'priority' | 'availability' | 'approval' | 'fixed'

export interface AccountRow {
  id: string; org_id: string; provider: string; label: string; environment: 'sandbox' | 'production'
  credentials: string; methods: Method[]; fees: Record<string, FeeRule>
  priority: number; enabled: boolean; webhook_secret: string; checkout: 'suypay' | 'provider'
  pix_automatic_status: 'unknown' | 'available' | 'unavailable'; created_at: Date
}

export interface FeeAmount { pct: number; fixed: number; min?: number | null; max?: number | null }
export interface FeeRule extends FeeAmount {
  installments?: Record<string, FeeAmount>
  /** Pix only. The base rule is immediate; a due-date QR may use another rule. */
  with_due?: FeeAmount
  /** Free settled Pix receipts per calendar month, shared by immediate and due-date QR. */
  free_monthly?: number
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

export const envForMode = (mode: Mode) => (mode === 'live' ? 'production' : 'sandbox')

export function estimateFee(account: Pick<AccountRow, 'provider' | 'fees'>, method: Method, amount: number, installments = 1, options: { pixType?: 'immediate' | 'with_due' | 'automatic'; freeUsed?: number } = {}) {
  const base: AccountRow['fees'][string] = account.fees?.[method] ?? getProvider(account.provider).defaultFees[method] ?? { pct: 0, fixed: 0 }
  if (method === 'pix' && options.pixType !== 'automatic' && base.free_monthly != null && options.freeUsed != null && options.freeUsed < base.free_monthly) return 0
  const f = method === 'card' && installments > 1 ? { ...base, ...base.installments?.[String(installments)] }
    : method === 'pix' && options.pixType === 'with_due' ? base.with_due ?? base : base
  const calculated = Math.round((amount * Number(f.pct)) / 100) + Number(f.fixed)
  return Math.min(f.max ?? Infinity, Math.max(f.min ?? 0, calculated))
}

/** Only receipts known to SuyPay count. The provider may have other receipts consuming the same allowance. */
export async function freePixUsed(accountId: string, at = new Date(), excludePaymentId?: string, db: any = sql): Promise<number> {
  const [row] = await db`select count(*)::int as used from payments
    where provider_account_id = ${accountId} and method = 'pix' and subscription_id is null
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
  const [accounts, rules] = await Promise.all([
    sql<AccountRow[]>`select * from provider_accounts where org_id = ${orgId} and environment = ${envForMode(mode)}`,
    sql<RuleRow[]>`select * from routing_rules where org_id = ${orgId} and enabled order by position, created_at`,
  ])
  const rule = rules.find((r) => matches(r, method, amount, metadata)) ?? null
  const strategy: Strategy = rule?.strategy ?? 'lowest_cost'
  const failover = rule?.failover ?? true

  const excluded: RouteDecision['excluded'] = []
  let pool = accounts.filter((a) => {
    const adapter = getProvider(a.provider)
    const minimum = adapter.capabilities?.minimumAmount?.[method]
    const reason = !a.enabled ? 'disabled' : !a.methods.includes(method) ? `does not accept ${method}`
      : rule?.accounts.length && !rule.accounts.includes(a.id) ? `not in rule "${rule.name}"`
        : method === 'pix' && pixType === 'with_due' && !adapter.capabilities?.pixDueDate ? 'does not support Pix with due date'
          : method === 'card' && installments > (adapter.capabilities?.maxInstallments ?? 1) ? `supports up to ${adapter.capabilities?.maxInstallments ?? 1} installments`
            : minimum != null && amount < minimum ? `minimum amount is ${minimum} cents` : null
    if (reason) excluded.push({ account_id: a.id, label: a.label, reason, ...(reason.startsWith('minimum amount') ? { minimum_amount: minimum } : {}) })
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
