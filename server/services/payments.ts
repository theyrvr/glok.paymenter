import { actorOf, ownOnly, type AuthCtx } from '../auth.js'
import { isIP } from 'node:net'
import { z } from 'zod'
import { env } from '../env.js'
import { sql } from '../lib/db.js'
import { isValidDocument, isValidPhone } from '../lib/br.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { redis } from '../lib/redis.js'
import { webhookMode } from '../lib/webhook-ingress.js'
import { credentialsOf, tokenOf, walletCredentialsOf } from '../lib/secrets.js'
import { vaultConfigured, vaultMerchant } from '../lib/vault.js'
import { CUSTOMER_MESSAGE, describeError, getProvider, ProviderError, type Customer, type FailureCode, type Method, type PaymentStatus, type ProviderAdapter, type ProviderContext, type ProviderEvent, type RefundStatus, TRACKING_KEYS, type Tracking } from '../providers/index.js'
import { sandboxMarkPaid } from '../providers/sandbox.js'
import { emit, type EventType } from './events.js'
import { recordFailure, recordSuccess } from './health.js'
import { assertCanCharge, noteCardDecline, screen } from './risk.js'
import { decideRoute, envForMode, estimateFee, freePixUsed, minimumAmount, neverAccepts, type AccountRow, type Mode } from './routing.js'
import { paymentUrl, serializePayment, serializeRefund } from './serialize.js'
import { resolveSplits, splitParts, splitsSchema, type StoredSplit } from './splits.js'
import { feeAccountOk, feeByPix, feePart, feeReceivers, type StoredAppFee } from './appfees.js'
import { isWalletRoute, walletRouteAccount } from './wallet-routes.js'

// Every text field has a ceiling: these values reach the accounts and the customer record, also from the public page
export const addressSchema = z.object({
  street: z.string().max(120).optional(), number: z.string().max(20).optional(), complement: z.string().max(80).optional(),
  neighborhood: z.string().max(80).optional(), city: z.string().max(80).optional(),
  state: z.string().length(2, 'Use a sigla do estado, como SP.').optional(), zip: z.string().max(10).optional(),
})

export const customerSchema = z.object({
  name: z.string().trim().min(2, 'Escreva o nome do cliente.').max(160, 'O nome pode ter até 160 letras.'),
  email: z.string().trim().max(254).email('Esse e-mail não parece certo.').optional(),
  document: z.string().max(24).optional().refine((d) => !d || isValidDocument(d), 'Esse CPF ou CNPJ não é válido. Confira os números.'),
  phone: z.string().max(24).optional().refine((p) => !p || isValidPhone(p), 'Escreva o celular com DDD, como (11) 91234-5678.'),
  address: addressSchema.optional(),
  ip: z.string().trim().optional().refine((ip) => !ip || isIP(ip) > 0, 'Esse IP não parece certo. Use o IP do comprador, como 177.12.34.56.'),
})

// Same limits as Stripe, the strictest account that keeps metadata: 50 keys, 40-char keys, 500-char values
export const metadataSchema = z.record(z.string().max(40, 'Cada chave de metadata tem até 40 letras.'), z.string().max(500, 'Cada valor de metadata tem até 500 letras.'))
  .refine((m) => Object.keys(m).length <= 50, 'Envie no máximo 50 chaves em metadata.')

export const trackingSchema = z.object(
  Object.fromEntries(TRACKING_KEYS.map((k) => [k, z.string().trim().max(500).optional()])) as Record<(typeof TRACKING_KEYS)[number], z.ZodOptional<z.ZodString>>,
  'Em tracking, use só utm_source, utm_medium, utm_campaign, utm_content, utm_term, src, sck, fbclid, gclid, ttclid, fbp, fbc e ttp.',
).strict()

/** Only the keys with a value: an empty tracking is stored as null */
export const cleanTracking = (t?: Tracking | null) => {
  const out = Object.fromEntries(Object.entries(t ?? {}).filter(([k, v]) => (TRACKING_KEYS as readonly string[]).includes(k) && typeof v === 'string' && v.trim()).map(([k, v]) => [k, String(v).trim().slice(0, 500)]))
  return Object.keys(out).length ? out as Tracking : null
}

export const deviceSchema = z.object({
  user_agent: z.string().trim().max(400).optional(),
  session_id: z.string().trim().max(100).optional(),
  /** Device ids from the accounts' fingerprint scripts, by account: { "mercadopago": "<MP_DEVICE_SESSION_ID>" } */
  // A browser normally has a fingerprint from one provider, not every provider.
  fingerprints: z.partialRecord(z.enum(['mercadopago', 'pagarme', 'pagbank', 'asaas', 'appmax', 'stripe']), z.string().trim().max(200)).optional(),
}, 'Em device, use user_agent, session_id e fingerprints.').strict()

const brazilDate = () => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

const pixDueDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a data de vencimento no formato AAAA-MM-DD.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`)
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  }, 'A data de vencimento não existe no calendário.')
  .refine((value) => value >= brazilDate(), 'A data de vencimento não pode estar no passado.')

export const createPaymentSchema = z.object({
  method: z.enum(['pix', 'card', 'boleto']).optional(),
  amount: z.number().int().positive().max(100_000_000),
  currency: z.literal('BRL').default('BRL'),
  description: z.string().max(500).optional(),
  customer: customerSchema,
  card: z.object({
    /** Token from the account's own card form: only that account can charge it */
    token: z.string().min(1).optional(),
    /** A card saved in Sarah's vault (card_...): any account that takes vault cards can charge it */
    id: z.string().startsWith('card_', 'O id do cartão começa com card_.').optional(),
    installments: z.number().int().min(1).max(21).optional(), brand: z.string().optional(), holder_name: z.string().optional(),
  }).refine((c) => !!c.token !== !!c.id, { message: 'Mande card.token (formulário da conta) ou card.id (cartão salvo na Sarah), um dos dois.', path: ['id'] }).optional(),
  /** A link (no method): only these methods are offered to the buyer. Without it, every method an account takes. */
  payment_methods: z.array(z.enum(['pix', 'card', 'boleto'])).min(1, 'Escolha ao menos uma forma em payment_methods.').optional(),
  expires_in_minutes: z.number().int().min(5).max(60 * 24 * 30).optional(),
  /** Create a Pix COBV rather than an immediate COB; links with this field offer Pix only. */
  pix_due_date: pixDueDateSchema.optional(),
  metadata: metadataSchema.default({}),
  /** Skip routing and force a specific connected account */
  provider_account_id: z.string().optional(),
  /** Parts of the amount for subaccounts. The payment then goes through the account those subaccounts belong to. */
  splits: splitsSchema.optional(),
  /** Where the sale came from: utm_*, src, sck and ad click ids. Goes to integrations (Utmify, Meta, TikTok) and to accounts that keep it. */
  tracking: trackingSchema.optional(),
  /** The buyer's device, for the accounts' anti-fraud (card): the payment page fills it by itself */
  device: deviceSchema.optional(),
  /** OAuth apps only: the app's fee on this sale, in cents, up to what the company accepted (default: all of it) */
  application_fee_amount: z.number().int().min(0).optional(),
}).superRefine((input, ctx) => {
  if (input.pix_due_date && input.method && input.method !== 'pix') {
    ctx.addIssue({ code: 'custom', path: ['pix_due_date'], message: 'Pix com vencimento só pode ser usado com method "pix".' })
  }
  if (input.pix_due_date && input.method === 'pix' && input.expires_in_minutes != null) {
    ctx.addIssue({ code: 'custom', path: ['expires_in_minutes'], message: 'Pix com vencimento usa pix_due_date; expires_in_minutes só pode limitar o tempo para escolher em um link.' })
  }
  if (input.pix_due_date && input.payment_methods?.some((method) => method !== 'pix')) {
    ctx.addIssue({ code: 'custom', path: ['payment_methods'], message: 'Um link Pix com vencimento só pode oferecer payment_methods ["pix"].' })
  }
})
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>
/** How a saved card is being used: the buyer paying now, or a recurring cycle charged without the buyer */
export type CardUse = { initiator: 'customer' | 'merchant'; recurring: boolean }
export type SelectedPaymentInput = CreatePaymentInput & { method: Method }

const STATUS_EVENT: Partial<Record<PaymentStatus, EventType>> = {
  processing: 'payment.processing', succeeded: 'payment.succeeded', failed: 'payment.failed', canceled: 'payment.canceled',
  refunded: 'payment.refunded', partially_refunded: 'payment.partially_refunded',
}

export function contextFor(a: AccountRow): ProviderContext {
  const credentials = isWalletRoute(a)
    ? walletCredentialsOf({ id: a.wallet_id, org_id: a.org_id, credentials: a.credentials })
    : credentialsOf(a)
  return { credentials, environment: a.environment, vaultMerchant: vaultMerchant(a.org_id, a.environment === 'production' ? 'live' : 'test') }
}

/**
 * A successful wallet route never occupies payments.provider_account_id: that
 * column is a foreign key to a merchant connection. Loads remain possible
 * after the owner disables the route, so refunds and reconciliation do not
 * depend on whether it accepts new charges today.
 */
export async function paymentAccount(p: any): Promise<AccountRow | null> {
  if (p.wallet_route_id) return walletRouteAccount(p.wallet_route_id, p.org_id)
  if (!p.provider_account_id) return null
  const [account] = await sql<AccountRow[]>`select * from provider_accounts where id = ${p.provider_account_id} and org_id = ${p.org_id}`
  return account ?? null
}

/** Fields the provider needs that this customer is missing ("document", "email"...) */
export function missingFields(adapter: ProviderAdapter, method: Method, c: Customer, pixDueDate = false) {
  return lacking([
    ...(adapter.capabilities?.requires?.[method] ?? []),
    ...(pixDueDate && method === 'pix' ? adapter.capabilities?.pixDueDateRequires ?? [] : []),
  ], c)
}

type Field = 'document' | 'email' | 'phone' | 'address'
const lacking = (need: Field[], c: Customer) => {
  const a = c.address
  return need.filter((f) => f === 'document' ? !c.document : f === 'email' ? !c.email : f === 'phone' ? !c.phone : !(a?.zip && a.street && a.number && a.city && a.state))
}

/** Accounts whose anti-fraud reads a device id made by their own script on the checkout */
const FINGERPRINTS = ['mercadopago']

/** Public links can ask the buyer for fields missing at creation time. The same routing decision is used at creation and payment. */
export async function publicMethodOptions(payment: { org_id: string; mode: Mode; amount: number; metadata?: Record<string, string>; provider_account_id?: string | null; splits?: StoredSplit[] | null; payment_methods?: string[] | null; application_fee?: StoredAppFee | null; pix_due_date?: string | Date | null }, customer: Customer) {
  const methods: Method[] = []
  const walletMethods: Method[] = []
  const requirements: Partial<Record<Method, string[]>> = {}
  const unavailable: Partial<Record<Method, string>> = {}
  let wallets = false
  // card: Sarah's own card fields (vault) when an account takes vault cards; otherwise the account's hosted page
  let cardFields = false
  // accounts that may get the card and whose fingerprint script the page should run (their anti-fraud wants it)
  let fingerprints: string[] = []
  const vaultOn = vaultConfigured(envForMode(payment.mode))
  const receivers = await feeReceivers(payment.application_fee)
  const requestedMethods = payment.pix_due_date ? ['pix'] : ['pix', 'card', 'boleto']
  for (const method of (requestedMethods as Method[]).filter((m) => !payment.payment_methods?.length || payment.payment_methods.includes(m))) {
    let candidates: AccountRow[]
    let minimums: number[] = []
    if (payment.provider_account_id) {
      const accounts = await sql<AccountRow[]>`select * from provider_accounts where id = ${payment.provider_account_id} and org_id = ${payment.org_id} and enabled = true and environment = ${envForMode(payment.mode)} and ${method} = any(methods)`
      const pixType = payment.pix_due_date ? 'with_due' : 'immediate'
      const below = accounts.map((account) => minimumAmount(account, method, 1, { pixType: method === 'pix' ? pixType : undefined }))
      minimums = below.flatMap((m) => payment.amount < m.amount && !neverAccepts(m) ? [m.amount] : [])
      candidates = accounts.filter((_, i) => payment.amount >= below[i].amount)
    } else {
      const route = await decideRoute(payment.org_id, payment.mode, method, Number(payment.amount), payment.metadata ?? {}, 1, payment.pix_due_date ? 'with_due' : 'immediate')
      candidates = route.candidates.map((c) => c.account)
      minimums = route.excluded.flatMap((account) => account.minimum_amount != null ? [account.minimum_amount] : [])
    }
    const splitOk = (account: AccountRow) =>
      (!isWalletRoute(account) || (!payment.splits?.length && !payment.application_fee))
      && (!payment.pix_due_date || !!getProvider(account.provider).capabilities?.pixDueDate)
      && (!payment.splits?.length || !!getProvider(account.provider).split?.methods.includes(method))
      && feeAccountOk(payment.application_fee, receivers, account, method)
    const vaulted = method === 'card' && vaultOn ? candidates.filter((a) => getProvider(a.provider).capabilities?.vaultCard && splitOk(a)) : []
    const capable = vaulted.length ? vaulted : candidates.filter((account) => (method !== 'card' || getProvider(account.provider).capabilities?.publicCardCheckout) && splitOk(account))
    if (!capable.length) {
      if (minimums.length) unavailable[method] = minimumAmountMessage(method, Math.min(...minimums))
      continue
    }
    methods.push(method)
    if (capable.some(isWalletRoute)) walletMethods.push(method)
    const needed = capable.map((account) => {
      const adapter = getProvider(account.provider)
      return [...new Set([...missingFields(adapter, method, customer, !!payment.pix_due_date), ...(vaulted.length ? lacking(adapter.capabilities!.vaultCard!.requires ?? [], customer) : [])])]
    })
    // CobV can route through any capable account. Collect the union so the first provider can accept it
    // without relying on failover to an account with weaker customer-data requirements.
    requirements[method] = payment.pix_due_date
      ? [...new Set(needed.flat())]
      : needed.sort((a, b) => a.length - b.length)[0]
    if (method === 'card') {
      cardFields = vaulted.length > 0; wallets = !cardFields && capable[0].provider === 'stripe'
      if (cardFields) fingerprints = [...new Set(vaulted.map((a) => a.provider).filter((p) => FINGERPRINTS.includes(p)))]
    }
  }
  return { methods, walletMethods, requirements, unavailable, wallets, cardFields, fingerprints }
}

/**
 * Write what the payer typed on the public page onto the payment's own customer, only where it is empty.
 * What the merchant stored is never replaced, and a CPF/CNPJ that already belongs to another customer of the
 * merchant is left off the record (the charge still carries it to the account).
 */
export async function fillCustomer(orgId: string, customerId: string, c: Customer) {
  const document = c.document?.replace(/\D/g, '') || null
  const address = c.address ? sql.json(c.address as any) : null
  const fill = (withDocument: boolean) => sql`
    update customers set email = coalesce(email, ${c.email ?? null}), phone = coalesce(phone, ${c.phone ?? null}),
      address = coalesce(address, ${address}) ${withDocument ? sql`, document = coalesce(document, ${document})` : sql``}
    where id = ${customerId} and org_id = ${orgId}`
  try {
    await fill(!!document)
  } catch (e) {
    if ((e as { code?: string }).code !== '23505') throw e
    await fill(false)
  }
}

const FIELD_LABEL = { document: 'CPF ou CNPJ', email: 'e-mail', phone: 'celular', address: 'endereço' } as const
const METHOD_LABEL: Record<Method, string> = { pix: 'Pix', card: 'cartão', boleto: 'boleto' }
const brl = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`
const minimumAmountMessage = (method: Method, minimum: number) => `O valor mínimo para ${METHOD_LABEL[method]} é ${brl(minimum)}.`
/** One account's minimum, saying why: the provider's rule, the account's contract, the installments or the fee */
const minimumMessage = (method: Method, m: ReturnType<typeof minimumAmount>, name: string) =>
  neverAccepts(m) ? `A taxa de ${METHOD_LABEL[method]} em ${name} consome todo o valor da cobrança. Confira as taxas da conta.`
    : m.source === 'fee' ? `Em ${name}, a taxa de ${METHOD_LABEL[method]} consome todo o valor abaixo de ${brl(m.amount)}. O valor mínimo é ${brl(m.amount)}.`
      : m.source === 'installment' ? `Em ${name}, cada parcela precisa de um valor mínimo: para esse parcelamento, o total mínimo é ${brl(m.amount)}.`
        : `${minimumAmountMessage(method, m.amount)} (${name})`
