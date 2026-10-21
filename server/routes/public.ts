import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { sql } from '../lib/db.js'
import { safeEqual } from '../lib/crypto.js'
import { rateLimit } from '../auth.js'
import { badRequest, notFound } from '../lib/errors.js'
import { emit } from '../services/events.js'
import { providers, type Method } from '../providers/index.js'
import { envForMode, type Mode } from '../services/routing.js'
import { createCard } from '../services/cards.js'
import { vaultMerchant, vaultPublicConfig } from '../lib/vault.js'
import { addressSchema, cleanTracking, customerSchema, deviceSchema, trackingSchema, fillCustomer, paymentWithCustomer, processPayment, publicMethodOptions, simulatePaid, syncPayment } from '../services/payments.js'
import { payToken } from '../services/serialize.js'
import { CUSTOMER_MESSAGE, type FailureCode } from '../providers/index.js'
import qrcode from 'qrcode-generator'
import { paymentStream } from '../services/live.js'
import { getFile, publicUrl, storageReady } from '../lib/storage.js'
import { env } from '../env.js'

/** Test charges whose account confirms payments through its own sandbox endpoint (or the SuyPay test account) */
const canSimulate = (p: { mode: string; status: string; provider: string | null }) =>
  p.mode === 'test' && p.status === 'pending' && !!p.provider && (p.provider === 'sandbox' || !!providers[p.provider]?.simulatePayment)

// Counted on the bytes actually read, so a body sent without Content-Length can't get past it
const smallBody = bodyLimit({ maxSize: 8192, onError: (c) => c.json({ error: { message: 'Pedido grande demais.' } }, 413) })

// Public payment page data (/pay/:id?t=...). Only what the payer needs: no customer data, no ids of accounts.
export const publicRoutes = new Hono()

publicRoutes.get('/payments/:id', async (c) => {
  const pid = c.req.param('id')
  if (!safeEqual(c.req.query('t') ?? '', payToken(pid))) throw notFound('Cobrança')
  await rateLimit(`pub:${pid}`, 60, 60)
  let [p] = await sql`select p.*, o.name as org_name, o.logo_key as org_logo from payments p join organizations o on o.id = p.org_id where p.id = ${pid}`
  if (!p) throw notFound('Cobrança')
  if (p.status === 'requires_method' && p.expires_at && new Date(p.expires_at).getTime() <= Date.now()) {
    const [expired] = await sql`update payments set status = 'canceled', updated_at = now() where id = ${p.id} and status = 'requires_method' returning *`
    if (expired) {
      await emit(p.org_id, 'payment.canceled', await paymentWithCustomer(expired), { paymentId: p.id })
      p = { ...expired, org_name: p.org_name }
    } else [p] = await sql`select p.*, o.name as org_name, o.logo_key as org_logo from payments p join organizations o on o.id = p.org_id where p.id = ${pid}`
  }
  // the page polls while open: refresh from the account at most every 20s if no webhook arrived yet
  if (['pending', 'processing'].includes(p.status) && p.provider_account_id && Date.now() - new Date(p.updated_at).getTime() > 20_000) {
    try { p = { ...(await syncPayment(p.org_id, p.id)), org_name: p.org_name } } catch { /* keep what we have */ }
  }
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  let methods: Method[] = []
  let requirements: Partial<Record<Method, string[]>> = {}
  let wallets = false
  let cardFields: Awaited<ReturnType<typeof vaultPublicConfig>> = null
  let fingerprints: string[] = []
  if (p.status === 'requires_method' && (!p.expires_at || new Date(p.expires_at).getTime() > Date.now())) {
    const [customer] = await sql<any[]>`select * from customers where id = ${p.customer_id}`
    const options = await publicMethodOptions({ org_id: p.org_id, mode: p.mode as Mode, amount: Number(p.amount), metadata: p.metadata ?? {}, provider_account_id: p.provider_account_id, splits: p.splits, payment_methods: p.payment_methods, application_fee: p.application_fee }, customer)
    methods = options.methods; requirements = options.requirements; wallets = options.wallets; fingerprints = options.fingerprints
    // the buyer types the card into SuyPay's vault frame on this page; the number never comes here
    // a vault that refuses SuyPay (keys of the two projects out of step) hides card from every link: say so in the logs
    if (options.cardFields) cardFields = await vaultPublicConfig(envForMode(p.mode as Mode), vaultMerchant(p.org_id, p.mode as Mode))
      .catch((e) => { console.error(`[vault] ${p.mode} card fields unavailable, card hidden on ${p.id}:`, (e as Error).message); return null })
    if (methods.includes('card') && options.cardFields && !cardFields) methods = methods.filter((m) => m !== 'card')
  }
  return c.json({
    id: p.id, status: p.status, method: p.method, amount: Number(p.amount), description: p.description, merchant: p.org_name, merchant_logo: publicUrl(p.org_logo),
    next_action: p.status === 'pending' ? p.next_action : null, expires_at: p.expires_at, paid_at: p.paid_at, mode: p.mode,
    can_simulate: canSimulate(p as any),
    test_provider: p.mode === 'test' ? p.provider : null,
    available_methods: methods, method_requirements: requirements, wallets, card_fields: cardFields && { ...cardFields, fingerprints },
    // the buyer's side of what went wrong: never the account's own text
    last_error: p.status === 'requires_method' && p.last_error ? { method: p.last_error.method, message: p.last_error.message, at: p.last_error.at } : null,
    failure_message: p.status === 'failed' && p.failure_code ? CUSTOMER_MESSAGE[p.failure_code as FailureCode] ?? null : null,
  })
})

