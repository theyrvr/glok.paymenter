import { sql } from '../lib/db.js'
import { hmacHex } from '../lib/crypto.js'
import { id } from '../lib/ids.js'
import { secretOf } from '../lib/secrets.js'
import { publish } from './live.js'

export type EventType =
  | 'payment.created' | 'payment.processing' | 'payment.succeeded' | 'payment.failed' | 'payment.attempt_failed' | 'payment.canceled'
  | 'payment.refunded' | 'payment.partially_refunded' | 'refund.created' | 'refund.updated' | 'reconciliation.completed'
  | 'dispute.created' | 'dispute.updated' | 'dispute.closed'
  | 'subscription.created' | 'subscription.activated' | 'subscription.canceled' | 'subscription.refused' | 'subscription.expired' | 'subscription.past_due'
  | 'payout.created' | 'payout.updated' | 'payout.paid' | 'payout.failed' | 'payout.canceled' | 'payout_destination.created'
  | 'subaccount.created' | 'subaccount.updated'
  | 'ping'

export const EVENT_TYPES: EventType[] = [
  'payment.created', 'payment.processing', 'payment.succeeded', 'payment.failed', 'payment.attempt_failed', 'payment.canceled',
  'payment.refunded', 'payment.partially_refunded', 'refund.created', 'refund.updated', 'reconciliation.completed',
  'dispute.created', 'dispute.updated', 'dispute.closed',
  'subscription.created', 'subscription.activated', 'subscription.canceled', 'subscription.refused', 'subscription.expired', 'subscription.past_due',
  'payout.created', 'payout.updated', 'payout.paid', 'payout.failed', 'payout.canceled', 'payout_destination.created',
  'subaccount.created', 'subaccount.updated',
]

const BACKOFF_MIN = [1, 5, 30, 120, 360, 720, 1440] // minutes between attempts
const MAX_ATTEMPTS = BACKOFF_MIN.length + 1

