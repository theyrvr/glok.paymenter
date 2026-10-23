import { Hono } from 'hono'
import { z } from 'zod'
import { ApiError, badRequest } from '../lib/errors.js'
import { actorOf, ownOnly, type AppEnv } from '../auth.js'
import { num, sql } from '../lib/db.js'
import { body } from '../lib/validate.js'
import { eventPayload } from '../services/events.js'
import { cancelPayment, createPayment, createPaymentSchema, paymentWithCustomer, reachablePayment, refundPayment, simulateDispute, simulatePaid, syncPayment } from '../services/payments.js'
import { serializeDispute, serializeRefund } from '../services/serialize.js'
import { serializePayment } from '../services/serialize.js'
import { feeForPayment } from '../services/appfees.js'
import { recordFulfillment } from '../services/disputes.js'
import { keyset, listOf, pageOf } from '../lib/page.js'
import { fulfillmentSchema } from '../services/evidence.js'

export const paymentRoutes = new Hono<AppEnv>()

paymentRoutes.post('/payments', async (c) => {
  const input = await body(c, createPaymentSchema)
  const a = c.get('auth')
  if (input.card?.id && !a.perms.has('payments.create')) throw new ApiError(403, 'permission', 'Esta credencial não cobra cartão salvo: isso cobra o cliente sem ele estar presente. Use uma chave completa.', { code: a.via === 'oauth' ? 'insufficient_scope' : 'restricted_key' })
  if (input.splits?.length && !a.perms.has('subaccounts.manage')) throw new ApiError(403, 'permission', 'Esta credencial não divide pagamentos: splits mandam dinheiro para subcontas. Use uma chave completa.', { code: a.via === 'oauth' ? 'insufficient_scope' : 'restricted_key' })
  const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
  // an OAuth app's sale carries the app's fee, as the company accepted it (services/appfees.ts)
  const applicationFee = await feeForPayment(a, input.amount, input.application_fee_amount)
  const p = await createPayment(a.orgId, a.mode, input, c.req.header('idempotency-key') ?? undefined, ip, { createdBy: actorOf(a), ownOnly: ownOnly(a), applicationFee })
  return c.json(p, 201)
})

paymentRoutes.get('/payments', async (c) => {
  const a = c.get('auth')
  const q = c.req.query()
  const pg = pageOf(q)
  const search = q.q ? `%${q.q.slice(0, 200)}%` : null
  const rows = await sql`
    select p.*, cu.name as customer_name, cu.email as customer_email from payments p left join customers cu on cu.id = p.customer_id
    where p.org_id = ${a.orgId} and p.mode = ${a.mode}
      ${ownOnly(a) ? sql`and p.created_by = ${actorOf(a)}` : sql``}
      ${q.status === 'open' ? sql`and p.status in ('requires_method', 'pending', 'processing')` : q.status ? sql`and p.status = ${q.status}` : sql``}
      ${q.method ? sql`and p.method = ${q.method}` : sql``}
      ${q.provider ? sql`and p.provider = ${q.provider}` : sql``}
      ${search ? sql`and (p.id ilike ${search} or p.description ilike ${search} or cu.name ilike ${search} or cu.email ilike ${search} or p.provider_payment_id ilike ${search})` : sql``}
      ${keyset(pg, 'payments', 'p')}
    order by p.created_at desc, p.id desc limit ${pg.limit + 1} offset ${pg.offset}`
  return c.json(listOf(rows, pg, (p) => ({ ...serializePayment(p), customer: { id: p.customer_id, name: p.customer_name, email: p.customer_email } })))
})

paymentRoutes.get('/payments/:id', async (c) => {
  let p = await reachablePayment(c.get('auth'), c.req.param('id'))
  // A merchant polling a webhook-free Inter charge should see the bank's current status.
  if (p.provider === 'inter' && ['pending', 'processing'].includes(p.status) && Date.now() - new Date(p.updated_at).getTime() > 20_000)
    p = await syncPayment(p.org_id, p.id).catch(() => p)
  c.header('Cache-Control', 'no-store')
  const [attempts, refunds, events, disputes] = await Promise.all([
    sql`select id, provider, provider_account_id, status, error, latency_ms, created_at from payment_attempts where payment_id = ${p.id} order by created_at`,
    sql`select * from refunds where payment_id = ${p.id} order by created_at`,
    sql`select id, type, provider, created_at from events where payment_id = ${p.id} order by created_at`,
    sql`select * from disputes where payment_id = ${p.id} order by created_at`,
  ])
  return c.json({
    ...(await paymentWithCustomer(p)),
    attempts,
    refunds: refunds.map(serializeRefund),
    events,
    disputes: disputes.map(serializeDispute),
  })
})

