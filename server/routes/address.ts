import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { rateLimit } from '../auth.js'
import { env } from '../env.js'
import { ApiError, badRequest } from '../lib/errors.js'
import { sha256 } from '../lib/ids.js'
import { redis } from '../lib/redis.js'

/*
 * Address autocomplete for the payment page and the panel, like Stripe's address field: the person types the street
 * and picks it; or types the CEP and the rest fills in. Suggestions come from HERE (Autocomplete API), CEPs from
 * ViaCEP (the Correios base, more exact for a CEP than any map).
 *
 * Everything goes through here, never from the browser: the HERE key stays on the server, the buyer's IP and what
 * they type reach no third party from their browser, and only SuyPay's own pages may call it (Origin), with a limit
 * per IP and a daily ceiling for the whole platform (HERE_DAILY_LIMIT) so a leaked page can't run up the bill.
 * Answers are cached: the same street typed by many buyers costs one call.
 */
export const addressRoutes = new Hono()

const DAY = 86_400
const HERE_DAILY_LIMIT = () => Number(process.env.HERE_DAILY_LIMIT) || 5000

export type Address = { zip: string; street: string; number: string; neighborhood: string; city: string; state: string }
type Suggestion = Address & { id: string; label: string; detail: string }

const clientIp = (c: Context) => c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'ip'

/** Only SuyPay's pages (checkout., dash., www.) — what a browser sends can't be faked by another site */
function ownPage(c: Context) {
  const origin = c.req.header('origin') ?? (() => { try { return new URL(c.req.header('referer') ?? '').origin } catch { return '' } })()
  if (!env.isOwnOrigin(origin)) throw new ApiError(403, 'permission', 'Essa busca de endereço é só para as páginas da SuyPay.')
}

const zipDigits = (z: string) => z.replace(/\D/g, '')
const fmtZip = (d: string) => (d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : '')

async function cached<T>(key: string, ttl: number, run: () => Promise<T | null>): Promise<T | null> {
  const hit = await redis().get(key).catch(() => null)
  if (hit) return JSON.parse(hit) as T
  const v = await run()
  if (v !== null) await redis().set(key, JSON.stringify(v), 'EX', ttl).catch(() => null)
  return v
}

/** One more HERE call today, if the platform still has room: past the ceiling the form simply works without suggestions */
async function hereBudget() {
  const k = `here:day:${new Date().toISOString().slice(0, 10)}`
  const n = await redis().multi().incr(k).expire(k, DAY * 2).exec().then((r) => Number(r?.[0]?.[1])).catch(() => 0)
  return n <= HERE_DAILY_LIMIT()
}

async function here(path: string, params: Record<string, string>) {
  const key = env.HERE_API_KEY
  if (!key || !(await hereBudget())) return null
  const url = new URL(`https://${path}`)
  for (const [k, v] of Object.entries({ ...params, lang: 'pt-BR', apiKey: key })) url.searchParams.set(k, v)
  // the URL carries the key: on failure only the status is kept, never the address
  const r = await fetch(url, { signal: AbortSignal.timeout(4000) }).catch(() => null)
  if (!r?.ok) { if (r) console.error('[here]', path.split('/')[0], r.status); return null }
  return r.json() as Promise<any>
}

const viacep = (path: string) => fetch(`https://viacep.com.br/ws/${path}/json/`, { signal: AbortSignal.timeout(4000) })
  .then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<any>

const SUGGEST_TYPES = new Set(['houseNumber', 'street', 'postalCodePoint'])

