import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { secureHeaders } from 'hono/secure-headers'
import { bodyLimit } from 'hono/body-limit'
import { authorize, requireAuth, sessionOnly, type AppEnv } from './auth.js'
import { env } from './env.js'
import { sql } from './lib/db.js'
import { ApiError } from './lib/errors.js'
import { auth } from './routes/auth.js'
import { oauth, oauthDashboard } from './routes/oauth.js'
import { publicStats } from './routes/stats.js'
import { invites } from './routes/invites.js'
import { misc } from './routes/misc.js'
import { orgs } from './routes/orgs.js'
import { cardRoutes } from './routes/cards.js'
import { integrationRoutes } from './routes/integrations.js'
import { paymentRoutes } from './routes/payments.js'
import { publicRoutes } from './routes/public.js'
import { recurring } from './routes/recurring.js'
import { providerRoutes } from './routes/providers.js'
import { payoutRoutes } from './routes/payouts.js'
import { subaccountRoutes } from './routes/subaccounts.js'
import { inbound, webhookEndpoints } from './routes/webhooks.js'
import { retryDueDeliveries } from './services/events.js'
import { syncPendingRefunds } from './services/payments.js'
import { syncOpenPayouts } from './services/payouts.js'
import { retryFeeTransfers } from './services/appfees.js'
import { syncPendingSubaccounts } from './services/subaccounts.js'
import { defendOpenMeds, syncDisputes } from './services/disputes.js'
import { runReconciliation } from './services/reconcile.js'
import { runDueCycles } from './services/subscriptions.js'
import { retryDueIntegrations } from './services/integrations.js'
import { openapi } from './openapi.js'
import { logLine } from './providers/index.js'
import { stream } from './services/live.js'
import { riskRoutes } from './routes/risk.js'
import { deviceRoutes } from './routes/devices.js'
import { addressRoutes } from './routes/address.js'
import { releases } from './routes/releases.js'
import { billingInbound, billingRoutes } from './routes/billing.js'
import { admin } from './routes/admin.js'
import { walletInbound, walletRoutes } from './routes/wallets.js'
import { reconcileWallets } from './services/wallets.js'
import { defendOpenPlatformBillingChargebacks } from './services/platform-finance.js'

const v1 = new Hono<AppEnv>()
v1.use('*', requireAuth)
v1.use('*', authorize)
v1.get('/stream', sessionOnly, stream)
v1.route('/orgs', orgs)
v1.route('/', providerRoutes)
v1.route('/', paymentRoutes)
v1.route('/', cardRoutes)
v1.route('/', integrationRoutes)
v1.route('/', recurring)
v1.route('/', payoutRoutes)
v1.route('/', riskRoutes)
v1.route('/', subaccountRoutes)
v1.route('/', webhookEndpoints)
v1.route('/', misc)
v1.route('/', oauthDashboard)
  v1.route('/', deviceRoutes)
  v1.route('/', billingRoutes)
  v1.route('/', walletRoutes)

const cron = new Hono()
cron.use('*', async (c, next) => {
  if (!env.CRON_SECRET || c.req.header('authorization') !== `Bearer ${env.CRON_SECRET}`) return c.json({ error: 'unauthorized' }, 401)
  return next()
})
cron.get('/webhooks', async (c) => c.json({ ...(await retryDueDeliveries()), integrations: await retryDueIntegrations() }))
cron.get('/reconcile', async (c) => {
  const end = new Date()
  const start = new Date(end.getTime() - 2 * 86400_000)
  const orgsWithPayments = await sql`select distinct org_id from payments where created_at >= ${start}`
  for (const o of orgsWithPayments) await runReconciliation(o.org_id, start, end)
  // same daily slot: create the next cycle of each Pix Automático that is due
  const cycles = await runDueCycles()
  // refunds older than the window above that the account hasn't confirmed yet
  const refunds = await syncPendingRefunds()
  // saques/transferências still open: a webhook may have been lost
  const payouts = await syncOpenPayouts()
  // OAuth app fees sent by Pix that didn't go through yet (the sale's money wasn't available)
  const appFees = await retryFeeTransfers()
  // subaccounts waiting for the provider's approval
  const subaccounts = await syncPendingSubaccounts()
  // MED of accounts that only report it on request (Efí)
  const disputes = await syncDisputes()
  // and every MED still without a defense gets one written by the AI
  const meds = await defendOpenMeds()
  // Billing chargebacks are review-only drafts. Sarah never submits one to
  // Asaas without evidence and an explicit operational decision.
  const billingDisputes = await defendOpenPlatformBillingChargebacks()
  // Carteira's private BaaS state is reconciled separately from merchant
  // gateway connections; an uncertain transfer is only read back, never sent
  // again by this job.
  const wallets = await reconcileWallets()
  return c.json({ organizations: orgsWithPayments.length, cycles, refunds, payouts, appFees, subaccounts, disputes, meds, billingDisputes, wallets })
})

