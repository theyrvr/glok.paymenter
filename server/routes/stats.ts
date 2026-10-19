import { Hono } from 'hono'
import { num, sql } from '../lib/db.js'
import { redis } from '../lib/redis.js'

/**
 * SuyPay's own numbers for the landing page: real sales approved through SuyPay, ever, by method. Test mode and the
 * test account never count (see countPaid in services/events.ts). Nothing about any company: only sums.
 */
export const publicStats = new Hono()

const CACHE_KEY = 'public:stats:v1'

export async function platformStats() {
  const [totals, methods, last30] = await Promise.all([
    sql`select count(*)::int as count, coalesce(sum(amount), 0)::bigint as amount, min(paid_at) as since from platform_paid`,
    sql`select coalesce(method, 'pix') as method, count(*)::int as count, coalesce(sum(amount), 0)::bigint as amount from platform_paid group by 1`,
    sql`select count(*)::int as count, coalesce(sum(amount), 0)::bigint as amount from platform_paid where paid_at > now() - interval '30 days'`,
  ])
  const by = Object.fromEntries(['pix', 'card', 'boleto'].map((m) => {
    const r = methods.find((x) => x.method === m)
    return [m, { count: r?.count ?? 0, amount: num(r?.amount) ?? 0 }]
  }))
  return {
    approved: { count: totals[0].count, amount: num(totals[0].amount) ?? 0 },
    last_30_days: { count: last30[0].count, amount: num(last30[0].amount) ?? 0 },
    by_method: by,
    since: totals[0].since,
    updated_at: new Date().toISOString(),
  }
}

publicStats.get('/stats', async (c) => {
  let out: string | null = null
  try { out = await redis().get(CACHE_KEY) } catch { /* fall through to the database */ }
  if (!out) {
    out = JSON.stringify(await platformStats())
    try { await redis().set(CACHE_KEY, out, 'EX', 300) } catch { /* best effort */ }
  }
  c.header('Cache-Control', 'public, max-age=60, s-maxage=300')
  return c.body(out, 200, { 'Content-Type': 'application/json' })
})
