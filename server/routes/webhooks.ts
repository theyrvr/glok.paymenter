import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../auth.js'
import { sql } from '../lib/db.js'
import { safeEqual } from '../lib/crypto.js'
import { mtlsWebhookBase, verifyWebhookIngress, webhookMode } from '../lib/webhook-ingress.js'
import { badRequest, notFound } from '../lib/errors.js'
import { id, randomString } from '../lib/ids.js'
import { endpointSecret, secretOf, tokenOf } from '../lib/secrets.js'
import { body } from '../lib/validate.js'
import { getProvider, logLine, ProviderError } from '../providers/index.js'
import { deliver, emit, EVENT_TYPES } from '../services/events.js'
import { upsertDispute } from '../services/disputes.js'
import { applyProviderUpdate, contextFor } from '../services/payments.js'
import { applyAuthorizationUpdate, recordRecurringCharge } from '../services/subscriptions.js'
import { applyPayoutEvent } from '../services/payouts.js'
import { applySubaccountEvent } from '../services/subaccounts.js'
import type { AccountRow } from '../services/routing.js'

// ── Outbound: merchant endpoints ──────────────────────────────
export const webhookEndpoints = new Hono<AppEnv>()

// The secret is stored encrypted; the dashboard and the API show it in the clear to whoever can see the endpoint
const serializeEndpoint = (r: any) => ({ object: 'webhook_endpoint', ...r, secret: secretOf(r), org_id: undefined })

const endpointSchema = z.object({
  url: z.string().url().refine((u) => u.startsWith('https://') || u.startsWith('http://localhost'), 'O endereço precisa começar com https://'),
  description: z.string().max(200).optional(),
  events: z.array(z.enum(['*', ...EVENT_TYPES] as [string, ...string[]])).min(1).default(['*']),
  enabled: z.boolean().default(true),
  /** Only events of charges created by this key ("key:<id>"): the endpoint of one bot or plugin */
  only_source: z.string().regex(/^key:key_\w+$/, 'Escolha uma chave desta empresa.').nullable().optional(),
})

async function checkSource(orgId: string, source: string | null | undefined) {
  if (!source) return
  const [k] = await sql`select 1 from api_keys where org_id = ${orgId} and id = ${source.slice(4)}`
  if (!k) throw badRequest('Essa chave não é desta empresa.', 'only_source')
}

webhookEndpoints.get('/webhook-endpoints', async (c) => {
  const rows = await sql`
    select e.*, (select count(*)::int from webhook_deliveries d where d.endpoint_id = e.id and d.status = 'failed') as failed_count
    from webhook_endpoints e where org_id = ${c.get('auth').orgId} and oauth_grant_id is null order by created_at`
  return c.json({ data: rows.map(serializeEndpoint) })
})

webhookEndpoints.post('/webhook-endpoints', async (c) => {
  const input = await body(c, endpointSchema)
  await checkSource(c.get('auth').orgId, input.only_source)
  const ref = { id: id('we'), org_id: c.get('auth').orgId }
  const [r] = await sql`insert into webhook_endpoints ${sql({ ...ref, ...input, events: input.events, secret: endpointSecret.seal(ref, `whsec_${randomString(32)}`) })} returning *`
  return c.json(serializeEndpoint(r), 201)
})

webhookEndpoints.patch('/webhook-endpoints/:id', async (c) => {
  const input = await body(c, endpointSchema.partial())
  await checkSource(c.get('auth').orgId, input.only_source)
  const patch: Record<string, unknown> = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined))
  if (input.events) patch.events = sql.array(input.events)
  if (!Object.keys(patch).length) throw badRequest('Nothing to update')
  const [r] = await sql`update webhook_endpoints set ${sql(patch as any)} where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId} and oauth_grant_id is null returning *`
  if (!r) throw notFound('Endereço')
  return c.json(serializeEndpoint(r))
})

webhookEndpoints.delete('/webhook-endpoints/:id', async (c) => {
  const r = await sql`delete from webhook_endpoints where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId} and oauth_grant_id is null`
  if (!r.count) throw notFound('Endereço')
  return c.json({ deleted: true })
})

webhookEndpoints.get('/webhook-endpoints/:id/deliveries', async (c) => {
  const rows = await sql`
    select d.*, ev.type from webhook_deliveries d join webhook_endpoints e on e.id = d.endpoint_id join events ev on ev.id = d.event_id
    where d.endpoint_id = ${c.req.param('id')} and e.org_id = ${c.get('auth').orgId} order by d.created_at desc limit 50`
  return c.json({ data: rows })
})