export const app = new Hono().basePath('/api')

// Paths may contain webhook, invitation and OAuth tokens. Log the matched route
// template only: Hono keeps it separately from the incoming path and query.
app.use('*', async (c, next) => {
  const started = Date.now()
  await next()
  const route = c.req.routePath || '/unknown'
  console.info(`${c.req.method} ${route} ${c.res.status} ${Date.now() - started}ms`)
})
// Keep route-specific protections intact: the private administration API uses
// DENY rather than the default SAMEORIGIN frame policy.
app.use('*', secureHeaders({ overwrite: false }))
// Keep JSON validation bounded even on routes whose schema accepts collections.
// The largest intentional browser body is the organization logo (2 MiB).
app.use('*', bodyLimit({ maxSize: 2 * 1024 * 1024, onError: (c) => c.json({ error: { type: 'invalid_request', message: 'Pedido grande demais.' } }, 413) }))
app.use('*', async (c, next) => {
  c.header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  await next()
})
// The site (www.), panel (dash.) and payment page (checkout.) call api.<domain> from the browser. Only our own origins
// get the session cookie; anyone else can still call /v1 with an API key in Authorization (no cookie).
// Sarah is the public header name; retain SuyPay-* so existing dashboards and API clients keep working.
const allowHeaders = ['Authorization', 'Content-Type', 'Idempotency-Key', 'Sarah-Org', 'Sarah-Mode', 'SuyPay-Org', 'SuyPay-Mode', 'x-payment-token']
const own = cors({ origin: (o) => (env.isOwnOrigin(o) ? o : null), credentials: true, allowHeaders, maxAge: 600 })
const open = cors({ origin: '*', allowHeaders, maxAge: 600 })
app.use('/v1/*', (c, next) => (env.isOwnOrigin(c.req.header('origin') ?? '') ? own : open)(c, next))
app.use('/auth/*', own)
app.use('/invites/*', own)
app.use('/public/*', open)

app.get('/health', async (c) => {
  const started = Date.now()
  await sql`select 1`
  return c.json({ ok: true, service: 'suypay-api', db_ms: Date.now() - started })
})
app.get('/robots.txt', (c) => c.text('User-agent: *\nDisallow: /\n', 200, { 'Content-Type': 'text/plain; charset=utf-8' }))
app.get('/openapi.json', (c) => c.json(openapi))
app.route('/auth', auth)
app.route('/invites', invites)
app.route('/public', publicRoutes)
app.route('/public', publicStats)
app.route('/public', addressRoutes)
app.route('/oauth', oauth)
app.route('/v1', v1)
app.route('/webhooks', inbound)
app.route('/billing', billingInbound)
app.route('/wallets', walletInbound)
app.route('/admin', admin)
app.route('/cron', cron)
app.route('/internal', releases)

app.notFound((c) => c.json({ error: { type: 'not_found', message: `Essa rota não existe: ${c.req.method} ${c.req.path}` } }, 404))
app.onError((err, c) => {
  if (err instanceof ApiError) return c.json(err.toJSON(), err.status)
  console.error(logLine(err))
  return c.json({ error: { type: 'api_error', message: 'Algo deu errado do nosso lado. Tente de novo; se continuar, fale com o suporte.' } }, 500)
})
