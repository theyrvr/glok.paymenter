import { sql } from './db.js'

export type Actor = 'app' | 'browser' | 'cron'

/** One line per access to card data. Detail is free text written by the vault itself, never request content. */
export async function audit(action: string, actor: Actor, ok: boolean, f: { merchant?: string | null; card?: string | null; ip?: string | null; detail?: string } = {}) {
  await sql`insert into audit (action, actor, ok, merchant_id, card_id, ip, detail) values (${action}, ${actor}, ${ok}, ${f.merchant ?? null}, ${f.card ?? null}, ${f.ip ?? null}, ${f.detail ?? null})`
    .catch((e) => console.error('[audit] write failed', (e as Error).message))
}

/** At most `limit` hits per key in each window; true when the hit is allowed */
export async function allow(key: string, limit: number, windowSec: number) {
  const [r] = await sql`
    insert into rate_limits (key, window_start, count) values (${key}, now(), 1)
    on conflict (key) do update set
      count = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec}) then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec}) then now() else rate_limits.window_start end
    returning count`
  return r.count <= limit
}