const FIELD_CODE: Record<string, FailureCode> = { document: 'missing_document', email: 'missing_email', phone: 'missing_phone', address: 'invalid_data' }

export const notificationUrl = (a: Pick<AccountRow, 'id' | 'org_id' | 'provider' | 'webhook_secret' | 'account_kind'>) =>
  a.account_kind === 'wallet'
    ? `${env.API_URL}/wallets/asaas`
    : `${env.API_URL}/webhooks/${a.provider}/${a.id}?token=${tokenOf(a)}`

/**
 * Customers live in one mode, like payments: a buyer typed in test mode is never the record a real sale updates, and
 * the same CPF can be one customer in each mode.
 */
export async function upsertCustomer(orgId: string, mode: Mode, c: CreatePaymentInput['customer']) {
  const document = c.document?.replace(/\D/g, '') || null
  const row = { id: id('cus'), org_id: orgId, mode, name: c.name, email: c.email ?? null, document, phone: c.phone ?? null, address: (c.address ?? null) as any }
  if (document) {
    const [r] = await sql`
      insert into customers ${sql(row)}
      on conflict (org_id, mode, document) where document is not null
      do update set name = excluded.name, email = coalesce(excluded.email, customers.email), phone = coalesce(excluded.phone, customers.phone), address = coalesce(excluded.address, customers.address)
      returning *`
    return r
  }
  const [r] = await sql`insert into customers ${sql(row)} returning *`
  return r
}

export async function getPayment(orgId: string, paymentId: string) {
  const [p] = await sql`select * from payments where id = ${paymentId} and org_id = ${orgId}`
  if (!p) throw notFound('Pagamento')
  return p
}

/**
 * A payment as an API caller may see it. A restricted key or an app sees only the charges it created; charges from
 * before Sarah recorded the creator (created_by empty) stay reachable by id, as they were.
 */
export async function reachablePayment(a: AuthCtx, paymentId: string) {
  const p = await getPayment(a.orgId, paymentId)
  if (ownOnly(a) && p.created_by && p.created_by !== actorOf(a)) throw notFound('Pagamento')
  if (a.via !== 'session' && p.mode !== a.mode) throw notFound('Pagamento')
  return p
}

export async function paymentWithCustomer(p: any) {
  const [c] = p.customer_id ? await sql`select * from customers where id = ${p.customer_id}` : []
  return serializePayment(p, c)
}

/**
 * Create a payment: idempotency → customer → route → try each candidate (failover on retriable errors).
 * Always returns the payment object; when every provider fails, status = "failed" with failure_reason.
 */