webhookEndpoints.post('/webhook-endpoints/:id/test', async (c) => {
  const [e] = await sql`select * from webhook_endpoints where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!e) throw notFound('Endereço')
  const evt = { id: id('evt'), org_id: e.org_id, type: 'ping', data: { message: 'Hello from SuyPay 👋', endpoint_id: e.id } as any }
  await sql`insert into events ${sql(evt)}`
  const d = { id: id('whd'), endpoint_id: e.id, event_id: evt.id, status: 'pending' }
  await sql`insert into webhook_deliveries ${sql(d)}`
  return c.json(await deliver(d.id))
})

webhookEndpoints.post('/webhook-deliveries/:id/retry', async (c) => {
  const [d] = await sql`
    select d.id from webhook_deliveries d join webhook_endpoints e on e.id = d.endpoint_id
    where d.id = ${c.req.param('id')} and e.org_id = ${c.get('auth').orgId}`
  if (!d) throw notFound('Envio')
  await sql`update webhook_deliveries set status = 'pending', attempts = 0 where id = ${d.id}`
  return c.json(await deliver(d.id))
})

// ── Inbound: gateways → SuyPay ──────────────────────────────────
export const inbound = new Hono()

inbound.post('/:provider/:accountId', async (c) => {
  const [account] = await sql<AccountRow[]>`select * from provider_accounts where id = ${c.req.param('accountId')} and provider = ${c.req.param('provider')}`
  // Unknown account / bad token: 404 so the gateway stops retrying a URL that will never work
  if (!account) return c.json({ error: 'not found' }, 404)
  const token = tokenOf(account)
  if (!safeEqual(c.req.query('token') ?? '', token)) return c.json({ error: 'not found' }, 404)

  // Production Pix notifications require client-certificate verification at the TLS edge.
  // In polling mode no Inter webhook is registered, including legacy direct URLs.
  if (webhookMode(account.provider, account.environment) === 'polling')
    return c.json({ error: 'webhook unavailable; payment is checked with Inter directly' }, 404)

  const raw = await c.req.text()
  if (mtlsWebhookBase(account.provider, account.environment)) {
    const secret = process.env.WEBHOOK_INGRESS_SECRET
    const path = new URL(c.req.url).pathname + new URL(c.req.url).search
    if (!secret || !verifyWebhookIngress(secret, c.req.header('x-suypay-ingress-time'), c.req.header('x-suypay-ingress-signature'), path, raw))
      return c.json({ error: 'unauthorized ingress' }, 401)
  }
  const headers: Record<string, string> = {}
  c.req.raw.headers.forEach((v, k) => (headers[k.toLowerCase()] = v))
  const adapter = getProvider(account.provider)
  const ctx = contextFor(account)
  try {
    const ev = await adapter.parseWebhook(ctx, { headers, body: raw, query: c.req.query(), webhookSecret: token })
    if (!ev) return c.json({ received: true, ignored: true })
    if (ev.accountPixAutomaticStatus) await sql`update provider_accounts set pix_automatic_status = ${ev.accountPixAutomaticStatus} where id = ${account.id}`
    if (ev.authorization) await applyAuthorizationUpdate(account, ev.authorization, ev.raw)
    if (ev.recurringCharge) { await recordRecurringCharge(account, ev); return c.json({ received: true }) }
    if (ev.payout) await applyPayoutEvent(account, ev.payout, ev.raw)
    if (ev.subaccount) await applySubaccountEvent(account, ev.subaccount.providerSubaccountId)
    if (ev.dispute) await upsertDispute(account, ev)
    if (!ev.providerPaymentId || !ev.status) return c.json({ received: true })
    const [payment] = await sql`select * from payments where provider_account_id = ${account.id} and provider_payment_id = ${ev.providerPaymentId}`
    if (!payment) {
      await emit(account.org_id, 'ping', { note: 'webhook for unknown payment', provider_payment_id: ev.providerPaymentId }, { provider: account.provider, raw: ev.raw })
      return c.json({ received: true, matched: false })
    }
    await applyProviderUpdate(payment, ev)
    return c.json({ received: true })
  } catch (e) {
    if (e instanceof ProviderError && e.status === 401) return c.json({ error: e.message }, 401)
    console.error(`[webhook ${account.provider} ${account.id}]`, logLine(e))
    return c.json({ error: 'processing failed' }, 500) // 5xx → gateway retries later
  }
})
