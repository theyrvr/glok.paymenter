import { Hono } from 'hono'
import { z } from 'zod'
import { requireRole, sessionOnly, type AppEnv } from '../auth.js'
import { isValidDocument } from '../lib/br.js'
import { sql } from '../lib/db.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { body } from '../lib/validate.js'
import { emit } from '../services/events.js'
import {
  balances, createPayout, createPayoutSchema, DESTINATION_DELAY_MIN, normalizeKey, payoutSettings, pixKeySchema,
  serializeDestination, serializePayout, syncPayout,
} from '../services/payouts.js'

export const payoutRoutes = new Hono<AppEnv>()

payoutRoutes.get('/balances', async (c) => {
  const a = c.get('auth')
  return c.json({ data: await balances(a.orgId, a.mode) })
})

payoutRoutes.get('/payouts', async (c) => {
  const a = c.get('auth')
  const q = c.req.query()
  const limit = Math.min(Number(q.limit ?? 25) || 25, 100)
  const rows = await sql`
    select * from payouts where org_id = ${a.orgId} and mode = ${a.mode}
      ${q.status ? sql`and status = ${q.status}` : sql``}
      ${q.provider_account_id ? sql`and provider_account_id = ${q.provider_account_id}` : sql``}
      ${q.starting_after ? sql`and created_at < (select created_at from payouts where id = ${q.starting_after})` : sql``}
    order by created_at desc limit ${limit + 1}`
  return c.json({ object: 'list', has_more: rows.length > limit, data: rows.slice(0, limit).map(serializePayout) })
})

payoutRoutes.get('/payouts/:id', async (c) => {
  const [p] = await sql`select * from payouts where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!p) throw notFound('Saque')
  return c.json(serializePayout(p))
})

// Admins and owners in the dashboard; by API only when the owner turned it on (checked inside createPayout)
payoutRoutes.post('/payouts', requireRole('admin'), async (c) => {
  const input = await body(c, createPayoutSchema)
  const key = c.req.header('idempotency-key')
  if (!key) throw badRequest('Envie um cabeçalho Idempotency-Key único para cada saque. Ele impede que uma repetição envie o dinheiro duas vezes.', 'Idempotency-Key')
  return c.json(await createPayout(c.get('auth'), input, key), 201)
})

payoutRoutes.post('/payouts/:id/sync', async (c) => {
  return c.json(serializePayout(await syncPayout(c.get('auth').orgId, c.req.param('id'))))
})

// ── Saved Pix keys and the safety settings: owner only, from the dashboard only ──
payoutRoutes.get('/payout-destinations', async (c) => {
  const rows = await sql`select * from payout_destinations where org_id = ${c.get('auth').orgId} and disabled_at is null order by created_at desc`
  return c.json({ data: rows.map(serializeDestination) })
})

payoutRoutes.post('/payout-destinations', sessionOnly, requireRole('owner'), async (c) => {
  const input = await body(c, z.object({
    label: z.string().trim().min(1).max(60),
    holder_name: z.string().trim().max(120).optional(),
    holder_document: z.string().max(24).optional().refine((d) => !d || isValidDocument(d), 'Esse CPF ou CNPJ não é válido.'),
  }).and(pixKeySchema))
  const a = c.get('auth')
  const key = normalizeKey(input.key_type, input.key)
  const row = {
    id: id('pdst'), org_id: a.orgId, label: input.label, key_type: input.key_type, pix_key: key,
    holder_name: input.holder_name || null, holder_document: input.holder_document?.replace(/\D/g, '') || null, created_by: a.userId ?? null,
    usable_at: new Date(Date.now() + DESTINATION_DELAY_MIN * 60_000),
  }
  try {
    const [d] = await sql`insert into payout_destinations ${sql(row)} returning *`
    // everyone listening to the company's webhooks learns a new place money can go to
    await emit(a.orgId, 'payout_destination.created', serializeDestination(d))
    return c.json(serializeDestination(d), 201)
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new ApiError(409, 'conflict', 'Essa chave Pix já está salva.', { param: 'key' })
    throw e
  }
})

payoutRoutes.delete('/payout-destinations/:id', sessionOnly, requireRole('owner'), async (c) => {
  const r = await sql`update payout_destinations set disabled_at = now() where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId} and disabled_at is null`
  if (!r.count) throw notFound('Chave Pix salva')
  return c.json({ deleted: true })
})

payoutRoutes.get('/payout-settings', async (c) => c.json(await payoutSettings(c.get('auth').orgId)))

payoutRoutes.patch('/payout-settings', sessionOnly, requireRole('owner'), async (c) => {
  const input = await body(c, z.object({
    api_enabled: z.boolean().optional(),
    daily_limit: z.number().int().min(0).max(100_000_000).optional(),
  }))
  const orgId = c.get('auth').orgId
  const next = { ...(await payoutSettings(orgId)), ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) }
  await sql`update organizations set payout_settings = ${sql.json(next)} where id = ${orgId}`
  return c.json(next)
})