// Live updates for the payment page: the same token as the page, and nothing in the messages but "it changed"
publicRoutes.get('/payments/:id/stream', async (c) => {
  const pid = c.req.param('id')
  if (!safeEqual(c.req.query('t') ?? '', payToken(pid))) throw notFound('Cobrança')
  await rateLimit(`pubstream:${pid}`, 30, 60)
  const [p] = await sql`select status from payments where id = ${pid}`
  if (!p) throw notFound('Cobrança')
  return paymentStream(c, pid)
})

publicRoutes.post('/payments/:id/select-method', smallBody, async (c) => {
  const pid = c.req.param('id')
  if (!safeEqual(c.req.header('x-payment-token') ?? '', payToken(pid))) throw notFound('Cobrança')
  await rateLimit(`pubchoose:${pid}`, 8, 60)
  const input = await c.req.json().catch(() => null)
  const method = input?.method
  if (!['pix', 'card', 'boleto'].includes(method)) return c.json({ error: { message: 'Escolha Pix, cartão ou boleto.' } }, 400)
  const [row] = await sql<any[]>`select p.*, cu.name as customer_name, cu.email as customer_email, cu.document as customer_document,
    cu.phone as customer_phone, cu.address as customer_address from payments p join customers cu on cu.id = p.customer_id where p.id = ${pid}`
  if (!row || row.status !== 'requires_method' || row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) throw notFound('Cobrança disponível')
  const payerInput = z.object({
    document: z.string().max(24).optional(), email: z.string().max(254).optional(), phone: z.string().max(24).optional(),
    address: addressSchema.strict().optional(),
  }).strict().safeParse(input?.customer ?? {})
  if (!payerInput.success) throw badRequest('Confira os dados do comprador e tente novamente.', 'customer')
  const payer = payerInput.data
  // What the merchant stored wins: the payer only completes what is missing, never replaces it
  const stored = Object.fromEntries(Object.entries(row.customer_address ?? {}).filter(([, v]) => v)) as Record<string, string>
  const merged = {
    name: row.customer_name,
    email: row.customer_email || payer.email || undefined,
    document: row.customer_document || payer.document || undefined,
    phone: row.customer_phone || payer.phone || undefined,
    address: payer.address ? { ...payer.address, ...stored } : row.customer_address || undefined,
  }
  const checked = customerSchema.safeParse(merged)
  if (!checked.success) throw badRequest(checked.error.issues[0]?.message ?? 'Confira os dados do comprador.', 'customer')
  const options = await publicMethodOptions(row, checked.data)
  const cardInput = z.object({ vault_token: z.string().regex(/^tok_[A-Za-z0-9]{10,40}$/), holder_name: z.string().trim().min(2).max(120), installments: z.number().int().min(1).max(12).optional() }).strict().safeParse(input?.card)
  if (method === 'card' && options.cardFields && !cardInput.success) throw badRequest('Preencha os dados do cartão.', 'card')
  if (!options.methods.includes(method)) return c.json({ error: { message: 'Esta forma não está disponível para a cobrança. Escolha outra.' } }, 422)
  if (options.requirements[method as Method]?.length) return c.json({ error: { message: 'Complete os dados necessários para esta forma de pagamento.' } }, 422)
  // a suspended company's links stay as they are, unpaid, until it is lifted
  const [org] = await sql`select suspended_at from organizations where id = ${row.org_id}`
  if (org?.suspended_at) return c.json({ error: { message: 'Esta cobrança não pode ser paga agora. Fale com quem enviou o link.' } }, 403)
  // Before the reservation: a failure here leaves the link payable
  if (Object.keys(payer).length) await fillCustomer(row.org_id, row.customer_id, checked.data)
  // UTMs the buyer arrived with (the link's own query string). What the merchant sent when creating the link wins.
  const arrived = trackingSchema.safeParse(input?.tracking ?? {})
  const tracking = cleanTracking({ ...(arrived.success ? arrived.data : {}), ...(row.tracking ?? {}) })
  if (tracking && JSON.stringify(tracking) !== JSON.stringify(row.tracking)) await sql`update payments set tracking = ${sql.json(tracking as any)} where id = ${pid}`
  const buyerIp = c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
  await sql`update payments set client = ${sql.json({ ip: buyerIp ?? null, user_agent: c.req.header('user-agent')?.slice(0, 400) ?? null })} where id = ${pid}`
  const reserved = await sql`update payments set method = ${method}, status = 'processing', updated_at = now()
    where id = ${pid} and status = 'requires_method' returning *`
  if (!reserved.length) return c.json({ error: { message: 'Esta cobrança já está sendo preparada. Atualize a página.' } }, 409)
  const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
  // what the page knows about the buyer's device, for the accounts' anti-fraud
  const sent = deviceSchema.pick({ session_id: true, fingerprints: true }).safeParse(input?.device ?? {})
  const device = { ...(sent.success ? sent.data : {}), user_agent: c.req.header('user-agent')?.slice(0, 400) }
  let result
  try {
    // the card typed on this page becomes a saved card of this customer, charged right away with its CVC
    let card: { id: string; installments?: number } | undefined
    if (method === 'card' && options.cardFields && cardInput.success) {
      const saved = await createCard(row.org_id, row.mode, { vault_token: cardInput.data.vault_token, holder_name: cardInput.data.holder_name, customer_id: row.customer_id, metadata: { source: 'payment_link', payment_id: pid } })
      await sql`update payments set card_id = ${saved.id} where id = ${pid}`
      card = { id: saved.id, installments: cardInput.data.installments }
    }
    await emit(row.org_id, 'payment.processing', await paymentWithCustomer(reserved[0]), { paymentId: pid })
    result = await processPayment(row.org_id, row.mode, {
      method, amount: Number(row.amount), currency: 'BRL', description: row.description ?? undefined, customer: checked.data, card,
      metadata: row.metadata ?? {}, provider_account_id: row.provider_account_id ?? undefined, tracking: tracking ?? undefined, device,
      expires_in_minutes: row.expires_at ? Math.max(5, Math.ceil((new Date(row.expires_at).getTime() - Date.now()) / 60000)) : undefined,
    }, row, ip, { announced: 'processing', reopen: true })
  } catch (e) {
    // Our own failure (database, event log) before any account created the charge: give the link back to the payer.
    // Once an account accepted it, the charge exists there, so the payment stays as is for the sync to settle.
    const [created] = await sql`select 1 from payment_attempts where payment_id = ${pid} and status = 'succeeded' limit 1`.catch(() => [1])
    if (!created) await sql`update payments set method = null, status = 'requires_method', updated_at = now()
      where id = ${pid} and status = 'processing' and provider_payment_id is null`.catch(() => null)
    throw e
  }
  c.header('Cache-Control', 'no-store')
  return c.json({ status: result.status })
})