export async function createPayment(orgId: string, mode: Mode, input: CreatePaymentInput, idempotencyKey?: string, remoteIp?: string, opts: { createdBy?: string; ownOnly?: boolean; subscriptionId?: string; cardUse?: CardUse; applicationFee?: StoredAppFee | null } = {}) {
  const appFee = opts.applicationFee ?? null
  if (idempotencyKey) {
    const [existing] = await sql`select * from payments where org_id = ${orgId} and idempotency_key = ${idempotencyKey}`
    // a bot reusing another one's key gets a conflict, never the other bot's charge
    if (existing && opts.ownOnly && existing.created_by && existing.created_by !== opts.createdBy) throw new ApiError(409, 'conflict', 'Essa Idempotency-Key já foi usada por outra integração desta empresa. Use uma chave única por cobrança.', { param: 'Idempotency-Key' })
    if (existing) return paymentWithCustomer(existing)
  }

  // Checked before taking the Idempotency-Key: a request turned down here leaves the key free for the corrected retry
  if (input.card?.id) {
    if (input.method !== 'card') throw badRequest('Com card.id, use method "card".', 'method')
    await (await import('./cards.js')).getCard(orgId, mode, input.card.id)
  }
  let splits: StoredSplit[] | null = null
  if (input.splits?.length) {
    const resolved = await resolveSplits(orgId, mode, input.amount, input.splits)
    if (input.provider_account_id && input.provider_account_id !== resolved.account.id) throw badRequest('Com splits, o pagamento vai pela conta das subcontas. Tire provider_account_id ou use a mesma conta.', 'provider_account_id')
    if (!resolved.account.enabled || resolved.account.environment !== envForMode(mode)) throw badRequest('A conta dessas subcontas não está ativa neste modo.', 'splits')
    if (input.method && !resolved.adapter.split!.methods.includes(input.method)) throw badRequest(`${resolved.adapter.name} só divide pagamentos por ${resolved.adapter.split!.methods.map((m) => ({ pix: 'Pix', card: 'cartão', boleto: 'boleto' }[m])).join(', ')}.`, 'method')
    // the main account pays the fee out of what is left: the parts can't eat into it
    const fee = input.method ? estimateFee(resolved.account, input.method, input.amount, input.card?.installments ?? 1,
      { pixType: input.method === 'pix' ? input.pix_due_date ? 'with_due' : 'immediate' : undefined,
        freeUsed: input.method === 'pix' && resolved.account.fees?.pix?.free_monthly != null ? await freePixUsed(resolved.account.id) : undefined }) : 0
    const total = resolved.splits.reduce((t, p) => t + p.amount, 0) + (appFee?.amount ?? 0)
    if (appFee && resolved.whole) throw badRequest(`${resolved.adapter.name} cria a venda inteira dentro da subconta: não sobra parte para a taxa do app.`, 'splits')
    if (appFee?.required && !feeAccountOk(appFee, await feeReceivers(appFee), resolved.account, input.method ?? 'pix')) throw badRequest(`A conta dessas subcontas (${resolved.adapter.name}) não repassa a taxa de ${appFee.app_name}.`, 'splits')
    if (!resolved.whole && total + fee > input.amount) throw badRequest(`As partes somam ${(total / 100).toFixed(2).replace('.', ',')} e a taxa estimada é ${(fee / 100).toFixed(2).replace('.', ',')}: não sobra para a conta principal pagar a taxa.`, 'splits')
    splits = resolved.splits
    input = { ...input, provider_account_id: resolved.account.id }
  }
  // suspension and the company's ceiling per charge are known before any buyer shows up
  await assertCanCharge(orgId, input.amount)
  if (input.method && input.provider_account_id) {
    const [account] = await sql<AccountRow[]>`select * from provider_accounts where id = ${input.provider_account_id} and org_id = ${orgId}`
    if (!account || !account.enabled || account.environment !== envForMode(mode) || !account.methods.includes(input.method))
      throw badRequest('Essa conta não está disponível para esta cobrança.', 'provider_account_id')
    const minimum = minimumAmount(account, input.method, input.card?.installments ?? 1, { pixType: input.method === 'pix' ? input.pix_due_date ? 'with_due' : 'immediate' : undefined })
    if (input.amount < minimum.amount) throw badRequest(minimumMessage(input.method, minimum, getProvider(account.provider).name), 'amount')
  }
  // Routed charge: when no account takes this amount, say so now, before a payment that can only fail is stored
  if (input.method && !input.provider_account_id && !opts.subscriptionId) {
    const route = await decideRoute(orgId, mode, input.method, input.amount, input.metadata, input.card?.installments ?? 1, input.pix_due_date ? 'with_due' : 'immediate')
    const minimums = route.excluded.flatMap((a) => a.minimum_amount != null ? [a.minimum_amount] : [])
    if (!route.candidates.length && minimums.length) throw badRequest(`${minimumAmountMessage(input.method, Math.min(...minimums))} Nenhuma conta conectada${mode === 'test' ? ' no modo de teste' : ''} recebe um valor menor.`, 'amount')
  }
  if (!input.method && input.provider_account_id) {
    const [account] = await sql<AccountRow[]>`select * from provider_accounts where id = ${input.provider_account_id} and org_id = ${orgId}`
    if (!account || !account.enabled || account.environment !== envForMode(mode)) throw badRequest('Essa conta não está disponível para o link de pagamento.', 'provider_account_id')
  }
  if (input.pix_due_date && input.provider_account_id) {
    const [account] = await sql<AccountRow[]>`select * from provider_accounts where id = ${input.provider_account_id} and org_id = ${orgId}`
    if (!account || !account.enabled || account.environment !== envForMode(mode) || !getProvider(account.provider).capabilities?.pixDueDate)
      throw badRequest('A conta escolhida não aceita Pix com vencimento. Escolha uma conta compatível ou deixe a Sarah rotear a cobrança.', 'provider_account_id')
  }
  if (appFee && input.provider_account_id && appFee.required) {
    const [account] = await sql<AccountRow[]>`select * from provider_accounts where id = ${input.provider_account_id} and org_id = ${orgId}`
    const receivers = await feeReceivers(appFee)
    if (account && !(input.method ? [input.method] : ['pix', 'card', 'boleto']).some((m) => feeAccountOk(appFee, receivers, account, m))) throw badRequest(`Essa conta (${getProvider(account.provider).name}) não repassa a taxa de ${appFee.app_name}.`, 'provider_account_id')
  }
  if (input.method && input.payment_methods) throw badRequest('payment_methods é para links (sem method). Com method, a cobrança já vai por essa forma.', 'payment_methods')
  const methodOptions = !input.method ? await publicMethodOptions({ org_id: orgId, mode, amount: input.amount, metadata: input.metadata, provider_account_id: input.provider_account_id, splits, payment_methods: input.pix_due_date ? ['pix'] : input.payment_methods, pix_due_date: input.pix_due_date, application_fee: appFee }, input.customer) : null
  if (methodOptions && !methodOptions.methods.length) {
    const only = input.payment_methods?.map((m) => ({ pix: 'Pix', card: 'cartão', boleto: 'boleto' }[m])).join(', ')
    const minimum = Object.values(methodOptions.unavailable)[0]
    throw badRequest(only
      ? minimum ? `${minimum} Nenhuma conta conectada${mode === 'test' ? ' no modo de teste' : ''} pode receber ${only} com este valor.` : `Nenhuma conta conectada${mode === 'test' ? ' no modo de teste' : ''} recebe ${only} pelo link. Conecte uma conta que aceite ${only} ou confira as regras de roteamento.`
      : minimum ? `${minimum} Nenhuma forma conectada aceita este valor. Aumente o valor ou conecte outra conta.`
      : 'Nenhuma conta conectada aceita pagamentos por este link. Confira as contas e as regras de roteamento.', input.payment_methods ? 'payment_methods' : 'provider_account_id')
  }

  const lock = idempotencyKey ? `idem:${orgId}:${idempotencyKey}` : null
  if (lock && !(await redis().set(lock, '1', 'EX', 60, 'NX'))) throw new ApiError(409, 'conflict', 'Essa cobrança já está sendo criada. Aguarde um instante.')
  let created: any
  try {
    const customer = await upsertCustomer(orgId, mode, input.customer)
    const payment = {
      id: id('pay'), org_id: orgId, mode, method: input.method ?? null, status: input.method ? 'processing' : 'requires_method', amount: input.amount, currency: input.currency,
      description: input.description ?? null, customer_id: customer.id, metadata: input.metadata as any, idempotency_key: idempotencyKey ?? null, created_by: opts.createdBy ?? null,
      provider_account_id: !input.method ? input.provider_account_id ?? null : null, splits: splits ? sql.json(splits as any) : null,
      payment_methods: !input.method && (input.pix_due_date || input.payment_methods) ? sql.array(input.pix_due_date ? ['pix'] : [...new Set(input.payment_methods!)]) : null,
      pix_due_date: input.pix_due_date ?? null,
      card_id: input.card?.id ?? null, subscription_id: opts.subscriptionId ?? null, tracking: cleanTracking(input.tracking) as any,
      application_fee: appFee ? sql.json(appFee as any) : null,
      client: input.customer.ip ? sql.json({ ip: input.customer.ip }) : null,
      expires_at: input.expires_in_minutes ? new Date(Date.now() + input.expires_in_minutes * 60_000) : null,
    };
    [created] = await sql<any[]>`insert into payments ${sql(payment)} returning *`
  } catch (e) {
    // nothing was stored under this key: free it so a retry isn't answered with "already being created"
    if (lock) await redis().del(lock).catch(() => null)
    throw e
  }
  const payment = created

  if (!input.method) {
    const out = await paymentWithCustomer(created)
    await emit(orgId, 'payment.created', out, { paymentId: payment.id })
    return out
  }
  return processPayment(orgId, mode, input as SelectedPaymentInput, created, remoteIp, { cardUse: opts.cardUse })
}

/**
 * Process a payment already reserved for one method. The public choice route reserves it atomically and has
 * already told the merchant it is processing (`announced`), so that event is not sent twice.
 */
export async function processPayment(orgId: string, mode: Mode, input: SelectedPaymentInput, payment: { id: string; method?: string | null; splits?: StoredSplit[] | null; application_fee?: StoredAppFee | null }, remoteIp?: string, opts: ChargeOpts = {}) {
  // Protection first (services/risk.ts): a blocked attempt never reaches an account
  const ip = input.customer.ip || remoteIp || null
  const attempt = { orgId, mode, paymentId: payment.id, method: input.method, amount: input.amount, document: input.customer.document, email: input.customer.email, ip }
  const risk = await screen({ ...attempt, card: input.card?.id ?? input.card?.token ?? null })
  if (risk.blocked) {
    const [failed] = await sql`update payments set status = 'failed', failure_reason = ${risk.blocked}, failure_code = 'risk_blocked',
      risk = ${sql.json(risk as any)}, updated_at = now() where id = ${payment.id} returning *`
    const out = await paymentWithCustomer(failed)
    await emit(orgId, 'payment.failed', out, { paymentId: payment.id })
    return out
  }
  await sql`update payments set risk = ${sql.json(risk as any)} where id = ${payment.id}`
  const out = await chargeAccounts(orgId, mode, input, payment, remoteIp, opts)
  // a link that reopened after a declined card still counts the decline: three on one link close it (risk.ts)
  if (input.method === 'card' && ['failed', 'requires_method'].includes(out.status) && DECLINES.includes(out.failure_code)) await noteCardDecline(attempt).catch(() => null)
  return out
}

type ChargeOpts = {
  announced?: PaymentStatus
  cardUse?: CardUse
  /**
   * A payment link: when every account refused this attempt for a reason the buyer can fix (another card, another
   * method, a typo in the CPF), the link goes back to "choose how to pay" with the reason, instead of failing for good.
   * Each attempt stays in payment_attempts, and the merchant hears `payment.attempt_failed`.
   */
  reopen?: boolean
}

/** What the buyer can do something about: the link reopens for another try. Not the company's own blocks. */
const REOPENS: FailureCode[] = [
  'card_declined', 'insufficient_funds', 'card_expired', 'invalid_card', 'fraud_suspected', 'invalid_document', 'missing_document', 'missing_email',
  'missing_phone', 'invalid_data', 'amount_too_small', 'provider_unavailable', 'rate_limited', 'timeout', 'account_not_enabled', 'unknown',
]

/** Card answers that count as a declined card for card-testing protection (not our own or the account's outages) */
const DECLINES = ['card_declined', 'insufficient_funds', 'card_expired', 'invalid_card', 'fraud_suspected']

