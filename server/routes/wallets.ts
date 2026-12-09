import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { sessionOnly, type AppEnv } from '../auth.js'
import { ApiError, badRequest } from '../lib/errors.js'
import { body } from '../lib/validate.js'
import { walletBaasReadiness } from '../services/wallet-baas.js'
import { PLATFORM_CHECKOUT_PAUSED } from '../services/payment-availability.js'
import { requireWalletAvailable } from '../services/wallet-availability.js'
import { cancelWalletBillingSubscription, receiveWalletBillingAsaasWebhook, startWalletBillingCheckout } from '../services/wallet-billing.js'
import {
  createWallet,
  createWalletPayout,
  createWalletPayoutDestination,
  createWalletSchema,
  disableWalletPayoutDestination,
  receiveWalletAsaasWebhook,
  syncWallet,
  syncWalletPayout,
  updateWalletMedDraft,
  updateWalletPayoutSettings,
  updateWalletRouting,
  walletBalance,
  walletDisputes,
  walletHolds,
  walletMedDraftSchema,
  walletMovements,
  walletReceivables,
  walletAnticipationSimulationSchema,
  walletOnboardingLink,
  walletPayoutDestinationSchema,
  walletPayoutSchema,
  walletPayoutSettings,
  walletPayoutSettingsSchema,
  walletPayouts,
  walletRoutingSchema,
  walletSnapshot,
  walletPayoutDestinations,
  simulateWalletAnticipation,
} from '../services/wallets.js'

export const walletRoutes = new Hono<AppEnv>()

// Pause the BaaS API itself, not just the dashboard. Keep cancellation
// available and keep inbound webhooks separate so existing events can settle.
walletRoutes.use('/wallet', requireWalletAvailable)
walletRoutes.use('/wallet/*', requireWalletAvailable)

const ownerOnly = (c: { get: (key: 'auth') => { role: string } }) => {
  if (c.get('auth').role !== 'owner') {
    throw new ApiError(403, 'permission', 'Só a dona da empresa pode abrir, configurar ou cancelar a Carteira.')
  }
}

walletRoutes.get('/wallet', async (c) => {
  const auth = c.get('auth')
  return c.json(await walletSnapshot(auth.orgId, auth.mode, auth.via === 'session' && auth.role === 'owner'))
})

walletRoutes.get('/wallet/balance', async (c) => {
  const auth = c.get('auth')
  return c.json(await walletBalance(auth.orgId, auth.mode, c.req.query('refresh') === 'true'))
})

// KYC, hosted billing and enabling the internal route are dashboard-only.
// An API key cannot silently collect personal KYC data or turn on a BaaS route.
walletRoutes.post('/wallet', sessionOnly, async (c) => {
  ownerOnly(c)
  return c.json(await createWallet(c.get('auth'), await body(c, createWalletSchema)), 201)
})

walletRoutes.post('/wallet/sync', sessionOnly, async (c) => {
  const auth = c.get('auth')
  return c.json(await syncWallet(auth.orgId, auth.mode, `user:${auth.userId}`))
})

walletRoutes.get('/wallet/onboarding-link', sessionOnly, async (c) => {
  ownerOnly(c)
  const auth = c.get('auth')
  return c.json(await walletOnboardingLink(auth.orgId, auth.mode))
})

walletRoutes.patch('/wallet/routing', sessionOnly, async (c) => {
  ownerOnly(c)
  return c.json(await updateWalletRouting(c.get('auth'), await body(c, walletRoutingSchema)))
})

walletRoutes.post('/wallet/billing/checkout', sessionOnly, async (c) => {
  ownerOnly(c)
  if (PLATFORM_CHECKOUT_PAUSED) throw new ApiError(503, 'api_error', 'A contratação da Carteira está temporariamente indisponível.', { code: 'billing_temporarily_unavailable' })
  const auth = c.get('auth')
  // The browser disables this action too, but charging before the BaaS
  // operation is ready would leave a customer with a paid product they cannot
  // open. Keep the availability gate on the server.
  const readiness = walletBaasReadiness(auth.mode)
  if (!readiness.ready) {
    throw new ApiError(503, 'api_error', readiness.reasons[0] ?? 'A Carteira ainda não está disponível para contratação.', { code: 'wallet_not_available' })
  }
  const result = await startWalletBillingCheckout({ orgId: auth.orgId, userId: auth.userId!, mode: auth.mode })
  return c.json(result, 'checkout_url' in result ? 201 : 200)
})

walletRoutes.post('/wallet/billing/cancel', sessionOnly, async (c) => {
  ownerOnly(c)
  return c.json(await cancelWalletBillingSubscription(c.get('auth').orgId))
})

