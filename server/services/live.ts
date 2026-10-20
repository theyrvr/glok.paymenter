import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { redis } from '../lib/redis.js'
import type { AppEnv } from '../auth.js'
import { notice } from './notify.js'

/**
 * Live dashboard: every event is published on a Redis channel per org, and each open dashboard listens through
 * Server-Sent Events. Vercel functions can't hold a WebSocket, but they can stream a response for a few minutes:
 * the stream closes itself before the function limit and the browser's EventSource reconnects on its own.
 */
const channel = (orgId: string) => `live:${orgId}`
const LIFETIME_MS = 240_000 // under Vercel's 300 s
const HEARTBEAT_MS = 20_000 // keeps proxies from dropping an idle connection

/**
 * Only what the dashboard needs to refresh and show a toast; the screens refetch the full objects. `notice` is the
 * same text the phone gets (services/notify.ts), so the open panel and the phone never say it differently.
 * `mode` is the event's (emit resolves a dispute's from its payment); null reaches both modes.
 */
export async function publish(orgId: string, type: string, data: any, paymentId?: string | null, mode: string | null = data?.mode ?? null) {
  // a toast only says what it knows: an event without a mode refreshes the screens but tells nothing
  const n = mode === 'test' || mode === 'live' ? notice(type, { ...data, mode }) : null
  const msg = {
    type, id: typeof data?.id === 'string' ? data.id : null, payment_id: paymentId ?? null, mode,
    amount: typeof data?.amount === 'number' ? data.amount : null,
    customer: typeof data?.customer === 'object' ? data.customer?.name ?? null : null,
    notice: n ? { kind: n.kind, title: n.title, body: n.body, url: n.url, tone: n.tone } : null,
  }
  try {
    await redis().publish(channel(orgId), JSON.stringify(msg))
    // the customer's payment page listens to its own payment only, and learns nothing but that it changed
    if (paymentId && /^(payment|refund|dispute)\./.test(type)) await redis().publish(payChannel(paymentId), JSON.stringify({ type }))
  } catch { /* live updates are best effort; polling still covers it */ }
}

const payChannel = (paymentId: string) => `live:pay:${paymentId}`

/**
 * The payment page's stream (/api/public/payments/:id/stream?t=...). Each message only says "this payment changed";
 * the page then reads it again through the public endpoint, which shows the payer only what it always did.
 */
export function paymentStream(c: Context, paymentId: string) {
  c.header('Cache-Control', 'no-cache, no-transform')
  c.header('X-Accel-Buffering', 'no')
  c.header('Referrer-Policy', 'no-referrer')
  return streamSSE(c, async (s) => {
    const sub = redis().duplicate()
    let done: () => void = () => {}
    const finished = new Promise<void>((r) => (done = r))
    sub.on('message', (_ch, raw) => {
      let type = 'payment.updated'
      try { type = String(JSON.parse(raw).type ?? type) } catch { /* keep the generic one */ }
      s.writeSSE({ event: 'changed', data: JSON.stringify({ type }) }).catch(done)
    })
    await sub.subscribe(payChannel(paymentId))
    await s.writeSSE({ event: 'ready', data: '{}', retry: 2000 })
    const beat = setInterval(() => s.write(': ping\n\n').catch(done), HEARTBEAT_MS)
    const end = setTimeout(done, LIFETIME_MS)
    s.onAbort(done)
    await finished
    clearInterval(beat); clearTimeout(end)
    sub.disconnect()
  })
}

export function stream(c: Context<AppEnv>) {
  const { orgId, mode } = c.get('auth')
  c.header('Cache-Control', 'no-cache, no-transform')
  c.header('X-Accel-Buffering', 'no')
  return streamSSE(c, async (s) => {
    // a connection in subscribe mode can't run other commands, so each stream gets its own
    const sub = redis().duplicate()
    let done: () => void = () => {}
    const finished = new Promise<void>((r) => (done = r))
    sub.on('message', (_ch, raw) => {
      try {
        const m = JSON.parse(raw)
        if (m.mode && m.mode !== mode) return
        s.writeSSE({ event: 'suypay', data: raw }).catch(done)
      } catch { /* ignore malformed */ }
    })
    await sub.subscribe(channel(orgId))
    await s.writeSSE({ event: 'ready', data: '{}', retry: 1500 })
    const beat = setInterval(() => s.write(': ping\n\n').catch(done), HEARTBEAT_MS)
    const end = setTimeout(done, LIFETIME_MS)
    s.onAbort(done)
    await finished
    clearInterval(beat); clearTimeout(end)
    sub.disconnect()
  })
}

/*
 * The computer app (desktop/, Windows and Linux) has no push service like FCM: each one registered in Configuração
 * keeps this stream open, and services/notify.ts hands it the same notification a phone would get. The last ones
 * stay in Redis for an hour, so an app that was reconnecting (the stream closes every few minutes) or asleep gets
 * what it missed: EventSource sends back the last id it saw.
 */
const devChannel = (deviceId: string) => `live:dev:${deviceId}`
const devBuffer = (deviceId: string) => `notify:buf:${deviceId}`
const KEEP = 20

export type DeviceNotice = { title: string; body: string; url: string; tone: string; org: string; mode: string; kind: string; tag?: string }

/** Queues one notification for a computer and wakes its stream. 'sent' = an app was listening right now. */
export async function deliverToDevice(deviceId: string, n: DeviceNotice): Promise<'sent' | 'queued'> {
  const r = redis()
  const id = await r.incr(`notify:seq:${deviceId}`)
  const raw = JSON.stringify({ id, ...n, at: Date.now() })
  await r.multi().lpush(devBuffer(deviceId), raw).ltrim(devBuffer(deviceId), 0, KEEP - 1).expire(devBuffer(deviceId), 3600).expire(`notify:seq:${deviceId}`, 30 * 86400).exec()
  const listening = await r.publish(devChannel(deviceId), raw)
  return listening > 0 ? 'sent' : 'queued'
}

export function deviceStream(c: Context<AppEnv>, deviceId: string, lastSeen: number) {
  c.header('Cache-Control', 'no-cache, no-transform')
  c.header('X-Accel-Buffering', 'no')
  return streamSSE(c, async (s) => {
    const sub = redis().duplicate()
    let done: () => void = () => {}
    const finished = new Promise<void>((r) => (done = r))
    let sentUpTo = lastSeen
    const send = (raw: string) => {
      let id = 0
      try { id = Number(JSON.parse(raw).id) || 0 } catch { return }
      if (id <= sentUpTo) return
      sentUpTo = id
      s.writeSSE({ event: 'notice', id: String(id), data: raw }).catch(done)
    }
    sub.on('message', (_ch, raw) => send(raw))
    await sub.subscribe(devChannel(deviceId))
    await s.writeSSE({ event: 'ready', data: '{}', retry: 2000 })
    // what arrived while the app wasn't listening, oldest first (only after a first connection: a fresh app starts now)
    if (lastSeen > 0) for (const raw of (await redis().lrange(devBuffer(deviceId), 0, KEEP - 1)).reverse()) send(raw)
    else sentUpTo = Number(await redis().get(`notify:seq:${deviceId}`)) || 0
    const beat = setInterval(() => s.write(': ping\n\n').catch(done), HEARTBEAT_MS)
    const end = setTimeout(done, LIFETIME_MS)
    s.onAbort(done)
    await finished
    clearInterval(beat); clearTimeout(end)
    sub.disconnect()
  })
}