async function chargeAccounts(orgId: string, mode: Mode, input: SelectedPaymentInput, payment: { id: string; method?: string | null; splits?: StoredSplit[] | null; application_fee?: StoredAppFee | null }, remoteIp?: string, opts: ChargeOpts = {}) {
  // the parts were checked and stored when the payment was created; the public link reaches here with the row only
  const splits = await splitParts(payment.splits)
  // the OAuth app's fee: one more part, to the developer's own account at the provider (services/appfees.ts)
  const appFee = payment.application_fee ?? null
  const receivers = await feeReceivers(appFee)
  const cards = input.card?.id ? await import('./cards.js') : null
  const stored = cards ? await cards.chargeableCard(orgId, mode, input.card!.id!) : null
  const cardUse = opts.cardUse ?? { initiator: 'customer', recurring: false }

  let candidates: AccountRow[]
  let ruleId: string | null = null
  let excludedMinimums: number[] = []
  if (input.provider_account_id) {
    const [a] = await sql<AccountRow[]>`select * from provider_accounts where id = ${input.provider_account_id} and org_id = ${orgId}`
    if (!a) throw notFound('Conta')
    if (!a.enabled || a.environment !== envForMode(mode) || !a.methods.includes(input.method)) throw badRequest('Essa conta não está disponível para esta cobrança.', 'provider_account_id')
    if (input.pix_due_date && !getProvider(a.provider).capabilities?.pixDueDate) throw badRequest(`${getProvider(a.provider).name} não aceita Pix com vencimento.`, 'provider_account_id')
    candidates = [a]
  } else {
    const route = await decideRoute(orgId, mode, input.method, input.amount, input.metadata, input.card?.installments ?? 1, input.pix_due_date ? 'with_due' : 'immediate')
    candidates = route.candidates.map((c) => c.account)
    excludedMinimums = route.excluded.flatMap((account) => account.minimum_amount != null ? [account.minimum_amount] : [])
    ruleId = route.rule?.id ?? null
  }

  const METHOD = { pix: 'Pix', card: 'cartão', boleto: 'boleto' }[input.method]
  let lastError = candidates.length ? 'Nenhuma conta conseguiu processar.' : excludedMinimums.length
    ? minimumAmountMessage(input.method, Math.min(...excludedMinimums))
    : `Nenhuma conta conectada${mode === 'test' ? ' no modo de teste' : ''} aceita ${METHOD}. Conecte uma em Contas conectadas.`
  let lastCode: FailureCode = candidates.length ? 'unknown' : excludedMinimums.length ? 'amount_too_small' : 'account_not_enabled'
  const skip = async (account: AccountRow, reason: string) =>
    sql`insert into payment_attempts ${sql({ id: id('att'), payment_id: payment.id, provider_account_id: account.id, provider: account.provider, method: input.method, status: 'skipped', error: reason, latency_ms: 0 })}`

  for (const account of candidates) {
    const adapter = getProvider(account.provider)
    const minimum = minimumAmount(account, input.method, input.card?.installments ?? 1, { pixType: input.method === 'pix' ? input.pix_due_date ? 'with_due' : 'immediate' : undefined })
    if (input.amount < minimum.amount) {
      lastError = minimumMessage(input.method, minimum, adapter.name)
      lastCode = 'amount_too_small'
      await skip(account, lastError)
      continue
    }
    if (stored) {
      // a vault card: the account must take vault cards, and the first time on it some accounts need the CVC
      const vc = adapter.capabilities?.vaultCard
      const reason = !vc ? `${adapter.name} não recebe cartão salvo na Sarah.`
        : vc.cvcRequired && !stored.saved.has(account.id) && !stored.cvc ? `${adapter.name} pede o CVV na primeira cobrança deste cartão, e o CVV só fica guardado por 1 hora depois que o cliente digita.`
          : null
      const missing = vc ? lacking(vc.requires ?? [], input.customer) : []
      if (reason || missing.length) {
        lastError = reason ?? `${adapter.name} precisa de ${missing.map((f) => FIELD_LABEL[f]).join(' e ')} do cliente para cartão salvo.`
        lastCode = reason ? 'account_not_enabled' : FIELD_CODE[missing[0]]
        await skip(account, lastError)
        continue
      }
    } else if (input.method === 'card' && !input.card?.token && !adapter.capabilities?.publicCardCheckout) {
      lastError = `${adapter.name} não oferece checkout de cartão para este link.`
      lastCode = 'account_not_enabled'
      await skip(account, lastError)
      continue
    }
    // Rules before calling anyone: an account that can't take this sale is skipped, not failed
    const missing = missingFields(adapter, input.method, input.customer, !!input.pix_due_date)
    if (missing.length) {
      lastError = `${adapter.name} precisa de ${missing.map((f) => FIELD_LABEL[f]).join(' e ')} do cliente.`
      lastCode = FIELD_CODE[missing[0]]
      await skip(account, lastError)
      continue
    }
    // Carteira is an isolated receiving account. It intentionally never
    // participates in merchant subaccount splits or an OAuth app fee: those
    // parts are a separate money-movement agreement, not a routing fallback.
    if (isWalletRoute(account) && (splits?.length || appFee)) {
      lastError = 'A Carteira não recebe cobranças com split ou taxa de aplicativo.'
      lastCode = 'account_not_enabled'
      await skip(account, lastError)
      continue
    }
    if (splits && !adapter.split?.methods.includes(input.method)) {
      lastError = `${adapter.name} não divide pagamentos por ${METHOD}.`
      lastCode = 'account_not_enabled'
      await skip(account, lastError)
      continue
    }
    const appPart = feePart(appFee, receivers, account, input.method)
    // no split to the developer here: the account sends the fee by Pix once the sale is paid (appfees.ts)
    const appPix = !appPart && feeByPix(appFee, receivers, account)
    if (appFee?.required && !appPart && !appPix) {
      lastError = `${adapter.name} não repassa a taxa de ${appFee.app_name} (o app cobra só por contas que dividem a venda com ele ou mandam a taxa por Pix).`
      lastCode = 'account_not_enabled'
      await skip(account, lastError)
      continue
    }
    // the account pays its own fee out of what is left: the app's part can't eat into it
    if ((appPart || appPix) && appFee!.amount + (splits ?? []).reduce((t, x) => t + x.amount, 0) + estimateFee(account, input.method, input.amount, input.card?.installments ?? 1,
      { pixType: input.method === 'pix' ? input.pix_due_date ? 'with_due' : 'immediate' : undefined,
        freeUsed: input.method === 'pix' && account.fees?.pix?.free_monthly != null ? await freePixUsed(account.id) : undefined }) >= input.amount) {
      lastError = `A taxa de ${appFee!.app_name} e a taxa da ${adapter.name} somadas passam do valor da venda.`
      lastCode = 'invalid_data'
      await skip(account, lastError)
      continue
    }
    const parts = appPart ? [...(splits ?? []), appPart] : splits
    if (parts && adapter.split && parts.length > adapter.split.maxParts) {
      lastError = `${adapter.name} divide um pagamento em até ${adapter.split.maxParts} partes, contando a taxa do app.`
      lastCode = 'invalid_data'
      await skip(account, lastError)
      continue
    }
    const max = adapter.capabilities?.maxInstallments ?? 1
    if (input.method === 'card' && (input.card?.installments ?? 1) > max) {
      lastError = `${adapter.name} parcela em até ${max}x.`
      lastCode = 'invalid_data'
      await skip(account, lastError)
      continue
    }
    const started = Date.now()
    try {
      const request = (saved: string | undefined, idem: string) => adapter.create(contextFor(account), {
        reference: payment.id, method: input.method, amount: input.amount, currency: input.currency, description: input.description,
        customer: input.customer, expires_in_minutes: input.expires_in_minutes, pix_due_date: input.pix_due_date,
        card: stored
          ? { vault: stored.vault, saved, installments: input.card?.installments, holder_name: stored.row.holder_name, ...cardUse }
          : input.card,
        notificationUrl: notificationUrl(account), idempotencyKey: idem,
        returnUrl: paymentUrl(payment.id), remoteIp: input.customer.ip || remoteIp, metadata: input.metadata, splits: parts, tracking: input.tracking,
        device: input.device ? { userAgent: input.device.user_agent, sessionId: input.device.session_id, fingerprints: input.device.fingerprints } : undefined,
      })
      let res
      try {
        res = await request(stored?.saved.get(account.id), `${payment.id}:${account.id}`)
      } catch (e) {
        // The account no longer knows the copy it kept of this card (Asaas "creditCardToken não encontrado": the
        // token was removed there, belongs to another customer or to the sandbox). Forget that copy and charge the
        // vault card itself, when the account can take it without a CVC that is already gone.
        const savedCopy = stored?.saved.get(account.id)
        if (!savedCopy || !(e instanceof ProviderError) || e.retriable || !['invalid_card', 'not_found'].includes(e.code)) throw e
        await cards!.forgetSaved(stored!.row.id, account.id)
        stored!.saved.delete(account.id)
        if (adapter.capabilities?.vaultCard?.cvcRequired && !stored!.cvc) {
          throw new ProviderError(account.provider, `${adapter.name} não reconhece mais este cartão salvo. Peça o cartão de novo ao cliente.`, false, 422, undefined, 'invalid_card')
        }
        await sql`insert into payment_attempts ${sql({ id: id('att'), payment_id: payment.id, provider_account_id: account.id, provider: account.provider, method: input.method, status: 'failed', error: `[saved_card] ${e.message}: tentando de novo com o cartão do cofre`, latency_ms: Date.now() - started })}`
        res = await request(undefined, `${payment.id}:${account.id}:vault`)
      }
      if (input.method === 'pix' && res.status === 'pending' &&
        ((res.nextAction?.type === 'pix_qr' && (typeof res.nextAction.qr_code !== 'string' || !res.nextAction.qr_code.trim())) ||
          ((!res.nextAction || res.nextAction.type === 'none') && !(account.checkout === 'provider' && res.checkoutUrl)))) {
        throw new ProviderError(account.provider, 'A conta não devolveu instruções para pagar este Pix.', true, 502, undefined, 'provider_unavailable')
      }
      const latency = Date.now() - started
      await recordSuccess(account.id, latency)
      // what the account kept of the card: the next charges on it no longer need the CVC
      if (stored && res.savedCard && !stored.saved.has(account.id)) await cards!.rememberSaved(orgId, stored.row.id, account.id, res.savedCard).catch((e) => console.error(`[card ${stored.row.id}]`, (e as Error).message))
      // approved with the CVC: it can't be kept any longer. A pending charge keeps it until it settles or the hour ends.
      if (stored?.cvc && res.status === 'succeeded') await cards!.dropCvc(orgId, mode, stored.row.id, stored.row.vault_token).catch((e) => console.error(`[card ${stored.row.id}] cvc`, (e as Error).message))
      await sql`insert into payment_attempts ${sql({ id: id('att'), payment_id: payment.id, provider_account_id: account.id, provider: account.provider, method: input.method, status: 'succeeded', latency_ms: latency })}`
      const fee = res.fee ?? estimateFee(account, input.method, input.amount, input.card?.installments ?? 1,
        { pixType: input.method === 'pix' ? input.pix_due_date ? 'with_due' : 'immediate' : undefined,
          freeUsed: input.method === 'pix' && account.fees?.pix?.free_monthly != null ? await freePixUsed(account.id) : undefined })
      const [updated] = await sql`
        update payments set status = ${res.status}, provider = ${account.provider},
          provider_account_id = ${isWalletRoute(account) ? null : account.id},
          wallet_route_id = ${isWalletRoute(account) ? account.id : null},
          wallet_id = ${isWalletRoute(account) ? account.wallet_id : null},
          provider_payment_id = ${res.providerPaymentId}, next_action = ${sql.json((res.nextAction ?? { type: 'none' }) as any)},
          fee = ${fee}, net = ${input.amount - fee}, rule_id = ${ruleId}, paid_at = ${res.paidAt ? new Date(res.paidAt) : null},
          end_to_end_id = ${res.endToEndId ?? null}, updated_at = now(), failure_reason = null, failure_code = null,
          checkout_url = ${account.checkout === 'provider' && input.method !== 'card' ? res.checkoutUrl ?? null : null},
          application_fee = ${appFee ? sql.json({ ...appFee, provider: appPart || appPix ? account.provider : null, via: appPart ? 'split' : appPix ? 'pix' : null, transfer: null, skipped: appPart || appPix ? null : `${adapter.name} não divide a venda com o app` } as any) : null}
        where id = ${payment.id} returning *`
      const out = await paymentWithCustomer(updated)
      if (payment.method) await emit(orgId, 'payment.created', out, { paymentId: payment.id, provider: account.provider })
      if (STATUS_EVENT[res.status as PaymentStatus] && res.status !== 'pending' && res.status !== opts.announced) await emit(orgId, STATUS_EVENT[res.status as PaymentStatus]!, out, { paymentId: payment.id, provider: account.provider })
      return out
    } catch (e) {
      const err = e instanceof ProviderError ? e : new ProviderError(account.provider, (e as Error).message, false)
      lastError = describeError(err, adapter.name)
      lastCode = err.code
      await sql`insert into payment_attempts ${sql({ id: id('att'), payment_id: payment.id, provider_account_id: account.id, provider: account.provider, method: input.method, status: 'failed', error: `[${err.code}] ${err.message}`, latency_ms: Date.now() - started })}`
      if (err.retriable) {
        await recordFailure(account.id)
        continue
      }
      break // business error (declined, invalid data) — another gateway won't fix it
    }
  }

  if (opts.reopen && REOPENS.includes(lastCode)) {
    // the link stays payable: the buyer sees why and picks again (another card, Pix...)
    const lastErr = { method: input.method, code: lastCode, message: CUSTOMER_MESSAGE[lastCode], at: new Date().toISOString() }
    const [reopened] = await sql`update payments set status = 'requires_method', method = null, card_id = null, provider = null, provider_payment_id = null,
      failure_reason = ${lastError}, failure_code = ${lastCode}, last_error = ${sql.json(lastErr)}, rule_id = ${ruleId}, updated_at = now()
      where id = ${payment.id} returning *`
    const out = await paymentWithCustomer(reopened)
    await emit(orgId, 'payment.attempt_failed', out, { paymentId: payment.id })
    return out
  }
  const [failed] = await sql`update payments set status = 'failed', failure_reason = ${lastError}, failure_code = ${lastCode}, rule_id = ${ruleId}, updated_at = now() where id = ${payment.id} returning *`
  const out = await paymentWithCustomer(failed)
  await emit(orgId, 'payment.failed', out, { paymentId: payment.id })
  return out
}