walletRoutes.get('/wallet/payouts', async (c) => {
  const auth = c.get('auth')
  const requested = c.req.query('status')
  const status = requested && ['pending', 'processing', 'paid', 'failed', 'canceled'].includes(requested) ? requested : null
  if (requested && !status) throw badRequest('A situação do saque não é válida.', 'status')
  return c.json({ data: await walletPayouts(auth.orgId, auth.mode, status) })
})

walletRoutes.post('/wallet/payouts', async (c) => {
  const key = c.req.header('idempotency-key')
  if (!key) throw badRequest('Envie um cabeçalho Idempotency-Key único para cada saque. Ele impede que uma repetição envie o dinheiro duas vezes.', 'Idempotency-Key')
  return c.json(await createWalletPayout(c.get('auth'), await body(c, walletPayoutSchema), key), 201)
})

walletRoutes.post('/wallet/payouts/:id/sync', async (c) => {
  const auth = c.get('auth')
  return c.json(await syncWalletPayout(auth.orgId, auth.mode, c.req.param('id')))
})

walletRoutes.get('/wallet/payout-destinations', async (c) => {
  const auth = c.get('auth')
  return c.json({ data: await walletPayoutDestinations(auth.orgId, auth.mode) })
})

walletRoutes.post('/wallet/payout-destinations', sessionOnly, async (c) => {
  ownerOnly(c)
  return c.json(await createWalletPayoutDestination(c.get('auth'), await body(c, walletPayoutDestinationSchema)), 201)
})

walletRoutes.delete('/wallet/payout-destinations/:id', sessionOnly, async (c) => {
  ownerOnly(c)
  return c.json(await disableWalletPayoutDestination(c.get('auth'), c.req.param('id')))
})

walletRoutes.get('/wallet/payout-settings', async (c) => {
  const auth = c.get('auth')
  return c.json(await walletPayoutSettings(auth.orgId, auth.mode))
})

walletRoutes.patch('/wallet/payout-settings', sessionOnly, async (c) => {
  ownerOnly(c)
  const auth = c.get('auth')
  return c.json(await updateWalletPayoutSettings(auth.orgId, auth.mode, await body(c, walletPayoutSettingsSchema), `user:${auth.userId}`))
})

walletRoutes.get('/wallet/movements', async (c) => {
  const auth = c.get('auth')
  return c.json({ data: await walletMovements(auth.orgId, auth.mode) })
})

walletRoutes.get('/wallet/receivables', sessionOnly, async (c) => {
  ownerOnly(c)
  const auth = c.get('auth')
  return c.json({ data: await walletReceivables(auth.orgId, auth.mode) })
})

// Sarah exposes only Asaas's read-only simulation. Creating an anticipation
// needs an explicit operator decision and may require documents, so this route
// must never submit one as a side effect of opening the dashboard.
walletRoutes.post('/wallet/anticipations/simulate', sessionOnly, async (c) => {
  ownerOnly(c)
  return c.json(await simulateWalletAnticipation(c.get('auth'), await body(c, walletAnticipationSimulationSchema)))
})

walletRoutes.get('/wallet/holds', async (c) => {
  const auth = c.get('auth')
  return c.json({ data: await walletHolds(auth.orgId, auth.mode) })
})

walletRoutes.get('/wallet/disputes', async (c) => {
  const auth = c.get('auth')
  return c.json({ data: await walletDisputes(auth.orgId, auth.mode) })
})

walletRoutes.patch('/wallet/disputes/:id/draft', sessionOnly, async (c) => {
  return c.json(await updateWalletMedDraft(c.get('auth'), c.req.param('id'), await body(c, walletMedDraftSchema)))
})

/** Asaas sends BaaS events here, independently from merchant connection webhooks. */
export const walletInbound = new Hono()
walletInbound.use('*', bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: 'payload too large' }, 413) }))
walletInbound.post('/asaas', async (c) => {
  const result = await receiveWalletAsaasWebhook(await c.req.text(), c.req.header('asaas-access-token'))
  if (!result.accepted) return c.json({ error: 'unauthorized' }, 401)
  return c.json({ received: true, ...(result.duplicate ? { duplicate: true } : {}), ...(result.matched === false ? { matched: false } : {}) })
})

// The R$ 13 subscription always has an independent token and event inbox. It
// may intentionally use the platform's Asaas merchant account, while staying
// separate from both platform-plan billing (/billing/asaas) and BaaS events.
walletInbound.post('/billing/asaas', async (c) => {
  const result = await receiveWalletBillingAsaasWebhook(await c.req.text(), c.req.header('asaas-access-token'))
  if (!result.accepted) return c.json({ error: 'unauthorized' }, 401)
  return c.json({ received: true, ...(result.duplicate ? { duplicate: true } : {}) })
})
