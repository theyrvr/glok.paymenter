import { randomBytes } from 'node:crypto'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { audit } from './audit.js'
import { bodyOf, requireApp } from './auth.js'
import { cardOf, ensureMerchant, publicCard, tokenize } from './cards.js'
import { safeEqual } from './crypto.js'
import { sql } from './db.js'
import { frameHtml, SUY_JS } from './elements.js'
import { env } from './env.js'
import { allowedTokenOrigin } from './origin.js'
import { proxy } from './proxy.js'

// Sarah card vault: vault.sarah.rest (live) and its test twin, each a separate service and database.
//   browser  → GET /elements/v1/suy.js, GET /elements/v1/frame, POST /v1/tokens (publishable key)
//   app      → /v1/merchants, /v1/cards/:id, /v1/proxy (Ed25519-signed both ways)
//   cron     → /cron/purge (CVCs past their time, old nonces and counters)
const app = new Hono()

const ipOf = (c: { req: { header(n: string): string | undefined } }) => c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? null

// PCI DSS 3.3.1: an expired CVC must stop existing, not only stop being read. Every instance erases them at most once a
// minute while it serves requests, so this holds on a plan that only runs the cron once a day.
let lastPurge = 0
const purgeCvcs = () => sql`update cards set cvc_enc = null, cvc_expires_at = null where cvc_enc is not null and cvc_expires_at <= now() returning id`