// How far a payment got. Updates never move it back: a late "pending" webhook after "paid", or an account that still
// says "approved" after a partial refund, must not undo what Sarah already recorded. Canceled/failed can still turn
// into paid (a Pix paid right as it expired), since money that arrived has to show up.
const STAGE: Record<PaymentStatus, number> = { pending: 0, processing: 0, failed: 1, canceled: 1, succeeded: 2, partially_refunded: 3, refunded: 4 }
const settle = (from: PaymentStatus, to: PaymentStatus) => (STAGE[to] < STAGE[from] ? from : to)

type ProviderState = Pick<ProviderEvent, 'status' | 'fee' | 'paidAt' | 'raw' | 'endToEndId' | 'refunds' | 'amountRefunded'>

/** Apply a fresh provider state to our payment; emits an event only when status actually changes. */
export async function applyProviderUpdate(payment: any, ev: ProviderState) {
  // refunds first: a refund made in the account's dashboard arrives as status "refunded", and the event for it
  // should already carry amount_refunded
  payment = await applyRefunds(payment, ev)
  if (!ev.status) return payment
  // Lock the row and read its current status inside the update: two copies of the same webhook arriving together
  // then run one after the other, and only the first one sees a change (one event, not two).
  const [updated] = await sql.begin(async (tx): Promise<any[]> => {
    const [cur] = await tx`select status, fee, provider_account_id, wallet_route_id, wallet_id, method, amount, pix_due_date from payments where id = ${payment.id} for update`
    const status = settle(cur.status, ev.status!)
    let fee = ev.fee ?? cur.fee
    if (ev.fee == null && cur.method === 'pix' && (cur.provider_account_id || cur.wallet_route_id) && status === 'succeeded' && cur.status !== 'succeeded') {
      const [account] = cur.provider_account_id
        ? await tx`select provider, fees from provider_accounts where id = ${cur.provider_account_id}`
        : await tx`select provider, fees from wallet_routing_accounts where id = ${cur.wallet_route_id}`
      if (account?.fees?.pix?.free_monthly != null) {
        // Serialize settlements for this account so two simultaneous paid webhooks cannot claim one free receipt.
        const routeId = cur.provider_account_id ?? cur.wallet_route_id
        await tx`select pg_advisory_xact_lock(hashtext(${routeId}))`
        const paidAt = ev.paidAt ? new Date(ev.paidAt) : new Date()
        const used = await freePixUsed(routeId, paidAt, payment.id, tx)
        fee = estimateFee(account as unknown as Pick<AccountRow, 'provider' | 'fees'>, 'pix', Number(cur.amount), 1,
          { pixType: cur.pix_due_date ? 'with_due' : 'immediate', freeUsed: used })
      }
    }
    const rows = await tx`
      update payments set status = ${status}, fee = ${fee}, net = ${fee != null ? Number(payment.amount) - Number(fee) : payment.net},
        paid_at = coalesce(paid_at, ${ev.paidAt ? new Date(ev.paidAt) : status === 'succeeded' ? new Date() : null}),
        next_action = case when ${status} = 'pending' then next_action else ${sql.json({ type: 'none' })} end,
        end_to_end_id = coalesce(${ev.endToEndId ?? null}, end_to_end_id), updated_at = now()
      where id = ${payment.id} returning *`
    return rows.map((r) => ({ ...r, previous_status: cur.status }))
  })
  const { previous_status, ...row } = updated
  if (row.status !== previous_status && STATUS_EVENT[row.status as PaymentStatus]) {
    await emit(payment.org_id, STATUS_EVENT[row.status as PaymentStatus]!, await paymentWithCustomer(row), { paymentId: payment.id, provider: payment.provider, raw: ev.raw })
  }
  // Movements in a Carteira are append-only and modeled separately from the
  // generic payment projection. Dynamic import avoids making normal payments
  // depend on the BaaS module at startup.
  if (row.wallet_id) await (await import('./wallets.js')).recordWalletPaymentMovements(row.wallet_id, row.id)
  // a card subscription's cycle that the account approved (or refused) only now
  if (row.status !== previous_status && row.subscription_id && row.card_id) await (await import('./subscriptions.js')).settleCardCycle(row)
  return row
}

