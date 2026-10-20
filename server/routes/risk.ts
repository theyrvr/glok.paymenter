import { Hono } from 'hono'
import { isIP } from 'node:net'
import { z } from 'zod'
import type { AppEnv } from '../auth.js'
import { isValidDocument } from '../lib/br.js'
import { sql } from '../lib/db.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { body } from '../lib/validate.js'
import { blockHash, blockHint, BLOCK_KINDS, FLAG_TEXT, normalize, riskSettings, riskSettingsSchema } from '../services/risk.js'
import { paymentWithCustomer } from '../services/payments.js'

/** Proteção: the company's limits and blocklist, and the sales the signals flagged (services/risk.ts) */
export const riskRoutes = new Hono<AppEnv>()

riskRoutes.get('/risk', async (c) => {
  const a = c.get('auth')
  const { settings, suspended } = await riskSettings(a.orgId)
  const rows = await sql`select * from payments where org_id = ${a.orgId} and mode = ${a.mode} and risk->>'level' in ('elevated', 'high')
    and created_at > now() - interval '30 days' order by created_at desc limit 50`
  const [blocked] = await sql`select count(*)::int as n from payments where org_id = ${a.orgId} and mode = ${a.mode} and failure_code = 'risk_blocked' and created_at > now() - interval '30 days'`
  return c.json({
    settings,
    suspended: suspended === null ? null : { reason: suspended || null },
    flags: FLAG_TEXT,
    blocked_30d: blocked.n,
    flagged: await Promise.all(rows.map(paymentWithCustomer)),
  })
})

riskRoutes.patch('/risk/settings', async (c) => {
  const a = c.get('auth')
  const input = await body(c, riskSettingsSchema)
  const { settings } = await riskSettings(a.orgId)
  // null clears a limit; a key left out keeps what was there
  const next = Object.fromEntries(Object.entries({ ...settings, ...input }).filter(([, v]) => v !== null && v !== undefined))
  await sql`update organizations set risk_settings = ${sql.json(next)} where id = ${a.orgId}`
  return c.json({ settings: next })
})

riskRoutes.get('/risk/blocks', async (c) => {
  const rows = await sql`select b.id, b.kind, b.hint, b.note, b.created_at, u.login as created_by from risk_blocks b left join users u on u.id = b.created_by
    where b.org_id = ${c.get('auth').orgId} order by b.created_at desc`
  return c.json({ data: rows })
})

riskRoutes.post('/risk/blocks', async (c) => {
  const a = c.get('auth')
  const input = await body(c, z.object({ kind: z.enum(BLOCK_KINDS), value: z.string().trim().min(3).max(254), note: z.string().trim().max(200).optional() }))
  const v = normalize(input.kind, input.value)
  if (input.kind === 'document' && !isValidDocument(v)) throw badRequest('Esse CPF/CNPJ não é válido.', 'value')
  if (input.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw badRequest('Esse e-mail não é válido.', 'value')
  if (input.kind === 'ip' && !isIP(v)) throw badRequest('Esse endereço de IP não é válido.', 'value')
  const [count] = await sql`select count(*)::int as n from risk_blocks where org_id = ${a.orgId}`
  if (count.n >= 5000) throw badRequest('A lista de bloqueio chegou a 5.000 itens. Remova os antigos antes.')
  const row = { id: id('blk'), org_id: a.orgId, kind: input.kind, value_hash: blockHash(a.orgId, input.kind, v), hint: blockHint(input.kind, v), note: input.note || null, created_by: a.userId ?? null }
  const [created] = await sql`insert into risk_blocks ${sql(row)} on conflict (org_id, kind, value_hash) do nothing returning id, kind, hint, note, created_at`
  if (!created) throw new ApiError(409, 'conflict', 'Esse valor já está na lista de bloqueio.', { param: 'value' })
  return c.json(created, 201)
})

riskRoutes.delete('/risk/blocks/:id', async (c) => {
  const [row] = await sql`delete from risk_blocks where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId} returning id`
  if (!row) throw notFound('Bloqueio')
  return c.json({ deleted: true })
})

