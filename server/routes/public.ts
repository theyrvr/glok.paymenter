import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { sql } from '../lib/db.js'
import { safeEqual } from '../lib/crypto.js'
import { rateLimit, sessionUser } from '../auth.js'
import { badRequest, notFound } from '../lib/errors.js'
import { emit } from '../services/events.js'
import { providers, type Method } from '../providers/index.js'
import { envForMode, type Mode } from '../services/routing.js'
import { isWalletPayment } from '../services/wallet-baas.js'
import { createCard } from '../services/cards.js'
import { vaultMerchant, vaultPublicConfig } from '../lib/vault.js'
import { addressSchema, cleanTracking, customerSchema, deviceSchema, trackingSchema, fillCustomer, paymentWithCustomer, processPayment, publicMethodOptions, simulatePaid, syncPayment, syncPendingMtlPixIfStale } from '../services/payments.js'
import { nextAction, paymentUrl, payToken } from '../services/serialize.js'
import { receiptPdf } from '../lib/receipt-pdf.js'
import { dossierToken, gatherEvidence, GROUND_LABEL, maskDoc, MED_RULE, receiptCode, when } from '../services/evidence.js'
import { CUSTOMER_MESSAGE, type FailureCode } from '../providers/index.js'
import qrcode from 'qrcode-generator'
import { paymentStream } from '../services/live.js'
import { getFile, publicUrl, storageReady } from '../lib/storage.js'
import { env } from '../env.js'

/** Test charges whose account confirms payments through its own sandbox endpoint (or the Sarah test account) */
const canSimulate = (p: { mode: string; status: string; provider: string | null; pix_due_date?: string | Date | null }) => {
  const adapter = p.provider ? providers[p.provider] : null
  return p.mode === 'test' && p.status === 'pending' && !!adapter && (!p.pix_due_date || !!adapter.capabilities?.simulatePixDueDate) && (p.provider === 'sandbox' || !!adapter.simulatePayment)
}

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
  try { p = { ...(await syncPendingMtlPixIfStale(p)), org_name: p.org_name } } catch { /* keep what we have */ }
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  // When the buyer opened the page and, once paid, the receipt: proof in a MED that they saw and paid it themselves.
  // Only the first time, and never when someone of the company itself is looking (the cookie of the panel).
  const paidNow = ['succeeded', 'partially_refunded'].includes(p.status)
  const seen = paidNow ? 'receipt_viewed_at' : ['requires_method', 'pending'].includes(p.status) ? 'viewed_at' : null
  if (seen && !p.client?.[seen] && !(await isMember(c, p.org_id))) {
    await sql`update payments set client = coalesce(client, '{}'::jsonb) || jsonb_build_object(${seen}::text, now()) where id = ${p.id} and coalesce(client->>${seen}, '') = ''`.catch(() => null)
  }
  let methods: Method[] = []
  let walletMethods: Method[] = []
  let unavailable: Partial<Record<Method, string>> = {}
  let requirements: Partial<Record<Method, string[]>> = {}
  let wallets = false
  let cardFields: Awaited<ReturnType<typeof vaultPublicConfig>> = null
  let fingerprints: string[] = []
  if (p.status === 'requires_method' && (!p.expires_at || new Date(p.expires_at).getTime() > Date.now())) {
    const [customer] = await sql<any[]>`select * from customers where id = ${p.customer_id}`
    const options = await publicMethodOptions({ org_id: p.org_id, mode: p.mode as Mode, amount: Number(p.amount), metadata: p.metadata ?? {}, provider_account_id: p.provider_account_id, splits: p.splits, payment_methods: p.payment_methods, pix_due_date: p.pix_due_date, application_fee: p.application_fee }, customer)
    methods = options.methods; unavailable = options.unavailable; requirements = options.requirements; wallets = options.wallets; fingerprints = options.fingerprints
    // the buyer types the card into Sarah's vault frame on this page; the number never comes here
    // a vault that refuses Sarah (keys of the two projects out of step) hides card from every link: say so in the logs
    if (options.cardFields) cardFields = await vaultPublicConfig(envForMode(p.mode as Mode), vaultMerchant(p.org_id, p.mode as Mode))
      .catch((e) => { console.error(`[vault] ${p.mode} card fields unavailable, card hidden on ${p.id}:`, (e as Error).message); return null })
    if (methods.includes('card') && options.cardFields && !cardFields) methods = methods.filter((m) => m !== 'card')
    walletMethods = options.walletMethods.filter((method) => methods.includes(method))
  }
  const walletPayment = isWalletPayment({ wallet_id: p.wallet_id, wallet_route_id: p.wallet_route_id })
  const minimumUnavailable = !methods.length && Object.keys(unavailable).length > 0
  return c.json({
    id: p.id, status: p.status, method: p.method, amount: Number(p.amount), pix_due_date: p.pix_due_date ?? null, description: p.description, merchant: p.org_name, merchant_logo: publicUrl(p.org_logo),
    next_action: p.status === 'pending' ? nextAction(p) : null, expires_at: p.expires_at, paid_at: p.paid_at, mode: p.mode,
    // The financial provider of a Carteira payment, without any account identifiers.
    wallet_baas: walletPayment || walletMethods.length ? {
      confirmed: walletPayment,
      eligible_methods: walletMethods,
      seal_url: env.WALLET_ASAAS_SEAL_URL,
    } : null,
    // the receipt printed on the page once paid: what a bank receipt shows
    receipt: paidNow || p.status === 'refunded' ? await receiptOf(p) : null,
    can_simulate: canSimulate(p as any),
    test_provider: p.mode === 'test' ? p.provider : null,
    available_methods: methods, unavailable_methods: unavailable, method_requirements: requirements, wallets, card_fields: cardFields && { ...cardFields, fingerprints },
    // the buyer's side of what went wrong: never the account's own text
    last_error: p.status === 'requires_method' && p.last_error ? {
      method: p.last_error.method,
      message: minimumUnavailable
        ? `O valor da cobrança está abaixo do mínimo aceito. ${unavailable[p.last_error.method as Method] ?? Object.values(unavailable)[0]}`
        : p.last_error.message,
      at: p.last_error.at,
    } : null,
    failure_message: p.status === 'failed' && p.failure_code ? CUSTOMER_MESSAGE[p.failure_code as FailureCode] ?? null : null,
  })
})

