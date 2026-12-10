import { sql } from './db.js'
import { randomString } from './ids.js'

/** Words the dashboard uses after /app/: a company can't take one as its address */
const RESERVED = new Set([
  'payments', 'subscriptions', 'disputes', 'customers', 'payouts', 'subaccounts', 'connections', 'rules', 'reconciliation', 'developers',
  'webhooks', 'events', 'settings', 'providers', 'routing', 'oauth', 'team', 'keys', 'new', 'nova', 'api', 'app', 'login', 'convite', 'pay',
])

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/

export const slugify = (name: string) =>
  name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36).replace(/-+$/, '')

export const slugProblem = (slug: string) =>
  !SLUG_RE.test(slug) ? 'Use de 3 a 40 letras minúsculas, números e hífen, sem hífen no começo ou no fim.'
    : RESERVED.has(slug) ? 'Esse endereço é usado pelo painel. Escolha outro.' : null

/**
 * The company's address in the dashboard (/app/<slug>). Two companies can have the same name; the address never
 * repeats: "loja-da-maria", then "loja-da-maria-2", and so on.
 */
export async function uniqueSlug(name: string, tx: any = sql): Promise<string> {
  const base = slugify(name)
  const root = base.length >= 3 && !RESERVED.has(base) ? base : `${base || 'empresa'}-${randomString(4).toLowerCase()}`
  const taken = new Set((await tx`select slug from organizations where slug = ${root} or slug like ${`${root}-%`}`).map((r: any) => r.slug))
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? root : `${root}-${n}`
    if (!taken.has(candidate) && SLUG_RE.test(candidate)) return candidate
  }
  return `${root.slice(0, 30)}-${randomString(6).toLowerCase()}`
}

/** Insert retried with a fresh slug when two companies with the same name are created at the same moment */
export async function withUniqueSlug<T>(name: string, insert: (slug: string) => Promise<T>, db: typeof sql = sql): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const slug = attempt < 3 ? await uniqueSlug(name, db) : `${slugify(name).slice(0, 30) || 'empresa'}-${randomString(6).toLowerCase()}`
    try { return await insert(slug) } catch (e) {
      if ((e as { code?: string; constraint_name?: string }).code !== '23505' || attempt >= 4) throw e
    }
  }
}