paymentRoutes.post('/payments/:id/refund', async (c) => {
  const input = await body(c, z.object({ amount: z.number().int().positive().optional(), reason: z.string().max(200).optional() }))
  return c.json(await refundPayment(c.get('auth').orgId, c.req.param('id'), input.amount, input.reason, c.req.header('idempotency-key') ?? undefined), 201)
})

paymentRoutes.post('/payments/:id/cancel', async (c) => {
  await reachablePayment(c.get('auth'), c.req.param('id'))
  return c.json(await paymentWithCustomer(await cancelPayment(c.get('auth').orgId, c.req.param('id'))))
})

paymentRoutes.post('/payments/:id/sync', async (c) => {
  await reachablePayment(c.get('auth'), c.req.param('id'))
  return c.json(await paymentWithCustomer(await syncPayment(c.get('auth').orgId, c.req.param('id'))))
})

paymentRoutes.post('/payments/:id/simulate', async (c) => {
  if (c.get('auth').mode !== 'test') throw badRequest('Use uma chave de teste para simular pagamentos.')
  await reachablePayment(c.get('auth'), c.req.param('id'))
  return c.json(await paymentWithCustomer(await simulatePaid(c.get('auth').orgId, c.req.param('id'))))
})

// The delivery of a sale (rastreio, entrega, acessos, nota): the proof that weighs most when it is contested
paymentRoutes.post('/payments/:id/fulfillment', async (c) => {
  const p = await reachablePayment(c.get('auth'), c.req.param('id'))
  return c.json(await paymentWithCustomer(await recordFulfillment(p, await body(c, fulfillmentSchema))))
})

paymentRoutes.post('/payments/:id/simulate-dispute', async (c) => {
  return c.json(serializeDispute(await simulateDispute(c.get('auth').orgId, c.req.param('id'))), 201)
})

paymentRoutes.get('/customers', async (c) => {
  const q = c.req.query()
  const pg = pageOf(q, { def: 50 })
  const search = q.q ? `%${q.q.slice(0, 200)}%` : null
  // the page of customers first, then the totals of only those: never a sum over every payment of the company
  const rows = await sql`
    with page as (
      select * from customers cu where cu.org_id = ${c.get('auth').orgId} and cu.mode = ${c.get('auth').mode}
        ${search ? sql`and (cu.name ilike ${search} or cu.email ilike ${search} or cu.document ilike ${search} or cu.id ilike ${search})` : sql``}
        ${keyset(pg, 'customers', 'cu')}
      order by cu.created_at desc, cu.id desc limit ${pg.limit + 1} offset ${pg.offset})
    select page.*, t.payments, t.total from page left join lateral (
      select count(*)::int as payments, coalesce(sum(p.amount) filter (where p.status = 'succeeded'), 0)::bigint as total from payments p where p.customer_id = page.id) t on true
    order by page.created_at desc, page.id desc`
  return c.json(listOf(rows, pg, (r) => ({ ...r, total: num(r.total), org_id: undefined, provider_refs: undefined })))
})

paymentRoutes.get('/events', async (c) => {
  const q = c.req.query()
  const pg = pageOf(q, { def: 50 })
  const rows = await sql`
    select * from events where org_id = ${c.get('auth').orgId} and (mode = ${c.get('auth').mode} or mode is null)
      ${q.type ? sql`and type = ${q.type}` : sql``}
      ${q.payment_id ? sql`and payment_id = ${q.payment_id}` : sql``}
      ${keyset(pg, 'events')}
    order by created_at desc, id desc limit ${pg.limit + 1} offset ${pg.offset}`
  return c.json(listOf(rows, pg, (e) => ({ ...eventPayload(e), provider: e.provider, payment_id: e.payment_id, created_at: e.created_at })))
})

paymentRoutes.get('/events/:id', async (c) => {
  const [e] = await sql`select * from events where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!e) return c.json({ error: { type: 'not_found', message: 'Event not found' } }, 404)
  return c.json({ ...eventPayload(e), provider: e.provider, raw: e.raw })
})
