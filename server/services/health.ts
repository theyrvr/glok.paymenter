import { sql } from '../lib/db.js'
import { redis } from '../lib/redis.js'

// Rolling provider-account health, used by the "availability" strategy and the circuit breaker.
const WINDOW = 15 * 60 // seconds
const TRIP_AFTER = 3 // consecutive failures
const OPEN_FOR = 60 // seconds

export interface Health {
  ok: number
  fail: number
  successRate: number // 0..1 (1 when no data)
  avgLatencyMs: number | null
  circuitOpen: boolean
}

export async function recordSuccess(accountId: string, latencyMs: number) {
  const r = redis()
  await r.multi()
    .incr(`h:${accountId}:ok`).expire(`h:${accountId}:ok`, WINDOW)
    .incrby(`h:${accountId}:lat`, latencyMs).expire(`h:${accountId}:lat`, WINDOW)
    .del(`h:${accountId}:streak`)
    .exec()
}

export async function recordFailure(accountId: string) {
  const r = redis()
  const res = await r.multi()
    .incr(`h:${accountId}:fail`).expire(`h:${accountId}:fail`, WINDOW)
    .incr(`h:${accountId}:streak`).expire(`h:${accountId}:streak`, WINDOW)
    .exec()
  const streak = Number(res?.[2]?.[1] ?? 0)
  if (streak >= TRIP_AFTER) await r.set(`cb:${accountId}`, '1', 'EX', OPEN_FOR)
}

export async function getHealth(ids: string[]): Promise<Record<string, Health>> {
  if (!ids.length) return {}
  const keys = ids.flatMap((id) => [`h:${id}:ok`, `h:${id}:fail`, `h:${id}:lat`, `cb:${id}`])
  const vals = await redis().mget(...keys)
  const out: Record<string, Health> = {}
  ids.forEach((id, i) => {
    const ok = Number(vals[i * 4] ?? 0)
    const fail = Number(vals[i * 4 + 1] ?? 0)
    const lat = Number(vals[i * 4 + 2] ?? 0)
    out[id] = {
      ok, fail,
      successRate: ok + fail === 0 ? 1 : ok / (ok + fail),
      avgLatencyMs: ok ? Math.round(lat / ok) : null,
      circuitOpen: vals[i * 4 + 3] === '1',
    }
  })
  return out
}

// Approval: a smoothed rate, so an account with 2 sales and 2 approvals doesn't beat one with 950 out of 1000
const PRIOR = 0.8
const PRIOR_WEIGHT = 20
const DECLINE_CODES = ['card_declined', 'insufficient_funds', 'card_expired', 'invalid_card', 'fraud_suspected']

/**
 * Card approval per account for one company over 30 days: attempts the account accepted and that ended paid,
 * against attempts it refused for the card itself (outages don't count, the circuit breaker handles them).
 * Cached for 10 minutes.
 */
export async function approvalRates(orgId: string, mode: string, ids: string[]): Promise<Record<string, number>> {
  if (!ids.length) return {}
  const key = `approval:${mode}:${orgId}`
  const cached = await redis().get(key)
  let counts: Record<string, { ok: number; declined: number }>
  if (cached) counts = JSON.parse(cached)
  else {
    const rows = await sql`
      select a.provider_account_id as id,
        count(*) filter (where a.status = 'succeeded' and p.status in ('succeeded', 'partially_refunded', 'refunded'))::int as ok,
        count(*) filter (where a.status = 'failed' and substring(a.error from '^\[([a-z_]+)\]') in ${sql(DECLINE_CODES)})::int as declined
      from payment_attempts a join payments p on p.id = a.payment_id
      where p.org_id = ${orgId} and p.mode = ${mode} and a.method = 'card' and a.created_at > now() - interval '30 days' and a.provider_account_id is not null
      group by 1`
    counts = Object.fromEntries(rows.map((r) => [r.id, { ok: r.ok, declined: r.declined }]))
    await redis().set(key, JSON.stringify(counts), 'EX', 600)
  }
  return Object.fromEntries(ids.map((id) => {
    const c = counts[id] ?? { ok: 0, declined: 0 }
    return [id, (c.ok + PRIOR * PRIOR_WEIGHT) / (c.ok + c.declined + PRIOR_WEIGHT)]
  }))
}