// The receipt as a PDF file, for "Baixar PDF" on the payment page: same token as the page, only once paid
publicRoutes.get('/payments/:id/receipt.pdf', async (c) => {
  const pid = c.req.param('id')
  if (!safeEqual(c.req.query('t') ?? '', payToken(pid))) throw notFound('Cobrança')
  await rateLimit(`pubpdf:${pid}`, 20, 60)
  const [p] = await sql`select p.*, o.name as org_name from payments p join organizations o on o.id = p.org_id where p.id = ${pid}`
  if (!p || !['succeeded', 'partially_refunded', 'refunded'].includes(p.status)) throw notFound('Comprovante')
  const pdf = await receiptPdf({
    ...(await receiptOf(p)),
    merchant: p.org_name,
    description: p.description,
    url: paymentUrl(p.id),
    refunded: p.status === 'refunded',
    walletPayment: isWalletPayment({ wallet_id: p.wallet_id, wallet_route_id: p.wallet_route_id }),
  })
  const merchantSlug = String(p.org_name).normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 40)
  const name = `comprovante-${merchantSlug || 'sarah'}-${receiptCode(p.id).toLowerCase()}.pdf`
  return new Response(Buffer.from(pdf), { headers: {
    'Content-Type': 'application/pdf', 'Content-Disposition': `${c.req.query('inline') === '1' ? 'inline' : 'attachment'}; filename="${name}"`,
    'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
  } })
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
  if (!options.methods.includes(method)) return c.json({ error: { message: options.unavailable[method as Method] ?? 'Esta forma não está disponível para a cobrança. Escolha outra.' } }, 422)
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
  const session = typeof input?.device?.session_id === 'string' ? input.device.session_id.slice(0, 120) : null
  await sql`update payments set client = coalesce(client, '{}'::jsonb) || ${sql.json({ ip: buyerIp ?? null, user_agent: c.req.header('user-agent')?.slice(0, 400) ?? null, chosen_at: new Date().toISOString(), session_id: session })} where id = ${pid}`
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
      // the link of a card subscription: this card pays the next cycles (the last one typed, if a first try failed)
      if (row.subscription_id) await sql`update subscriptions set card_id = ${saved.id}, updated_at = now() where id = ${row.subscription_id} and method = 'card' and status = 'pending'`
      card = { id: saved.id, installments: row.subscription_id ? 1 : cardInput.data.installments }
    }
    await emit(row.org_id, 'payment.processing', await paymentWithCustomer(reserved[0]), { paymentId: pid })
    result = await processPayment(row.org_id, row.mode, {
      method, amount: Number(row.amount), currency: 'BRL', description: row.description ?? undefined, customer: checked.data, card,
      metadata: row.metadata ?? {}, provider_account_id: row.provider_account_id ?? undefined, tracking: tracking ?? undefined, device,
      expires_in_minutes: row.expires_at ? Math.max(5, Math.ceil((new Date(row.expires_at).getTime() - Date.now()) / 60000)) : undefined,
      pix_due_date: row.pix_due_date ? String(row.pix_due_date).slice(0, 10) : undefined,
    }, row, ip, { announced: 'processing', reopen: true, ...(row.subscription_id ? { cardUse: { initiator: 'customer' as const, recurring: true } } : {}) })
    if (row.subscription_id && method === 'card') await (await import('../services/subscriptions.js')).settleCardCycle({ id: pid, status: result.status, subscription_id: row.subscription_id })
  } catch (e) {
    // Our own failure (database, event log) before any account created the charge: give the link back to the payer.
    // Once an account accepted it, the charge exists there, so the payment stays as is for the sync to settle.
    const [created] = await sql`select 1 from payment_attempts where payment_id = ${pid} and status = 'succeeded' limit 1`.catch(() => [1])
    if (!created) await sql`update payments set method = null, status = 'requires_method', updated_at = now()
      where id = ${pid} and status = 'processing' and provider_payment_id is null`.catch(() => null)
    throw e
  }
  c.header('Cache-Control', 'no-store')
  // The payer can render a recoverable failure straight from this response, even if the follow-up GET is slow.
  const lastError = result.status === 'requires_method' && result.last_error ? {
    method: result.last_error.method, message: result.last_error.message, at: result.last_error.at,
  } : null
  return c.json({ status: result.status, last_error: lastError })
})

