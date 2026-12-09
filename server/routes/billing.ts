import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { sessionOnly, type AppEnv } from '../auth.js'
import { ApiError } from '../lib/errors.js'
import { body } from '../lib/validate.js'
import { billingSnapshot, cancelBillingSubscription, receiveBillingAsaasWebhook, startBillingCheckout } from '../services/billing.js'
import { BILLING_INTERVAL_ORDER, BILLING_PLAN_ORDER } from '../../shared/plans.js'

export const billingRoutes = new Hono<AppEnv>()
billingRoutes.use('*', sessionOnly)

const ownerOnly = (c: { get: (key: 'auth') => { role: string } }) => {
  if (c.get('auth').role !== 'owner') throw new ApiError(403, 'permission', 'Só a dona da empresa pode contratar ou cancelar o plano.')
}

billingRoutes.get('/billing/plan', async (c) => {
  const owner = c.get('auth').role === 'owner'
  return c.json({ ...(await billingSnapshot(c.get('auth').orgId, owner)), can_manage: owner })
})

billingRoutes.post('/billing/checkout', async (c) => {
  ownerOnly(c)
  const input = await body(c, z.object({
    plan: z.enum(BILLING_PLAN_ORDER),
    interval: z.enum(BILLING_INTERVAL_ORDER).default('monthly'),
  }))
  const result = await startBillingCheckout({
    orgId: c.get('auth').orgId,
    userId: c.get('auth').userId!,
    plan: input.plan,
    interval: input.interval,
  })
  return c.json(result, 'checkout_url' in result ? 201 : 200)
})

billingRoutes.post('/billing/cancel', async (c) => {
  ownerOnly(c)
  return c.json(await cancelBillingSubscription(c.get('auth').orgId))
})

/** Asaas sends this directly, without the browser session or CORS. */
export const billingInbound = new Hono()
billingInbound.use('*', bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: 'payload too large' }, 413) }))
billingInbound.post('/asaas', async (c) => {
  const result = await receiveBillingAsaasWebhook(await c.req.text(), c.req.header('asaas-access-token'))
  if (!result.accepted) return c.json({ error: 'unauthorized' }, 401)
  return c.json({ received: true, ...(result.duplicate ? { duplicate: true } : {}) })
})