publicRoutes.post('/payments/:id/simulate', async (c) => {
  const pid = c.req.param('id')
  if (!safeEqual(c.req.header('x-payment-token') ?? '', payToken(pid))) throw notFound('Cobrança')
  await rateLimit(`pubsim:${pid}`, 6, 60)
  const [p] = await sql`select org_id, mode, status, provider from payments where id = ${pid}`
  if (!p || !canSimulate(p as any)) throw notFound('Cobrança')
  const updated = await simulatePaid(p.org_id, pid)
  c.header('Cache-Control', 'no-store')
  return c.json({ status: updated.status })
})

/**
 * The Pix QR code as an image, for places that only show a picture from a URL: a Discord embed, an e-mail, a chat.
 * Same token as the payment page; the account's own PNG when it sent one, otherwise drawn here.
 */
publicRoutes.get('/payments/:id/qr', async (c) => {
  const pid = c.req.param('id')
  if (!safeEqual(c.req.query('t') ?? '', payToken(pid))) throw notFound('Cobrança')
  await rateLimit(`pubqr:${pid}`, 60, 60)
  const [p] = await sql`select status, next_action from payments where id = ${pid}`
  const na = p?.next_action
  if (!p || p.status !== 'pending' || na?.type !== 'pix_qr' || !na.qr_code) throw notFound('QR Code em aberto')
  c.header('Cache-Control', 'private, max-age=300')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Content-Type-Options', 'nosniff')
  if (na.qr_code_base64 && /^[A-Za-z0-9+/=]+$/.test(na.qr_code_base64)) {
    return c.body(Buffer.from(na.qr_code_base64, 'base64'), 200, { 'Content-Type': 'image/png' })
  }
  const q = qrcode(0, 'M')
  q.addData(na.qr_code)
  q.make()
  const gif = q.createDataURL(8, 16).replace(/^data:image\/gif;base64,/, '')
  return c.body(Buffer.from(gif, 'base64'), 200, { 'Content-Type': 'image/gif' })
})