/**
 * Bring Sarah's refunds in line with what the account reports: refunds asked through Sarah that the account confirmed
 * or turned down later, and refunds made straight in the account's dashboard (recorded with source "provider").
 * amount_refunded counts every refund that hasn't failed. Returns the payment row, fresh when something changed.
 */
export async function applyRefunds(payment: any, remote: Pick<ProviderEvent, 'refunds' | 'amountRefunded'>) {
  if (!remote.refunds && remote.amountRefunded == null) return payment
  const changes: { refund: any; created: boolean }[] = []
  const row = await sql.begin(async (tx): Promise<any> => {
    // same lock refundPayment holds while the account answers: a refund Sarah is asking for right now is never
    // mistaken for one made outside
    const [p] = await tx`select * from payments where id = ${payment.id} for update`
    const mine = await tx`select * from refunds where payment_id = ${p.id} order by created_at`
    const set = async (r: any, status: RefundStatus) => {
      const [u] = await tx`update refunds set status = ${status}, updated_at = now() where id = ${r.id} returning *`
      changes.push({ refund: u, created: false })
    }
    const add = async (amount: number, providerRefundId: string | null, status: RefundStatus) => {
      const r = { id: id('re'), org_id: p.org_id, payment_id: p.id, amount, status, reason: null, provider_refund_id: providerRefundId, source: 'provider' }
      const [created] = await tx`insert into refunds ${tx(r)} returning *`
      changes.push({ refund: created, created: true })
    }

    if (remote.refunds) {
      for (const r of remote.refunds) {
        const known = mine.find((m) => m.provider_refund_id === r.providerRefundId)
        if (!known) { if (r.status !== 'failed' && r.amount > 0) await add(r.amount, r.providerRefundId, r.status) }
        else if (known.status !== r.status && known.status !== 'failed') await set(known, r.status)
      }
    } else {
      // Only a confirmed total: Sarah's refunds it covers (oldest first) are done, and what is left over was made outside
      const confirmed = remote.amountRefunded!
      let covered = 0
      for (const r of mine.filter((m) => m.status !== 'failed')) {
        covered += Number(r.amount)
        if (r.status === 'pending' && covered <= confirmed) await set(r, 'succeeded')
      }
      if (confirmed > covered) await add(confirmed - covered, null, 'succeeded')
    }
    if (!changes.length) return p

    const [{ total }] = await tx`select coalesce(sum(amount), 0)::bigint as total from refunds where payment_id = ${p.id} and status <> 'failed'`
    const refunded = Number(total)
    const status = refunded >= Number(p.amount) ? 'refunded' : refunded > 0 ? 'partially_refunded' : 'succeeded'
    const [u] = await tx`update payments set amount_refunded = ${refunded}, status = ${status}, updated_at = now() where id = ${p.id} returning *`
    return { ...u, previous_status: p.status }
  })
  if (!changes.length) return row

  const { previous_status, ...updated } = row
  for (const c of changes) {
    await emit(updated.org_id, c.created ? 'refund.created' : 'refund.updated', serializeRefund(c.refund), { paymentId: updated.id, provider: updated.provider })
  }
  // back to "succeeded" means a refund failed: refund.updated already says it, a second payment.succeeded would mislead
  if (updated.status !== previous_status && updated.status !== 'succeeded') {
    await emit(updated.org_id, STATUS_EVENT[updated.status as PaymentStatus]!, await paymentWithCustomer(updated), { paymentId: updated.id, provider: updated.provider })
  }
  return updated
}

export async function syncPayment(orgId: string, paymentId: string) {
  const p = await getPayment(orgId, paymentId)
  const a = await paymentAccount(p)
  if (!a) throw badRequest('A conta que recebeu esta cobrança não está mais disponível para consulta.')
  try {
    const res = await getProvider(a.provider).retrieve(contextFor(a), p.provider_payment_id)
    return await applyProviderUpdate(p, { status: res.status, fee: res.fee, paidAt: res.paidAt, raw: res.raw, endToEndId: res.endToEndId, refunds: res.refunds, amountRefunded: res.amountRefunded })
  } catch (e) {
    if (e instanceof ProviderError) throw new ApiError(502, 'provider_error', describeError(e, getProvider(a.provider).name), { code: e.code })
    throw e
  }
}

/** Limited polling fallback for mTLS Pix while this deployment has no configured ingress. */
export async function syncPendingMtlPixIfStale(payment: any) {
  const providerEnvironment = payment.mode === 'live' ? 'production' : 'sandbox'
  const needsPolling = (payment.provider === 'inter' || payment.provider === 'efi' && payment.method === 'pix')
    && webhookMode(payment.provider, providerEnvironment) === 'polling'
  if (!needsPolling || !['pending', 'processing'].includes(payment.status)
    || Date.now() - new Date(payment.updated_at).getTime() <= 20_000) return payment
  // Public checkout and authenticated clients can poll at once; let only one serverless request query the bank.
  const lock = await redis().set(`provider-poll:${payment.id}`, '1', 'EX', 25, 'NX')
  if (lock !== 'OK') return payment
  return syncPayment(payment.org_id, payment.id)
}

/** Refunds the account hasn't confirmed yet: asked again until they settle (runs from the daily cron) */
export async function syncPendingRefunds(limit = 200) {
  const rows = await sql`
    select distinct p.org_id, p.id from refunds r join payments p on p.id = r.payment_id
    where r.status = 'pending' and r.created_at > now() - interval '30 days' limit ${limit}`
  const results = await Promise.allSettled(rows.map((r) => syncPayment(r.org_id, r.id)))
  return { checked: rows.length, failed: results.filter((r) => r.status === 'rejected').length }
}

