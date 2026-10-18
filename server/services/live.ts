import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { redis } from '../lib/redis.js'
import type { AppEnv } from '../auth.js'

/**
 * Live dashboard: every event is published on a Redis channel per org, and each open dashboard listens through
 * Server-Sent Events. Vercel functions can't hold a WebSocket, but they can stream a response for a few minutes:
 * the stream closes itself before the function limit and the browser's EventSource reconnects on its own.
 */
const channel = (orgId: string) => `live:${orgId}`
const LIFETIME_MS = 240_000 // under Vercel's 300 s
const HEARTBEAT_MS = 20_000 // keeps proxies from dropping an idle connection

/** Only what the dashboard needs to refresh and show a toast; the screens refetch the full objects. */
export async function publish(orgId: string, type: string, data: any, paymentId?: string | null) {
  const msg = {
    type, payment_id: paymentId ?? null, mode: data?.mode ?? null,
    amount: typeof data?.amount === 'number' ? data.amount : null,
    customer: typeof data?.customer === 'object' ? data.customer?.name ?? null : null,
  }
  try { await redis().publish(channel(orgId), JSON.stringify(msg)) } catch { /* live updates are best effort; polling still covers it */ }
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
        s.writeSSE({ event: 'glok', data: raw }).catch(done)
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
