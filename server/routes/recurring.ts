import { Hono } from 'hono'
import { requireRole, type AppEnv } from '../auth.js'
import { sql } from '../lib/db.js'
import { notFound } from '../lib/errors.js'
import { body } from '../lib/validate.js'
import { evidenceSchema, listDisputes, submitEvidence } from '../services/disputes.js'
import { serializeDispute } from '../services/serialize.js'
import {
  cancelSubscription, chargeSchema, chargeSubscription, createSubscription, createSubscriptionSchema, listSubscriptions, simulateApproval, subscriptionDetail,
} from '../services/subscriptions.js'

// ── Pix Automático ────────────────────────────────────────────
export const recurring = new Hono<AppEnv>()

recurring.get('/subscriptions', async (c) => c.json(await listSubscriptions(c.get('auth').orgId, c.get('auth').mode, c.req.query())))

recurring.post('/subscriptions', async (c) => {
  const input = await body(c, createSubscriptionSchema)
  return c.json(await createSubscription(c.get('auth').orgId, c.get('auth').mode, input), 201)
})

recurring.get('/subscriptions/:id', async (c) => c.json(await subscriptionDetail(c.get('auth').orgId, c.req.param('id'))))

recurring.post('/subscriptions/:id/charge', async (c) => {
  const input = await body(c, chargeSchema)
  return c.json(await chargeSubscription(c.get('auth').orgId, c.req.param('id'), input), 201)
})

recurring.post('/subscriptions/:id/simulate', async (c) => c.json(await simulateApproval(c.get('auth').orgId, c.req.param('id'))))

recurring.post('/subscriptions/:id/cancel', requireRole('admin'), async (c) => c.json(await cancelSubscription(c.get('auth').orgId, c.req.param('id'))))

// ── Contestações (MED e chargeback) ───────────────────────────
recurring.get('/disputes', async (c) => c.json({ object: 'list', data: await listDisputes(c.get('auth').orgId, c.req.query()) }))

recurring.get('/disputes/:id', async (c) => {
  const [d] = await sql`select * from disputes where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!d) throw notFound('Contestação')
  return c.json(serializeDispute(d))
})

recurring.post('/disputes/:id/evidence', requireRole('admin'), async (c) => {
  const input = await body(c, evidenceSchema)
  return c.json(await submitEvidence(c.get('auth').orgId, c.req.param('id'), input))
})