publicRoutes.post('/payments/:id/simulate', async (c) => {
  const pid = c.req.param('id')
  if (!safeEqual(c.req.header('x-payment-token') ?? '', payToken(pid))) throw notFound('Cobrança')
  await rateLimit(`pubsim:${pid}`, 6, 60)
  const [p] = await sql`select org_id, mode, status, provider, pix_due_date from payments where id = ${pid}`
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
  if (!p || p.status !== 'pending' || na?.type !== 'pix_qr' || !na.qr_code ||
    (na.expires_at && new Date(na.expires_at).getTime() <= Date.now())) throw notFound('QR Code em aberto')
  c.header('Cache-Control', 'private, no-store')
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
const R2_PROXY_PREFIX = '/public/files/'
const LOGO_R2_KEY = /^logos\/[A-Za-z0-9][A-Za-z0-9_-]{15,80}\.(?:png|jpe?g|webp)$/
const APP_R2_KEY = /^app\/(?:android|windows|linux|desktop)\/[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/

function isPublicR2Key(key: string) {
  return LOGO_R2_KEY.test(key) || APP_R2_KEY.test(key)
}

/** The public proxy has a deliberately small allowlist; it must never expose arbitrary bucket keys. */
function publicR2Key(path: string) {
  const start = path.indexOf(R2_PROXY_PREFIX)
  if (start < 0) return null
  const encoded = path.slice(start + R2_PROXY_PREFIX.length)
  if (!encoded || encoded.includes('//')) return null
  let key: string
  try {
    key = encoded.split('/').map((segment) => decodeURIComponent(segment)).join('/')
  } catch {
    return null
  }
  return isPublicR2Key(key) ? key : null
}

/** R2's old custom hostname is gone; manifests are corrected as they are read. */
function currentArtifactUrl(value: unknown) {
  if (typeof value !== 'string') return value
  try {
    const url = new URL(value)
    const key = url.pathname.replace(/^\//, '')
    if (url.hostname !== 's3.suypay.com' || !APP_R2_KEY.test(key)) return value
    return `${APP_FILES()}/${key}`
  } catch {
    return value
  }
}

function currentAppManifest(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const manifest = value as Record<string, unknown>
  return {
    ...manifest,
    ...(typeof manifest.url === 'string' ? { url: currentArtifactUrl(manifest.url) } : {}),
    ...(typeof manifest.deb === 'string' ? { deb: currentArtifactUrl(manifest.deb) } : {}),
  }
}

/**
 * The prior R2 custom hostname belonged to a retired domain. Keep assets under
 * Sarah while serving only known-public logo and application object prefixes.
 */
publicRoutes.get('/files/*', async (c) => {
  if (!storageReady()) throw notFound('Arquivo público')
  const key = publicR2Key(c.req.path)
  if (!key) throw notFound('Arquivo público')
  const file = await getFile(key)
  if (!file) throw notFound('Arquivo público')
  const headers = new Headers(c.res.headers)
  for (const name of ['cache-control', 'content-disposition', 'content-length', 'content-type', 'etag', 'last-modified']) {
    const value = file.headers.get(name)
    if (value) headers.set(name, value)
  }
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Referrer-Policy', 'no-referrer')
  return new Response(file.body, { status: 200, headers })
})

/**
 * The builds are public files of the bucket, read from its public address. Not through publicUrl: that one is null
 * when the API has no R2 keys (only logo uploads need them), and then the site said there was no version at all
 * although CI had published one.
 */
const APP_FILES = () => env.R2?.publicUrl ?? process.env.R2_PUBLIC_URL?.replace(/\/$/, '') ?? 'https://api.sarah.rest/public/files'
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
    hit = { at: Date.now(), body: currentAppManifest(await r.json()) }
    appLatest.set(platform, hit)
  }
  c.header('Cache-Control', 'public, max-age=300')
  return c.json(hit.body)
})

/** Someone of the company itself (signed in to the panel in this browser), not a buyer */
async function isMember(c: Parameters<typeof sessionUser>[0], orgId: string) {
  const user = await sessionUser(c).catch(() => null)
  if (!user) return false
  const [m] = await sql`select 1 from memberships where user_id = ${user} and org_id = ${orgId}`
  return !!m
}

/** What the printed receipt on the payment page shows */
async function receiptOf(p: any) {
  const [cu] = p.customer_id ? await sql`select name, document from customers where id = ${p.customer_id}` : []
  const [card] = p.card_id ? await sql`select brand, last4 from cards where id = ${p.card_id}` : []
  const na = p.next_action?.type === 'boleto' ? nextAction(p) : null
  return {
    code: receiptCode(p.id), amount: Number(p.amount), amount_refunded: Number(p.amount_refunded ?? 0), method: p.method, paid_at: p.paid_at,
    end_to_end_id: p.method === 'pix' ? p.end_to_end_id ?? null : null,
    card: card ? { brand: card.brand ?? null, last4: card.last4 } : null,
    boleto: na ? { digitable_line: na.digitable_line ?? null } : null,
    payer: cu ? { name: cu.name, document: maskDoc(cu.document) } : null,
  }
}

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/*
 * The dossier of a contested sale: everything Sarah can prove, on one printable page. It is the first proof link sent
 * with every defense (services/disputes.ts), so the analyst at the bank reads the facts, not only the merchant's words.
 * Unguessable address, no customer data beyond what a receipt shows (CPF masked, IP without its last part).
 */
publicRoutes.get('/disputes/:id/dossier', async (c) => {
  const did = c.req.param('id')
  if (!safeEqual(c.req.query('t') ?? '', dossierToken(did))) throw notFound('Dossiê')
  await rateLimit(`dossier:${did}`, 60, 60)
  const [d] = await sql`select * from disputes where id = ${did}`
  if (!d) throw notFound('Dossiê')
  const ev = await gatherEvidence(d)
  const f = ev.facts as any
  const row = (k: string, v: unknown) => (v == null || v === '' || v === false ? '' : `<tr><th>${esc(k)}</th><td>${esc(v === true ? 'sim' : v)}</td></tr>`)
  const table = (title: string, rows: string) => (rows.trim() ? `<section><h2>${esc(title)}</h2><table>${rows}</table></section>` : '')
  const proofs = ev.proofs.map((x) => `<li class="${x.ok ? 'ok' : 'no'}"><b>${x.ok ? '✓' : '—'}</b><span><strong>${esc(x.label)}</strong>${x.detail ? `<small>${esc(x.detail)}</small>` : ''}</span></li>`).join('')
  const access = ev.fulfillment?.access_log?.length ? `<section><h2>Acessos registrados</h2><table>${ev.fulfillment.access_log.map((a) => `<tr><th>${esc(when(a.at))}</th><td>${esc(a.what)}${a.ip ? ` · IP ${esc(a.ip.replace(/\.\d+$/, '.•••'))}` : ''}</td></tr>`).join('')}</table></section>` : ''
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  return c.html(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>Dossiê da venda · ${esc(ev.org?.name)}</title>
<style>
:root{--bg:#f7f4f2;--paper:#fff;--text:#17131a;--muted:#6b6268;--line:#e4dde0;--ok:#16794a;--brand:#d8135c}
@media (prefers-color-scheme:dark){:root{--bg:#0c0b0d;--paper:#141215;--text:#f4f1f2;--muted:#a49ca0;--line:#2a2629;--ok:#3ccf8e;--brand:#ff3d7f}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:820px;margin:0 auto;padding:40px 20px 64px;display:grid;gap:28px}
header{display:grid;gap:6px;border-bottom:1px solid var(--line);padding-bottom:20px;animation:rise .7s cubic-bezier(.25,1,.5,1) both}
.kicker{font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
h1{margin:0;font-size:28px;letter-spacing:-.02em}h2{margin:0 0 10px;font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
section{animation:rise .7s cubic-bezier(.25,1,.5,1) both}section:nth-of-type(2){animation-delay:.06s}section:nth-of-type(3){animation-delay:.12s}section:nth-of-type(n+4){animation-delay:.18s}
table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:9px 0;border-top:1px solid var(--line)}th{width:38%;font-weight:500;color:var(--muted);padding-right:16px}
.rule{border-left:2px solid var(--brand);padding:4px 0 4px 14px;margin:0}
ul{list-style:none;margin:0;padding:0;display:grid}li{display:grid;grid-template-columns:22px 1fr;gap:8px;padding:9px 0;border-top:1px solid var(--line)}li b{color:var(--muted)}li.ok b{color:var(--ok)}
li span{display:grid}li small{color:var(--muted)}li.no strong{color:var(--muted);font-weight:500}
.code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.04em}
footer{color:var(--muted);font-size:13px;border-top:1px solid var(--line);padding-top:16px}
a{color:inherit}@keyframes rise{from{opacity:0;transform:translateY(10px)}}
@media print{body{background:#fff;color:#000}section,header{animation:none}main{padding:0}}
</style></head><body><main>
<header><span class="kicker">Dossiê da venda · ${esc(d.kind === 'med' ? 'MED do Pix' : 'chargeback de cartão')}</span><h1>${esc(ev.org?.name)}</h1>
<span class="code">Comprovante ${esc(ev.receipt ?? '—')} · gerado em ${esc(when(new Date()))}</span></header>
${table('Contestação', row('Motivo informado', d.reason ?? 'não informado') + row('Enquadramento', GROUND_LABEL[ev.ground]) + row('Valor', f.contestacao.valor) + row('Aberta em', f.contestacao.aberta_em))}
${d.kind === 'med' ? `<section><h2>Regra do Banco Central</h2><p class="rule">${esc(MED_RULE[ev.ground])}</p></section>` : ''}
<section><h2>Provas</h2><ul>${proofs}</ul></section>
${table('Venda', typeof f.pagamento === 'object' ? row('O que foi vendido', f.pagamento.descricao) + row('Valor', f.pagamento.valor) + row('Forma', f.pagamento.metodo) + row('Cobrança criada em', f.pagamento.criado_em) + row('Pago em', f.pagamento.pago_em) + row('Identificador do Pix (E2E)', f.pagamento.id_pix_end_to_end) + row('Cartão', f.pagamento.cartao) + row('Devolvido', f.pagamento.devolvido) + row('Assinatura', f.pagamento.assinatura) : row('Venda', f.pagamento))}
${table('Sessão de pagamento', f.sessao_de_pagamento ? row('Aparelho', f.sessao_de_pagamento.aparelho) + row('IP', f.sessao_de_pagamento.ip) + row('Abriu a página em', f.sessao_de_pagamento.abriu_a_pagina_em) + row('Escolheu a forma em', f.sessao_de_pagamento.escolheu_a_forma_em) + row('Abriu o comprovante em', f.sessao_de_pagamento.abriu_o_comprovante_em) : '')}
${table('Comprador', f.comprador ? row('Nome', f.comprador.nome) + row('CPF/CNPJ', f.comprador.documento) + row('Informou e-mail', f.comprador.informou_email) + row('Informou celular', f.comprador.informou_telefone) + row('Informou endereço', f.comprador.informou_endereco) + row('Compras anteriores pagas', f.comprador.compras_anteriores_pagas) + row('Primeira compra paga', f.comprador.primeira_compra_paga) + row('Outras contestações', String(f.comprador.outras_contestacoes)) : '')}
${table('Entrega', f.entrega ? row('Tipo', f.entrega.tipo) + row('Transportadora', f.entrega.transportadora) + row('Rastreio', f.entrega.rastreio) + row('Entregue em', f.entrega.entregue_em) + row('Recebido por', f.entrega.recebido_por) + row('Acesso liberado em', f.entrega.acesso_liberado_em) + row('Nota fiscal', f.entrega.nota_fiscal) + row('Contato com o cliente', f.entrega.contato_com_o_cliente) + row('Observações', f.entrega.observacoes) : '')}
${access}
<footer>Gerado pela Sarah a partir dos registros da própria venda, no momento em que foi aberto. Dados pessoais aparecem mascarados; os completos ficam com o vendedor e com a conta que recebeu o pagamento.</footer>
</main></body></html>`)
})
