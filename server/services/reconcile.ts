import { sql, num } from '../lib/db.js'
import { id } from '../lib/ids.js'
import { getProvider } from '../providers/index.js'
import { emit } from './events.js'
import { contextFor, applyProviderUpdate, applyRefunds } from './payments.js'
import type { AccountRow } from './routing.js'

interface Item {
  payment_id: string
  provider: string
  issue: 'status_mismatch' | 'fee_mismatch' | 'refund_mismatch' | 'unreachable' | 'missing_at_provider'
  suypay: unknown
  provider_value: unknown
  fixed: boolean
}

async function pool<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>) {
  const out: R[] = []
  let i = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx]) }
  }))
  return out
}

/**
 * Reconciliation: re-fetch every payment of the period from its gateway, compare status and fees,
 * auto-correct status drift (missed webhooks) and report fee divergences + per-provider settlement totals.
 */
export async function runReconciliation(orgId: string, start: Date, end: Date, limit = 300) {
  const payments = await sql`
    select * from payments where org_id = ${orgId} and created_at >= ${start} and created_at < ${end} and provider_payment_id is not null
    order by created_at desc limit ${limit}`
  const accounts = new Map<string, AccountRow>()
  for (const a of await sql<AccountRow[]>`select * from provider_accounts where org_id = ${orgId}`) accounts.set(a.id, a)

  const items: Item[] = []
  await pool(payments, 5, async (p) => {
    const a = accounts.get(p.provider_account_id)
    if (!a) return items.push({ payment_id: p.id, provider: p.provider, issue: 'unreachable', suypay: p.status, provider_value: 'account removed', fixed: false })
    try {
      const remote = await getProvider(a.provider).retrieve(contextFor(a), p.provider_payment_id)
      // refunds made in the account's dashboard, or confirmed/turned down after SuyPay asked
      const synced = await applyRefunds(p, remote)
      if (num(synced.amount_refunded) !== num(p.amount_refunded)) {
        items.push({ payment_id: p.id, provider: a.provider, issue: 'refund_mismatch', suypay: num(p.amount_refunded), provider_value: num(synced.amount_refunded), fixed: true })
      }
      if (remote.status !== synced.status) {
        await applyProviderUpdate(synced, { status: remote.status, fee: remote.fee, paidAt: remote.paidAt, raw: { reconciliation: true } })
        items.push({ payment_id: p.id, provider: a.provider, issue: 'status_mismatch', suypay: synced.status, provider_value: remote.status, fixed: true })
      }
      if (remote.fee != null && p.fee != null && remote.fee !== num(p.fee)) {
        await sql`update payments set fee = ${remote.fee}, net = ${Number(p.amount) - remote.fee} where id = ${p.id}`
        items.push({ payment_id: p.id, provider: a.provider, issue: 'fee_mismatch', suypay: num(p.fee), provider_value: remote.fee, fixed: true })
      }
    } catch (e) {
      const status = (e as any).status
      items.push({ payment_id: p.id, provider: a.provider, issue: status === 404 ? 'missing_at_provider' : 'unreachable', suypay: p.status, provider_value: (e as Error).message, fixed: false })
    }
  })

  const totals = await sql`
    select provider, count(*)::int as count,
      coalesce(sum(amount) filter (where status in ('succeeded','partially_refunded','refunded')), 0)::bigint as gross,
      coalesce(sum(fee) filter (where status in ('succeeded','partially_refunded','refunded')), 0)::bigint as fees,
      coalesce(sum(amount_refunded), 0)::bigint as refunded
    from payments where org_id = ${orgId} and created_at >= ${start} and created_at < ${end} and provider is not null
    group by provider order by provider`
  const providers = totals.map((t) => ({
    provider: t.provider, count: t.count, gross: num(t.gross), fees: num(t.fees), refunded: num(t.refunded),
    net: Number(t.gross) - Number(t.fees) - Number(t.refunded),
  }))
  const summary = {
    checked: payments.length,
    issues: items.length,
    fixed: items.filter((i) => i.fixed).length,
    by_issue: items.reduce<Record<string, number>>((acc, i) => ((acc[i.issue] = (acc[i.issue] ?? 0) + 1), acc), {}),
    providers,
  }
  const run = { id: id('rec'), org_id: orgId, period_start: start, period_end: end, status: 'completed', summary: summary as any, items: items as any }
  const [row] = await sql`insert into reconciliation_runs ${sql(run)} returning *`
  await emit(orgId, 'reconciliation.completed', { id: run.id, object: 'reconciliation_run', summary })
  return row
}