app.use('*', async (c, next) => {
  if (Date.now() - lastPurge > 60_000) {
    lastPurge = Date.now()
    await purgeCvcs().catch((e) => console.error('[vault] purge', (e as Error).name))
  }
  await next()
  c.header('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
  if (!c.req.path.startsWith('/elements/')) {
    c.header('Cache-Control', 'no-store')
    c.header('X-Frame-Options', 'DENY')
    c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
  }
})

app.get('/', (c) => c.json({ service: 'suypay-vault', mode: env.MODE }))

// ── Browser ──────────────────────────────────────────────────
app.get('/elements/v1/suy.js', (c) => c.body(SUY_JS, 200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300' }))

app.get('/elements/v1/frame', async (c) => {
  const pk = c.req.query('pk') ?? ''
  const [m] = /^pk_(test|live)_\w{20,}$/.test(pk) ? await sql`select allowed_origins from merchants where publishable_key = ${pk} and disabled_at is null` : []
  if (!m) return c.text('Chave pública inválida.', 404)
  if (m.allowed_origins.length && !m.allowed_origins.includes((c.req.query('origin') ?? '').toLowerCase())) return c.text('Este site não pode usar estes campos de cartão.', 403)
  const nonce = randomBytes(16).toString('base64')
  // only the merchant's own pages may hold the fields, when it named them
  const ancestors = m.allowed_origins.length ? m.allowed_origins.join(' ') : '*'
  return c.html(frameHtml(nonce), 200, {
    'Cache-Control': 'no-store',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors ${ancestors}`,
  })
})

// No CORS headers on purpose: only the vault's own frame (same origin) can post here from a browser
const tooBig = (c: any) => c.json({ error: { message: 'Pedido grande demais.' } }, 413)
app.post('/v1/tokens', bodyLimit({ maxSize: 4 * 1024, onError: tooBig }), async (c) => {
  const ip = ipOf(c)
  if (!allowedTokenOrigin(c.req.url, c.req.header('origin'), env.PUBLIC_ORIGIN || undefined)) return c.json({ error: { message: 'origin not allowed' } }, 403)
  const input = await c.req.json().catch(() => null)
  const r = await tokenize(input, ip)
  return c.json(r.body, r.status as 201)
})

// ── App (signed) ─────────────────────────────────────────────
const priv = new Hono()
// named one by one: /v1/tokens (public) must never fall under this
for (const path of ['/merchants', '/cards/*', '/proxy']) priv.use(path, bodyLimit({ maxSize: 512 * 1024, onError: tooBig }), requireApp)
const json = (c: any) => { try { return JSON.parse(bodyOf(c) || '{}') } catch { return {} } }
const merchantOf = (c: any) => String(c.req.query('merchant') ?? '')

priv.post('/merchants', async (c) => {
  const b = json(c)
  if (!/^[\w-]{3,80}$/.test(String(b.id ?? ''))) return c.json({ error: { message: 'invalid merchant id' } }, 400)
  // https only; the test vault also takes http://localhost and its subdomains, for a checkout under development
  const origin = env.MODE === 'test' ? /^(https:\/\/[a-z0-9.-]+(:\d+)?|http:\/\/([a-z0-9-]+\.)*localhost(:\d+)?)$/i : /^https:\/\/[a-z0-9.-]+(:\d+)?$/i
  const origins = Array.isArray(b.allowed_origins) ? [...new Set<string>(b.allowed_origins.filter((o: unknown) => typeof o === 'string' && origin.test(o)).map((o: string) => o.toLowerCase()))].slice(0, 20) : undefined
  return c.json(await ensureMerchant(b.id, origins))
})

priv.get('/cards/:id', async (c) => {
  const card = await cardOf(merchantOf(c), c.req.param('id'))
  await audit('card.read', 'app', !!card, { merchant: merchantOf(c), card: c.req.param('id') })
  return card ? c.json(publicCard(card)) : c.json({ error: { message: 'card not found' } }, 404)
})

priv.delete('/cards/:id', async (c) => {
  const [card] = await sql`update cards set data_enc = null, cvc_enc = null, cvc_expires_at = null, deleted_at = coalesce(deleted_at, now())
    where id = ${c.req.param('id')} and merchant_id = ${merchantOf(c)} returning *`
  await audit('card.delete', 'app', !!card, { merchant: merchantOf(c), card: c.req.param('id') })
  return card ? c.json(publicCard(card)) : c.json({ error: { message: 'card not found' } }, 404)
})

/** The app calls this as soon as the first charge is approved: from then on the CVC must not exist */
priv.delete('/cards/:id/cvc', async (c) => {
  const [card] = await sql`update cards set cvc_enc = null, cvc_expires_at = null where id = ${c.req.param('id')} and merchant_id = ${merchantOf(c)} returning *`
  await audit('card.cvc_delete', 'app', !!card, { merchant: merchantOf(c), card: c.req.param('id') })
  return card ? c.json(publicCard(card)) : c.json({ error: { message: 'card not found' } }, 404)
})

priv.post('/proxy', async (c) => {
  const b = json(c)
  const r = await proxy({ merchant: String(b.merchant ?? ''), url: String(b.url ?? ''), method: b.method, headers: b.headers, body: typeof b.body === 'string' ? b.body : undefined })
  return c.json(r.body, r.status as 200)
})

app.route('/v1', priv)

// ── Cron ─────────────────────────────────────────────────────
app.get('/cron/purge', async (c) => {
  if (!env.CRON_SECRET || !safeEqual(c.req.header('authorization') ?? '', `Bearer ${env.CRON_SECRET}`)) return c.json({ error: 'unauthorized' }, 401)
  const cvcs = await purgeCvcs()
  await sql`delete from nonces where expires_at < now()`
  await sql`delete from rate_limits where window_start < now() - interval '1 hour'`
  // PCI DSS 10.5.1: a year of audit trail; kept a bit longer
  await sql`delete from audit where at < now() - interval '400 days'`
  await audit('cvc.purge', 'cron', true, { detail: `${cvcs.length} cvc erased` })
  return c.json({ cvc_erased: cvcs.length })
})

app.onError((e, c) => {
  // never the error's content: it may come from card data handling
  console.error('[vault]', e.name)
  return c.json({ error: { type: 'api_error', message: 'Erro no cofre.' } }, 500)
})

export default app
