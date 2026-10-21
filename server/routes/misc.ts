import { Hono } from 'hono'
import { z } from 'zod'
import { sessionOnly, type AppEnv } from '../auth.js'
import { num, sql } from '../lib/db.js'
import { keyset, listOf, pageOf } from '../lib/page.js'
import { notFound } from '../lib/errors.js'
import { id, randomString, sha256 } from '../lib/ids.js'
import { body } from '../lib/validate.js'
import { runReconciliation } from '../services/reconcile.js'

export const misc = new Hono<AppEnv>()

// ── API keys (dashboard only — a key can't mint keys) ─────────
misc.get('/api-keys', sessionOnly, async (c) => {
  const rows = await sql`select id, name, mode, scope, prefix, last_used_at, revoked_at, created_at from api_keys where org_id = ${c.get('auth').orgId} order by created_at desc`
  return c.json({ data: rows })
})

misc.post('/api-keys', sessionOnly, async (c) => {
  const { name, mode, scope } = await body(c, z.object({ name: z.string().min(1).max(60), mode: z.enum(['test', 'live']), scope: z.enum(['full', 'charges']).default('full') }))
  const secret = `suy_${mode}_${randomString(32)}`
  const row = { id: id('key'), org_id: c.get('auth').orgId, name, mode, scope, prefix: `${secret.slice(0, 13)}…${secret.slice(-4)}`, hash: sha256(secret) }
  await sql`insert into api_keys ${sql(row)}`
  // the only time the full secret is ever returned
  return c.json({ id: row.id, name, mode, scope, prefix: row.prefix, secret, created_at: new Date() }, 201)
})

misc.delete('/api-keys/:id', sessionOnly, async (c) => {
  const r = await sql`update api_keys set revoked_at = now() where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId} and revoked_at is null`
  if (!r.count) throw notFound('Chave')
  return c.json({ revoked: true })
})

// ── Analytics ─────────────────────────────────────────────────
misc.get('/analytics/overview', async (c) => {
  const { orgId, mode } = c.get('auth')
  // ?start=YYYY-MM-DD&end=YYYY-MM-DD (inclusive, São Paulo days) or ?days=N
  const q = c.req.query()
  const brDay = (d: string) => new Date(`${d}T00:00:00-03:00`)
  const until = q.end ? new Date(brDay(q.end).getTime() + 86400_000) : new Date()
  const since = q.start ? brDay(q.start) : new Date(until.getTime() - Math.min(Math.max(Number(q.days ?? 30) || 30, 1), 365) * 86400_000)
  const days = Math.round((until.getTime() - since.getTime()) / 86400_000)
  const PAID = sql`status in ('succeeded','partially_refunded','refunded')`
  const [totals, daily, byProvider, byMethod] = await Promise.all([
    sql`
      select count(*)::int as count,
        count(*) filter (where ${PAID})::int as paid_count,
        count(*) filter (where status = 'failed')::int as failed_count,
        coalesce(sum(amount) filter (where ${PAID}), 0)::bigint as gross,
        coalesce(sum(fee) filter (where ${PAID}), 0)::bigint as fees,
        coalesce(sum(amount_refunded), 0)::bigint as refunded,
        coalesce(sum(amount) filter (where status = 'pending'), 0)::bigint as pending
      from payments where org_id = ${orgId} and mode = ${mode} and created_at >= ${since} and created_at < ${until}`,
    sql`
      select to_char(date_trunc('day', created_at at time zone 'America/Sao_Paulo'), 'YYYY-MM-DD') as day, provider,
        coalesce(sum(amount) filter (where ${PAID}), 0)::bigint as gross, count(*)::int as count
      from payments where org_id = ${orgId} and mode = ${mode} and created_at >= ${since} and created_at < ${until} and provider is not null
      group by 1, 2 order by 1`,
    sql`
      select provider, count(*)::int as count, count(*) filter (where ${PAID})::int as paid_count,
        coalesce(sum(amount) filter (where ${PAID}), 0)::bigint as gross, coalesce(sum(fee) filter (where ${PAID}), 0)::bigint as fees,
        (select avg(latency_ms)::int from payment_attempts a join payments p2 on p2.id = a.payment_id
          where p2.org_id = ${orgId} and a.provider = payments.provider and a.created_at >= ${since} and a.created_at < ${until}) as avg_latency_ms
      from payments where org_id = ${orgId} and mode = ${mode} and created_at >= ${since} and created_at < ${until} and provider is not null
      group by provider order by gross desc`,
    sql`
      select method, count(*)::int as count, coalesce(sum(amount) filter (where ${PAID}), 0)::bigint as gross
      from payments where org_id = ${orgId} and mode = ${mode} and created_at >= ${since} and created_at < ${until} group by method`,
  ])
  const [failovers] = await sql`
    select count(distinct a.payment_id)::int as n from payment_attempts a join payments p on p.id = a.payment_id
    where p.org_id = ${orgId} and p.mode = ${mode} and p.created_at >= ${since} and p.created_at < ${until} and a.status = 'failed' and p.status <> 'failed'`
  const t = totals[0]
  return c.json({
    days,
    totals: {
      count: t.count, paid_count: t.paid_count, failed_count: t.failed_count,
      gross: num(t.gross), fees: num(t.fees), refunded: num(t.refunded), pending: num(t.pending),
      net: Number(t.gross) - Number(t.fees) - Number(t.refunded),
      approval_rate: t.count ? t.paid_count / t.count : null,
      recovered_by_failover: failovers.n,
    },
    daily: daily.map((d) => ({ day: d.day, provider: d.provider, gross: num(d.gross), count: d.count })),
    by_provider: byProvider.map((p) => ({ ...p, gross: num(p.gross), fees: num(p.fees), approval_rate: p.count ? p.paid_count / p.count : null })),
    by_method: byMethod.map((m) => ({ ...m, gross: num(m.gross) })),
  })
})

// ── Reconciliation ────────────────────────────────────────────
misc.get('/reconciliation-runs', async (c) => {
  const pg = pageOf(c.req.query(), { def: 30 })
  const rows = await sql`select id, period_start, period_end, status, summary, created_at from reconciliation_runs where org_id = ${c.get('auth').orgId}
    ${keyset(pg, 'reconciliation_runs')} order by created_at desc, id desc limit ${pg.limit + 1} offset ${pg.offset}`
  return c.json(listOf(rows, pg, (r) => r))
})

misc.post('/reconciliation-runs', async (c) => {
  const input = await body(c, z.object({ start: z.coerce.date().optional(), end: z.coerce.date().optional() }))
  const end = input.end ?? new Date()
  const start = input.start ?? new Date(end.getTime() - 7 * 86400_000)
  return c.json(await runReconciliation(c.get('auth').orgId, start, end), 201)
})

misc.get('/reconciliation-runs/:id', async (c) => {
  const [r] = await sql`select * from reconciliation_runs where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!r) throw notFound('Conferência')
  return c.json(r)
})