/*
 * The newest build of each app: the update prompt inside the phone app (lib/native.ts → checkAppUpdate) and the
 * download on the site (components/AppDownload.tsx). CI uploads the build and this file next to it in R2
 * (.github/workflows/mobile.yml and desktop.yml). Kept a few minutes in memory: every app start asks.
 */
const APP_PLATFORMS = new Set(['android', 'windows', 'linux'])
/**
 * The builds are public files of the bucket, read from its public address. Not through publicUrl: that one is null
 * when the API has no R2 keys (only logo uploads need them), and then the site said there was no version at all
 * although CI had published one.
 */
const APP_FILES = () => env.R2?.publicUrl ?? process.env.R2_PUBLIC_URL?.replace(/\/$/, '') ?? 'https://s3.suypay.com'
const appLatest = new Map<string, { at: number; body: unknown }>()
/** A release just published (routes/releases.ts): the next ask reads R2 again instead of the kept copy */
export const forgetAppLatest = (platform: string) => appLatest.delete(platform)
publicRoutes.get('/app/:platform', async (c) => {
  const platform = c.req.param('platform')
  if (!APP_PLATFORMS.has(platform)) throw notFound('Versão publicada')
  let hit = appLatest.get(platform)
  if (!hit || Date.now() - hit.at > 60_000) {
    // through the S3 API when the API has the keys: Cloudflare answers 403 to Vercel on the public address
    const r = await (storageReady()
      ? getFile(`app/${platform}/latest.json`)
      : fetch(`${APP_FILES()}/app/${platform}/latest.json`, { headers: { 'Cache-Control': 'no-cache' }, cache: 'no-store', signal: AbortSignal.timeout(5000) }))
      .catch((e) => { console.error(`app/${platform}/latest.json:`, e); return null })
    if (!r?.ok) {
      if (r) console.error(`app/${platform}/latest.json: ${r.status}`)
      throw notFound('Versão publicada')
    }
    hit = { at: Date.now(), body: await r.json() }
    appLatest.set(platform, hit)
  }
  c.header('Cache-Control', 'public, max-age=300')
  return c.json(hit.body)
})
