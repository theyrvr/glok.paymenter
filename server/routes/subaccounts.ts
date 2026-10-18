import { Hono } from 'hono'
import { z } from 'zod'
import { requireRole, type AppEnv } from '../auth.js'
import { num, sql } from '../lib/db.js'
import { badRequest, notFound } from '../lib/errors.js'
import { body } from '../lib/validate.js'
import { serializePayout } from '../services/payouts.js'
import {
  createSubaccount, createSubaccountSchema, onboardingLink, serializeSubaccount, subaccountBalance, syncSubaccount,
  withdrawSchema, withdrawSubaccount,
} from '../services/subaccounts.js'

export const subaccountRoutes = new Hono<AppEnv>()

subaccountRoutes.get('/subaccounts', async (c) => {
  const a = c.get('auth')
  const q = c.req.query()
  const limit = Math.min(Number(q.limit ?? 50) || 50, 100)
  const search = q.q ? `%${q.q}%` : null
  const rows = await sql`
    select * from subaccounts where org_id = ${a.orgId} and mode = ${a.mode}
      ${q.status ? sql`and status = ${q.status}` : sql``}
      ${q.provider_account_id ? sql`and provider_account_id = ${q.provider_account_id}` : sql``}
      ${search ? sql`and (name ilike ${search} or document ilike ${search} or email ilike ${search} or id ilike ${search})` : sql``}
      ${q.starting_after ? sql`and created_at < (select created_at from subaccounts where id = ${q.starting_after})` : sql``}
    order by created_at desc limit ${limit + 1}`
  return c.json({ object: 'list', has_more: rows.length > limit, data: rows.slice(0, limit).map(serializeSubaccount) })
})

// Admins and owners, in the dashboard or with a full API key (a marketplace onboards its sellers by API)
subaccountRoutes.post('/subaccounts', requireRole('admin'), async (c) => {
  return c.json(await createSubaccount(c.get('auth'), await body(c, createSubaccountSchema)), 201)
})

subaccountRoutes.get('/subaccounts/:id', async (c) => {
  const a = c.get('auth')
  const [s] = await sql`select * from subaccounts where id = ${c.req.param('id')} and org_id = ${a.orgId}`
  if (!s) throw notFound('Subconta')
  // what each sale sent to it, newest first
  const splits = await sql`
    select p.id, p.status, p.amount, p.method, p.description, p.created_at, p.paid_at, part->>'amount' as part
    from payments p, jsonb_array_elements(p.splits) part
    where p.org_id = ${a.orgId} and p.splits @> ${sql.json([{ subaccount_id: s.id }])} and part->>'subaccount_id' = ${s.id}
    order by p.created_at desc limit 50`
  const [totals] = await sql`
    select coalesce(sum((part->>'amount')::bigint) filter (where p.status in ('succeeded', 'partially_refunded')), 0)::bigint as received,
      count(*) filter (where p.status in ('succeeded', 'partially_refunded'))::int as paid_count
    from payments p, jsonb_array_elements(p.splits) part
    where p.org_id = ${a.orgId} and p.splits @> ${sql.json([{ subaccount_id: s.id }])} and part->>'subaccount_id' = ${s.id}`
  return c.json({
    ...serializeSubaccount(s),
    totals: { received: num(totals.received), paid_count: totals.paid_count },
    splits: splits.map((p) => ({ payment_id: p.id, status: p.status, method: p.method, description: p.description, amount: num(p.amount), part: Number(p.part), created_at: p.created_at, paid_at: p.paid_at })),
  })
})

// Only Glok's own fields: the provider data is changed at the provider, where the KYC happened
subaccountRoutes.patch('/subaccounts/:id', requireRole('admin'), async (c) => {
  const input = await body(c, z.object({
    name: z.string().trim().min(2).max(120).optional(),
    metadata: z.record(z.string().max(40), z.string().max(500)).refine((m) => Object.keys(m).length <= 20, 'Envie no máximo 20 chaves em metadata.').optional(),
  }))
  const patch = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined))
  if (!Object.keys(patch).length) throw badRequest('Nada para mudar.')
  const [s] = await sql`update subaccounts set ${sql(patch as any)}, updated_at = now() where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId} returning *`
  if (!s) throw notFound('Subconta')
  return c.json(serializeSubaccount(s))
})

subaccountRoutes.post('/subaccounts/:id/sync', async (c) => c.json(serializeSubaccount(await syncSubaccount(c.get('auth').orgId, c.req.param('id')))))

subaccountRoutes.post('/subaccounts/:id/onboarding-link', requireRole('admin'), async (c) => c.json(await onboardingLink(c.get('auth').orgId, c.req.param('id'))))

subaccountRoutes.get('/subaccounts/:id/balance', async (c) => c.json(await subaccountBalance(c.get('auth').orgId, c.req.param('id'))))

subaccountRoutes.get('/subaccounts/:id/withdrawals', async (c) => {
  const rows = await sql`select * from payouts where subaccount_id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId} order by created_at desc limit 50`
  return c.json({ data: rows.map(serializePayout) })
})

subaccountRoutes.post('/subaccounts/:id/withdrawals', requireRole('admin'), async (c) => {
  const input = await body(c, withdrawSchema)
  const key = c.req.header('idempotency-key')
  if (!key) throw badRequest('Envie um cabeçalho Idempotency-Key único para cada saque. Ele impede que uma repetição envie o dinheiro duas vezes.', 'Idempotency-Key')
  return c.json(await withdrawSubaccount(c.get('auth'), c.req.param('id'), input, key), 201)
})