export async function refundPayment(orgId: string, paymentId: string, amount?: number, reason?: string, idempotencyKey?: string) {
  const p0 = await getPayment(orgId, paymentId)
  const a = await paymentAccount(p0)
  if (!a) throw badRequest('A conta que recebeu este pagamento não está disponível. Devolva pelo painel dela.')
  const adapter = getProvider(a.provider)

  // The payment stays locked while the account answers: two refunds at once can't both fit in what is left, and the
  // account's webhook about this refund waits until the row below exists.
  const result = await sql.begin(async (tx): Promise<{ refund: any; payment: any; replayed: boolean }> => {
    const [p] = await tx`select * from payments where id = ${p0.id} for update`
    if (idempotencyKey) {
      const [done] = await tx`select * from refunds where org_id = ${orgId} and idempotency_key = ${idempotencyKey}`
      if (done && done.payment_id !== p.id) throw new ApiError(409, 'conflict', 'Essa Idempotency-Key já foi usada em outra devolução.')
      if (done) return { refund: done, payment: p, replayed: true }
    }
    if (!['succeeded', 'partially_refunded'].includes(p.status)) throw badRequest('Só dá para devolver pagamentos já recebidos.')
    const remaining = Number(p.amount) - Number(p.amount_refunded)
    const value = amount ?? remaining
    if (value <= 0 || value > remaining) throw badRequest(`O valor da devolução precisa ser de até R$ ${(remaining / 100).toFixed(2).replace('.', ',')}.`, 'amount')
    if (value < remaining && adapter.capabilities?.partialRefund === false) throw badRequest(`${adapter.name} só devolve o valor inteiro.`, 'amount')
    let res
    try {
      res = await adapter.refund(contextFor(a), p.provider_payment_id, value, p.method)
    } catch (e) {
      if (e instanceof ProviderError) throw new ApiError(e.code === 'not_refundable' ? 400 : 502, 'provider_error', describeError(e, adapter.name), { code: e.code })
      throw e
    }
    if (res.status === 'failed') throw new ApiError(422, 'provider_error', `${adapter.name} recusou a devolução. Tente pelo painel dela.`, { code: 'not_refundable' })
    const refund = {
      id: id('re'), org_id: orgId, payment_id: p.id, amount: value, status: res.status, reason: reason ?? null,
      provider_refund_id: res.providerRefundId, source: 'suypay', idempotency_key: idempotencyKey ?? null,
    }
    const [created] = await tx`insert into refunds ${tx(refund)} returning *`
    const total = Number(p.amount_refunded) + value
    const status = total >= Number(p.amount) ? 'refunded' : 'partially_refunded'
    const [updated] = await tx`update payments set amount_refunded = ${total}, status = ${status}, updated_at = now() where id = ${p.id} returning *`
    return { refund: created, payment: updated, replayed: false }
  })

  const out = await paymentWithCustomer(result.payment)
  if (!result.replayed) {
    await emit(orgId, 'refund.created', serializeRefund(result.refund), { paymentId: p0.id, provider: a.provider })
    await emit(orgId, STATUS_EVENT[result.payment.status as PaymentStatus]!, out, { paymentId: p0.id, provider: a.provider })
    if (result.payment.wallet_id) await (await import('./wallets.js')).recordWalletPaymentMovements(result.payment.wallet_id, result.payment.id)
  }
  return { refund: serializeRefund(result.refund), payment: out }
}

/**
 * Cancel a charge the customer hasn't paid: the account stops accepting it (the Pix QR or boleto dies) and Sarah
 * marks it canceled. When the account says it was paid meanwhile, the payment is synced instead of failing silently.
 */
export async function cancelPayment(orgId: string, paymentId: string) {
  const p = await getPayment(orgId, paymentId)
  if (p.status === 'canceled') return p
  if (p.status === 'requires_method') {
    const [canceled] = await sql`update payments set status = 'canceled', updated_at = now() where id = ${p.id} and status = 'requires_method' returning *`
    if (!canceled) throw new ApiError(409, 'conflict', 'O cliente já está preparando o pagamento. Atualize a cobrança antes de cancelar.')
    await emit(orgId, 'payment.canceled', await paymentWithCustomer(canceled), { paymentId: p.id })
    return canceled
  }
  if (!['pending', 'processing'].includes(p.status)) {
    throw badRequest(p.status === 'failed' ? 'Essa cobrança não foi criada, então não há o que cancelar.' : 'Essa cobrança já foi paga. Para devolver o dinheiro, use Devolver.')
  }
  const a = await paymentAccount(p)
  if (!a) throw badRequest('A conta que recebeu esta cobrança não está disponível. Cancele pelo painel dela.')
  const adapter = getProvider(a.provider)
  if (!adapter.cancel) throw new ApiError(400, 'provider_error', `${adapter.name} não deixa cancelar cobranças por aqui. Cancele pelo painel dela ou espere vencer.`, { code: 'not_cancelable' })
  try {
    await adapter.cancel(contextFor(a), p.provider_payment_id, p.method)
  } catch (e) {
    if (!(e instanceof ProviderError)) throw e
    if (e.code === 'already_paid') {
      await syncPayment(orgId, paymentId).catch(() => null)
      throw new ApiError(409, 'provider_error', 'O cliente pagou antes do cancelamento. A cobrança foi atualizada como paga.', { code: 'already_paid' })
    }
    throw new ApiError(e.code === 'not_cancelable' ? 400 : 502, 'provider_error', describeError(e, adapter.name), { code: e.code })
  }
  return applyProviderUpdate(p, { status: 'canceled', raw: { canceled_by: 'merchant' } })
}

/** Test mode only — use the provider's own sandbox confirmation, never forge its status. */
export async function simulatePaid(orgId: string, paymentId: string) {
  const p = await getPayment(orgId, paymentId)
  if (p.mode !== 'test') throw badRequest('Só dá para simular pagamentos no modo de teste.')
  if (p.status !== 'pending') throw badRequest('Este pagamento não está mais em aberto.')
  const a = await paymentAccount(p)
  if (!a || a.environment !== 'sandbox' || a.provider !== p.provider) throw badRequest('Conta de teste indisponível para esta cobrança.')
  const adapter = getProvider(p.provider)
  if (p.pix_due_date && !adapter.capabilities?.simulatePixDueDate) throw badRequest(`${adapter.name} não oferece confirmação de teste para Pix com vencimento.`)
  if (p.provider === 'sandbox') {
    const res = await sandboxMarkPaid(p.provider_payment_id)
    return applyProviderUpdate(p, { status: res.status, fee: res.fee, paidAt: res.paidAt, raw: { simulated: true } })
  }
  if (!adapter.simulatePayment) throw badRequest(`A ${adapter.name} não oferece confirmação de teste pela API. Use o ambiente de testes da conta.`)
  try { await adapter.simulatePayment(contextFor(a), p.provider_payment_id) }
  catch (e) {
    if (e instanceof ProviderError) throw new ApiError(e.status === 400 ? 400 : 502, 'provider_error', describeError(e, adapter.name), { code: e.code })
    throw e
  }
  return syncPayment(orgId, paymentId)
}

/** Test mode only: open a MED (Pix) or chargeback (card) on a paid sandbox payment, to try the dispute flow. */
export async function simulateDispute(orgId: string, paymentId: string) {
  const p = await getPayment(orgId, paymentId)
  if (p.mode !== 'test' || p.provider !== 'sandbox') throw badRequest('Só dá para simular contestação na conta de teste.')
  if (p.status !== 'succeeded') throw badRequest('Só dá para contestar um pagamento recebido.')
  const [a] = await sql<AccountRow[]>`select * from provider_accounts where id = ${p.provider_account_id}`
  const { upsertDispute } = await import('./disputes.js')
  return upsertDispute(a, {
    providerPaymentId: p.provider_payment_id, raw: { simulated: true },
    dispute: {
      providerDisputeId: `sbx_dp_${p.id}`, kind: p.method === 'pix' ? 'med' : 'chargeback', status: 'open', amount: Number(p.amount),
      reason: p.method === 'pix' ? 'Golpe (simulado)' : 'Compra não reconhecida (simulado)', dueAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
    },
  })
}