/** Typing the street (and maybe the number): up to 6 addresses in Brazil */
addressRoutes.get('/address/suggest', async (c) => {
  ownPage(c)
  await rateLimit(`addr:${clientIp(c)}`, 40, 60)
  const q = (c.req.query('q') ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim()
  if (q.length < 3 || q.length > 120) return c.json({ data: [] })
  const data = await cached<Suggestion[]>(`addr:s:${sha256(q.toLowerCase())}`, DAY, async () => {
    const j = await here('autocomplete.search.hereapi.com/v1/autocomplete', { q, in: 'countryCode:BRA', limit: '6' })
    if (!j) return null
    return (j.items ?? []).filter((i: any) => SUGGEST_TYPES.has(i.resultType) && i.address?.street).map((i: any): Suggestion => {
      const a = i.address
      const zip = fmtZip(zipDigits(a.postalCode ?? ''))
      return {
        id: String(i.id).slice(0, 200), zip, street: a.street ?? '', number: a.houseNumber ?? '', neighborhood: a.district ?? '', city: a.city ?? '', state: a.stateCode ?? '',
        label: [a.street, a.houseNumber].filter(Boolean).join(', '),
        detail: [a.district, a.city && a.stateCode ? `${a.city} - ${a.stateCode}` : a.city, zip].filter(Boolean).join(' · '),
      }
    })
  })
  c.header('Cache-Control', 'private, max-age=300')
  return c.json({ data: data ?? [] })
})

/** A CEP typed in full: street, neighborhood, city and state */
addressRoutes.get('/address/zip/:zip', async (c) => {
  ownPage(c)
  await rateLimit(`addrzip:${clientIp(c)}`, 30, 60)
  const d = zipDigits(c.req.param('zip'))
  if (d.length !== 8) throw badRequest('O CEP tem 8 números.', 'zip')
  const a = await cached<Address>(`addr:z:${d}`, DAY * 30, async () => {
    const v = await viacep(d)
    if (v && !v.erro) return { zip: fmtZip(d), street: v.logradouro ?? '', number: '', neighborhood: v.bairro ?? '', city: v.localidade ?? '', state: v.uf ?? '' }
    // ViaCEP down or a CEP it doesn't have: HERE knows at least the city
    const j = await here('geocode.search.hereapi.com/v1/geocode', { qq: `postalCode=${fmtZip(d)};country=BRA`, limit: '1' })
    const h = j?.items?.[0]?.address
    return h ? { zip: fmtZip(d), street: h.street ?? '', number: '', neighborhood: h.district ?? '', city: h.city ?? '', state: h.stateCode ?? '' } : null
  })
  if (!a) return c.json({ error: { type: 'not_found', message: 'Não achamos esse CEP. Confira os números ou preencha o endereço.' } }, 404)
  c.header('Cache-Control', 'private, max-age=3600')
  return c.json(a)
})

/**
 * The exact CEP of a street and number. Maps often give a street's general CEP (01310-000); the Correios split long
 * streets by number and side ("de 1512 a 2132 - lado par"), and an account may refuse the general one.
 */
const refineSchema = z.object({ state: z.string().regex(/^[A-Za-z]{2}$/), city: z.string().min(2).max(80), street: z.string().min(3).max(120), number: z.string().max(20).default('') })

addressRoutes.get('/address/refine', async (c) => {
  ownPage(c)
  await rateLimit(`addrref:${clientIp(c)}`, 20, 60)
  const q = refineSchema.safeParse(c.req.query())
  if (!q.success) return c.json({ zip: null })
  const { state, city, street, number } = q.data
  const clean = (s: string) => s.replace(/[/\\?#%]/g, ' ').trim()
  const list = await cached<any[]>(`addr:r:${sha256(`${state}|${city}|${street}`.toLowerCase())}`, DAY * 30, async () => {
    const v = await viacep(`${encodeURIComponent(state.toUpperCase())}/${encodeURIComponent(clean(city))}/${encodeURIComponent(clean(street))}`)
    return Array.isArray(v) ? v.slice(0, 50).map((x: any) => ({ cep: x.cep, logradouro: x.logradouro, complemento: x.complemento ?? '', bairro: x.bairro ?? '' })) : null
  })
  const n = Number(number.replace(/\D/g, '')) || null
  const pick = list ? matchNumber(list.filter((x) => sameStreet(x.logradouro, street)), n) : null
  if (pick) return c.json({ zip: fmtZip(zipDigits(pick.cep)), neighborhood: pick.bairro })
  // ViaCEP lists at most 50 CEPs of a street, and a long avenue has more: the map's geocoder knows the number's block
  if (!n) return c.json({ zip: null })
  const geo = await cached<{ zip: string | null }>(`addr:g:${sha256(`${state}|${city}|${street}|${n}`.toLowerCase())}`, DAY * 30, async () => {
    const j = await here('geocode.search.hereapi.com/v1/geocode', { qq: `street=${clean(street)};houseNumber=${n};city=${clean(city)};state=${state.toUpperCase()};country=BRA`, limit: '1' })
    const it = j?.items?.[0]
    if (!j) return null
    return { zip: it?.resultType === 'houseNumber' && sameStreet(it.address?.street ?? '', street) ? fmtZip(zipDigits(it.address?.postalCode ?? '')) || null : null }
  })
  return c.json({ zip: geo?.zip ?? null })
})

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const sameStreet = (a: string, b: string) => fold(a) === fold(b)

/** "de 1512 a 2132 - lado par", "até 610/611", "de 1001 ao fim - lado ímpar", "lado par": the range that holds `n` */
export function matchNumber<T extends { complemento: string }>(rows: T[], n: number | null): T | null {
  if (!rows.length) return null
  if (rows.length === 1) return rows[0]
  if (n === null) return null
  const fits = (comp: string) => {
    const c = fold(comp)
    if (!c) return true
    if (/lado par/.test(c) && n % 2 !== 0) return false
    if (/lado impar/.test(c) && n % 2 === 0) return false
    const nums = (c.match(/\d+/g) ?? []).map(Number)
    if (/^ate /.test(c)) return n <= Math.max(...nums)
    if (/^de \d+ ao fim/.test(c)) return n >= nums[0]
    if (/^de \d+ a \d+/.test(c)) return n >= nums[0] && n <= nums[1]
    if (/^de \d+/.test(c)) return n >= nums[0]
    return !nums.length
  }
  const ranged = rows.filter((r) => r.complemento && fits(r.complemento))
  return ranged.length === 1 ? ranged[0] : null
}
