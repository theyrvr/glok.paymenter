import { Hono } from 'hono'
import type { AppEnv } from '../auth.js'
import { redis } from '../lib/redis.js'
import { sql } from '../lib/db.js'
import { notFound } from '../lib/errors.js'
import { body } from '../lib/validate.js'
import { disputeProofs, evidenceSchema, listDisputes, syncDisputes, submitEvidence } from '../services/disputes.js'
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

recurring.post('/subscriptions/:id/cancel', async (c) => c.json(await cancelSubscription(c.get('auth').orgId, c.req.param('id'))))

// ── Contestações (MED e chargeback) ───────────────────────────
recurring.get('/disputes', async (c) => c.json({ object: 'list', data: await listDisputes(c.get('auth').orgId, c.get('auth').mode, c.req.query()) }))
// Accounts without MED webhooks (Efí) are asked now; at most once a minute per company
recurring.post('/disputes/sync', async (c) => {
  const orgId = c.get('auth').orgId
  if (!(await redis().set(`disputesync:${orgId}`, '1', 'EX', 60, 'NX'))) return c.json({ skipped: true })
  return c.json(await syncDisputes(orgId))
})

recurring.get('/disputes/:id', async (c) => {
  const [d] = await sql`select * from disputes where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!d) throw notFound('Contestação')
  return c.json(serializeDispute(d))
})

// What the sale proves and what is missing, with the dossier sent as the proof link
recurring.get('/disputes/:id/proofs', async (c) => c.json(await disputeProofs(c.get('auth').orgId, c.req.param('id'))))

recurring.post('/disputes/:id/evidence', async (c) => {
  const input = await body(c, evidenceSchema)
  return c.json(await submitEvidence(c.get('auth').orgId, c.req.param('id'), input))
})