/** Signs like Stripe: Sarah-Signature (and legacy SuyPay-Signature): t=<unix>,v1=<hex hmac of "t.body"> */
export function sign(secret: string, body: string, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${hmacHex(secret, `${t}.${body}`)}`
}

/** Persist a normalized event and fan it out to the org's webhook endpoints. */
export async function emit(orgId: string, type: EventType, data: unknown, opts: { paymentId?: string; provider?: string; raw?: unknown } = {}) {
  const mode = await modeOf(data, opts.paymentId)
  const evt = {
    id: id('evt'), org_id: orgId, type, payment_id: opts.paymentId ?? null, provider: opts.provider ?? null, mode,
    data: data as any, raw: (opts.raw ?? null) as any, created_at: new Date(),
  }
  await sql`insert into events ${sql(evt)}`
  // "ping" is Sarah's own note (a webhook for a payment we don't know): kept in the log, never sent out
  if (type === 'ping') return evt
  await publish(orgId, type, data, opts.paymentId, mode)
  // the phone app (sale, dispute, payout): a few seconds at most, never failing the event
  await (await import('./notify.js')).notifyDevices(orgId, type, data, mode).catch((e) => console.error('[push]', (e as Error).message))
  if (PAID_TYPES.has(type)) await countPaid(data)
  // an OAuth app's fee that goes by Pix leaves the account once the sale is paid (services/appfees.ts)
  if (type === 'payment.succeeded' && opts.paymentId && (data as any)?.application_fee?.via === 'pix') {
    await (await import('./appfees.js')).sendFeeByPix(opts.paymentId).catch((e) => console.error('[app fee]', (e as Error).message))
  }
  // integrations never hold the event up: a slow tool is retried later
  await (await import('./integrations.js')).fanOut(orgId, type, evt.id, opts.paymentId).catch((e) => console.error('[integrations]', (e as Error).message))
  let endpoints: any[] = await sql`select id, only_source from webhook_endpoints where org_id = ${orgId} and enabled and (${type} = any(events) or '*' = any(events))`
  // An endpoint tied to one key or app (a bot) hears only about the charges that key or app created
  if (endpoints.some((e) => e.only_source)) {
    const [p] = opts.paymentId ? await sql`select created_by from payments where id = ${opts.paymentId}` : []
    endpoints = endpoints.filter((e) => !e.only_source || (p?.created_by && p.created_by === e.only_source))
  }
  if (endpoints.length) {
    const deliveries = endpoints.map((e) => ({ id: id('whd'), endpoint_id: e.id, event_id: evt.id, status: 'pending', next_retry_at: new Date() }))
    await sql`insert into webhook_deliveries ${sql(deliveries)}`
    await Promise.allSettled(deliveries.map((d) => deliver(d.id)))
  }
  return evt
}

/** The event's mode: its object's own, or its payment's (a dispute has none of its own). Null = the company's, both modes. */
async function modeOf(data: any, paymentId?: string): Promise<'test' | 'live' | null> {
  if (data?.mode === 'test' || data?.mode === 'live') return data.mode
  if (!paymentId) return null
  const [p] = await sql`select mode from payments where id = ${paymentId}`
  return p?.mode ?? null
}

const PAID_TYPES = new Set(['payment.succeeded', 'payment.partially_refunded', 'payment.refunded'])

/**
 * Sarah's own numbers (the landing page shows them): each real sale counted once, the first time it is seen paid.
 * Test mode and the Sarah test account never count.
 */
async function countPaid(p: any) {
  if (p?.mode !== 'live' || !p.paid_at || !p.id || p.provider === 'sandbox' || typeof p.amount !== 'number') return
  try {
    await sql`insert into platform_paid (payment_id, method, provider, amount, paid_at) values (${p.id}, ${p.method ?? null}, ${p.provider ?? null}, ${p.amount}, ${new Date(p.paid_at)})
      on conflict do nothing`
  } catch (e) { console.error('[platform_paid]', (e as Error).message) }
}

export function eventPayload(e: any) {
  return { id: e.id, object: 'event', type: e.type, created: Math.floor(new Date(e.created_at).getTime() / 1000), data: { object: e.data } }
}

export async function deliver(deliveryId: string) {
  const [d] = await sql`
    select d.*, e.url, e.secret, e.org_id, e.oauth_grant_id, ev.id as evt_id, ev.type, ev.data, ev.created_at as evt_created
    from webhook_deliveries d join webhook_endpoints e on e.id = d.endpoint_id join events ev on ev.id = d.event_id
    where d.id = ${deliveryId}`
  if (!d) return
  // an app hears from many companies: each event says which one
  const body = JSON.stringify({ ...eventPayload({ id: d.evt_id, type: d.type, data: d.data, created_at: d.evt_created }), ...(d.oauth_grant_id ? { organization: d.org_id } : {}) })
  let code: number | null = null
  let text = ''
  try {
    const signature = sign(secretOf({ id: d.endpoint_id, org_id: d.org_id, secret: d.secret }), body)
    const res = await fetch(d.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Keep the previous user agent exactly: some receivers use it as an allow-list signal.
        'User-Agent': 'SuyPay-Webhooks/1.0',
        'Sarah-Signature': signature,
        'Sarah-Event-Id': d.evt_id,
        'SuyPay-Signature': signature,
        'SuyPay-Event-Id': d.evt_id,
      },
      body,
      signal: AbortSignal.timeout(8000),
    })
    code = res.status
    text = (await res.text()).slice(0, 1000)
  } catch (e) {
    text = (e as Error).message
  }
  const attempts = d.attempts + 1
  const ok = code !== null && code >= 200 && code < 300
  const status = ok ? 'succeeded' : attempts >= MAX_ATTEMPTS ? 'failed' : 'pending'
  const next = status === 'pending' ? new Date(Date.now() + BACKOFF_MIN[attempts - 1] * 60_000) : null
  await sql`update webhook_deliveries set status = ${status}, attempts = ${attempts}, response_code = ${code}, response_body = ${text}, next_retry_at = ${next}, updated_at = now() where id = ${deliveryId}`
  return { status, code }
}

export async function retryDueDeliveries(limit = 200) {
  const due = await sql`select id from webhook_deliveries where status = 'pending' and next_retry_at <= now() order by next_retry_at limit ${limit}`
  const results = await Promise.allSettled(due.map((d) => deliver(d.id)))
  return { attempted: due.length, succeeded: results.filter((r) => r.status === 'fulfilled' && r.value?.status === 'succeeded').length }
}
