import { redis } from '../lib/redis.js'

// Rolling provider-account health, used by the "availability" strategy and the circuit breaker.
const WINDOW = 15 * 60 // seconds
const TRIP_AFTER = 3 // consecutive failures
const OPEN_FOR = 60 // seconds

export interface Health {
  ok: number
  fail: number
  successRate: number // 0..1 (1 when no data)
  avgLatencyMs: number | null
  circuitOpen: boolean
}

export async function recordSuccess(accountId: string, latencyMs: number) {
  const r = redis()
  await r.multi()
    .incr(`h:${accountId}:ok`).expire(`h:${accountId}:ok`, WINDOW)
    .incrby(`h:${accountId}:lat`, latencyMs).expire(`h:${accountId}:lat`, WINDOW)
    .del(`h:${accountId}:streak`)
    .exec()
}

export async function recordFailure(accountId: string) {
  const r = redis()
  const res = await r.multi()
    .incr(`h:${accountId}:fail`).expire(`h:${accountId}:fail`, WINDOW)
    .incr(`h:${accountId}:streak`).expire(`h:${accountId}:streak`, WINDOW)
    .exec()
  const streak = Number(res?.[2]?.[1] ?? 0)
  if (streak >= TRIP_AFTER) await r.set(`cb:${accountId}`, '1', 'EX', OPEN_FOR)
}

export async function getHealth(ids: string[]): Promise<Record<string, Health>> {
  if (!ids.length) return {}
  const keys = ids.flatMap((id) => [`h:${id}:ok`, `h:${id}:fail`, `h:${id}:lat`, `cb:${id}`])
  const vals = await redis().mget(...keys)
  const out: Record<string, Health> = {}
  ids.forEach((id, i) => {
    const ok = Number(vals[i * 4] ?? 0)
    const fail = Number(vals[i * 4 + 1] ?? 0)
    const lat = Number(vals[i * 4 + 2] ?? 0)
    out[id] = {
      ok, fail,
      successRate: ok + fail === 0 ? 1 : ok / (ok + fail),
      avgLatencyMs: ok ? Math.round(lat / ok) : null,
      circuitOpen: vals[i * 4 + 3] === '1',
    }
  })
  return out
}
