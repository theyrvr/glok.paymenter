export type Method = 'pix' | 'card' | 'boleto'
export type PaymentStatus = 'pending' | 'processing' | 'succeeded' | 'failed' | 'canceled' | 'refunded' | 'partially_refunded'
export type Environment = 'sandbox' | 'production'

export interface Customer {
  name: string
  email?: string | null
  document?: string | null // CPF/CNPJ digits
  phone?: string | null
  address?: {
    street?: string; number?: string; complement?: string; neighborhood?: string
    city?: string; state?: string; zip?: string
  } | null
  /** Buyer's IP. Falls back to the IP that called the Glok API (Asaas, Appmax and Mercado Pago use it against fraud). */
  ip?: string | null
}

export interface CardInput {
  /** Token produced by the provider's client-side SDK (MP card token, Stripe pm_, Efí payment_token, Asaas creditCardToken) */
  token: string
  installments?: number
  holder_name?: string
  /** Card brand / payment_method_id when the provider requires it (Mercado Pago: "visa", "master"...) */
  brand?: string
}

export interface CreateInput {
  /** Glok payment id — sent to providers as external reference */
  reference: string
  method: Method
  amount: number // cents
  currency: string
  description?: string | null
  customer: Customer
  card?: CardInput
  expires_in_minutes?: number
  notificationUrl: string
  idempotencyKey: string
  returnUrl: string
  remoteIp?: string
  /** The merchant's own key/values, copied to the account when it has a place for them */
  metadata?: Record<string, string>
}

export type NextAction =
  | { type: 'pix_qr'; qr_code: string; qr_code_base64?: string | null; expires_at?: string | null }
  | { type: 'boleto'; barcode?: string | null; digitable_line?: string | null; url?: string | null; pdf?: string | null; due_date?: string | null }
  | { type: 'redirect'; url: string }
  | { type: 'none' }

export interface ProviderPayment {
  providerPaymentId: string
  status: PaymentStatus
  nextAction?: NextAction
  fee?: number | null
  paidAt?: string | null
  /** Pix end-to-end id once paid — disputes (MED) and refunds point to it */
  endToEndId?: string | null
  /** Every refund the account knows for this payment, with its id: also the ones made in the account's own dashboard */
  refunds?: ProviderRefundState[]
  /** Total the account says was given back, when it doesn't list refunds one by one. Chargebacks don't count. */
  amountRefunded?: number | null
  /** The account's own page for this charge (with the brand the merchant set up there), when it has one */
  checkoutUrl?: string | null
  raw?: unknown
}

export type RefundStatus = 'succeeded' | 'pending' | 'failed'

export interface ProviderRefund {
  providerRefundId: string
  status: RefundStatus
}

export interface ProviderRefundState extends ProviderRefund {
  amount: number
}

export interface WebhookContext {
  headers: Record<string, string>
  body: string
  query: Record<string, string>
  webhookSecret: string // per-account secret Glok generated
}

export type DisputeStatus = 'open' | 'under_review' | 'won' | 'lost' | 'canceled'
export type DisputeKind = 'med' | 'chargeback'

export interface ProviderDispute {
  providerDisputeId: string
  kind: DisputeKind
  status: DisputeStatus
  amount?: number | null
  reason?: string | null
  /** When the merchant must answer by (ISO) */
  dueAt?: string | null
}

export type AuthorizationStatus = 'pending' | 'active' | 'canceled' | 'refused' | 'expired'

export interface ProviderAuthorization {
  providerAuthorizationId: string
  status: AuthorizationStatus
  /** QR code (copia e cola) the customer scans to approve, usually with the first payment */
  qrCode?: string | null
  qrCodeBase64?: string | null
  url?: string | null
  raw?: unknown
}

/** What a provider webhook means, before we map it to our payment */
export interface ProviderEvent {
  accountPixAutomaticStatus?: 'available' | 'unavailable'
  /** Empty when the event is only about a dispute or an authorization */
  providerPaymentId: string
  /** Fresh status, usually fetched from the provider API (never trust webhook payload alone) */
  status?: PaymentStatus
  fee?: number | null
  paidAt?: string | null
  endToEndId?: string | null
  refunds?: ProviderRefundState[]
  amountRefunded?: number | null
  /** A MED or chargeback opened/changed on this payment (or on the Pix end-to-end id) */
  dispute?: ProviderDispute & { endToEndId?: string | null }
  /** A Pix Automático authorization changed */
  authorization?: ProviderAuthorization
  /** A recurring charge of an authorization was created by the provider (Woovi creates them itself) */
  recurringCharge?: { providerAuthorizationId: string; payment: ProviderPayment; amount: number }
  raw: unknown
}

export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'semiannually' | 'annually'

export interface AuthorizationInput {
  /** Glok subscription id */
  reference: string
  customer: Customer
  frequency: Frequency
  /** Fixed amount per cycle, in cents. Null = variable (charged per cycle) */
  amount: number | null
  /** First payment, charged when the customer approves (journey 3). */
  firstAmount: number
  description?: string | null
  startDate: string // YYYY-MM-DD
  endDate?: string | null
  retry: boolean
  notificationUrl: string
}

export interface PixAutomaticAdapter {
  createAuthorization(ctx: ProviderContext, input: AuthorizationInput): Promise<ProviderAuthorization>
  retrieveAuthorization(ctx: ProviderContext, id: string): Promise<ProviderAuthorization>
  cancelAuthorization(ctx: ProviderContext, id: string): Promise<void>
  /** Charge one cycle. Absent when the provider generates the cycles by itself (Woovi). */
  chargeCycle?(ctx: ProviderContext, authorizationId: string, input: { reference: string; amount: number; dueDate: string; customer: Customer; description?: string | null }): Promise<ProviderPayment>
}

/** What an account can do beyond the basics — shown in the dashboard and used to validate requests */
export interface Capabilities {
  /** The provider safely collects card details for a public Glok payment link. */
  publicCardCheckout?: boolean
  pixAutomatic?: boolean
  /** Pix Automático is always available on this provider, without account-level activation. */
  pixAutomaticAlways?: boolean
  /** Extra customer fields needed when creating a Pix Automático authorization. */
  pixAutomaticRequires?: ('document' | 'email' | 'phone' | 'address')[]
  disputes?: boolean
  /** The provider lets us send a defense for a dispute through the API */
  disputeEvidence?: boolean
  refundBoleto?: boolean
  partialRefund?: boolean
  /** The account has its own page for Pix/boleto charges, which the merchant customizes there */
  hostedCheckout?: boolean
  maxInstallments?: number
  /** Fields the provider needs that Glok treats as optional */
  requires?: Partial<Record<Method, ('document' | 'email' | 'phone' | 'address')[]>>
}

export interface CredentialField {
  key: string
  label: string
  secret?: boolean
  optional?: boolean
  multiline?: boolean
  help?: string
}

export interface ProviderContext {
  credentials: Record<string, string>
  environment: Environment
}

export interface ProviderAdapter {
  id: string
  name: string
  methods: Method[]
  /** Only show the provider in environments with a documented, separate API. */
  environments?: Environment[]
  credentialFields: CredentialField[]
  /** Default fees (pct as %, fixed in cents) — merchants override per account */
  defaultFees: Partial<Record<Method, { pct: number; fixed: number }>>
  /** Read the authenticated account's contractual fees when the provider exposes them. Never guesses from transaction history. */
  fetchFees?(ctx: ProviderContext): Promise<{ fees: Partial<Record<Method, { pct: number; fixed: number; min?: number; max?: number; installments?: Record<string, { pct: number; fixed: number; min?: number; max?: number }> }>>; notes: string[] }>
  capabilities?: Capabilities
  pixAutomatic?: PixAutomaticAdapter
  /** Send a defense for a dispute (text + public document URLs) */
  submitDisputeEvidence?(ctx: ProviderContext, providerDisputeId: string, evidence: { text: string; urls: string[] }): Promise<void>
  /** Optional: verify credentials when connecting */
  verify?(ctx: ProviderContext): Promise<void>
  create(ctx: ProviderContext, input: CreateInput): Promise<ProviderPayment>
  retrieve(ctx: ProviderContext, providerPaymentId: string): Promise<ProviderPayment>
  /** Confirm a sandbox charge through the provider's own documented test endpoint, when available. */
  simulatePayment?(ctx: ProviderContext, providerPaymentId: string): Promise<void>
  refund(ctx: ProviderContext, providerPaymentId: string, amount: number, method: Method): Promise<ProviderRefund>
  /** Cancel a charge nobody paid yet (Pix QR, boleto, card waiting). Absent when the provider has no way to do it by API. */
  cancel?(ctx: ProviderContext, providerPaymentId: string, method: Method): Promise<void>
  /** Parse + authenticate an incoming webhook. Return null to ack without action. */
  parseWebhook(ctx: ProviderContext, wh: WebhookContext): Promise<ProviderEvent | null>
}

/**
 * Normalized reasons, the same for every provider. The API returns them in error.code and in
 * payment.failure_code so a merchant can react without parsing messages.
 */
export type FailureCode =
  | 'card_declined' | 'insufficient_funds' | 'card_expired' | 'invalid_card' | 'fraud_suspected'
  | 'invalid_document' | 'missing_document' | 'missing_email' | 'missing_phone' | 'invalid_data'
  | 'invalid_credentials' | 'account_not_enabled' | 'provider_unavailable' | 'rate_limited' | 'timeout'
  | 'already_paid' | 'not_refundable' | 'not_cancelable' | 'not_found' | 'unknown'

/** Thrown by adapters. `retriable` = safe to fail over to another provider. */
export class ProviderError extends Error {
  public code: FailureCode
  constructor(
    public provider: string,
    message: string,
    public retriable = false,
    public status?: number,
    public body?: unknown,
    code?: FailureCode,
  ) {
    super(message)
    this.code = code ?? classify(status, message, retriable)
  }
}

const PATTERNS: [RegExp, FailureCode][] = [
  [/insufficient|saldo insuficiente|sem saldo/i, 'insufficient_funds'],
  [/expired card|cart[aã]o (vencido|expirado)|expiration/i, 'card_expired'],
  [/fraud|risco|risk|high_risk/i, 'fraud_suspected'],
  [/declin|recusad|not authorized|n[aã]o autorizad|rejected|cc_rejected/i, 'card_declined'],
  [/invalid (card|number)|card number|cart[aã]o inv[aá]lido|token.*(cart|card)/i, 'invalid_card'],
  [/cpf|cnpj|document|taxid|tax_id|identification/i, 'invalid_document'],
  [/already paid|j[aá] (foi )?pag|j[aá] recebid|CONCLUIDA|succeeded/i, 'already_paid'],
  [/not found|n[aã]o encontrad/i, 'not_found'],
]

function classify(status: number | undefined, message: string, retriable: boolean): FailureCode {
  if (status === 401 || status === 403) return 'invalid_credentials'
  if (status === 429) return 'rate_limited'
  if (/timeout|timed out|aborted/i.test(message)) return 'timeout'
  if (retriable || (status && status >= 500)) return 'provider_unavailable'
  for (const [re, code] of PATTERNS) if (re.test(message)) return code
  if (status === 400 || status === 422) return 'invalid_data'
  return 'unknown'
}

/** Plain Portuguese for each code, saying what to do. The provider's own text goes along as detail. */
export const FAILURE_MESSAGE: Record<FailureCode, string> = {
  card_declined: 'O banco recusou o cartão. Peça outro cartão ou outra forma de pagamento.',
  insufficient_funds: 'O cartão não tem limite para esse valor. Peça outro cartão ou Pix.',
  card_expired: 'O cartão está vencido. Peça outro cartão.',
  invalid_card: 'Os dados do cartão não conferem. Gere o token de novo no formulário de cartão.',
  fraud_suspected: 'A venda foi barrada pela análise de risco. Confirme os dados com o cliente ou peça Pix.',
  invalid_document: 'O CPF ou CNPJ do cliente não é válido. Confira os números.',
  missing_document: 'Essa conta precisa do CPF ou CNPJ do cliente.',
  missing_email: 'Essa conta precisa do e-mail do cliente.',
  missing_phone: 'Essa conta precisa do celular do cliente com DDD.',
  invalid_data: 'A conta recusou os dados da cobrança. Confira os campos do cliente.',
  invalid_credentials: 'As chaves dessa conta não funcionam mais. Atualize em Contas conectadas.',
  account_not_enabled: 'Esse recurso não está liberado na sua conta. Peça a liberação para a empresa da conta.',
  provider_unavailable: 'A conta está fora do ar agora. Tente de novo em instantes.',
  rate_limited: 'A conta recebeu pedidos demais. Tente de novo em alguns segundos.',
  timeout: 'A conta demorou demais para responder. Tente de novo.',
  already_paid: 'Essa cobrança já foi paga.',
  not_refundable: 'Essa conta não deixa devolver esse pagamento por aqui. Devolva pelo painel dela.',
  not_cancelable: 'Essa conta não deixa cancelar essa cobrança por aqui. Cancele pelo painel dela ou espere vencer.',
  not_found: 'A conta não encontrou essa cobrança.',
  unknown: 'A conta recusou o pedido.',
}

/** Message for people: our explanation, plus the provider's text when it adds something. */
export function describeError(e: ProviderError, providerName: string) {
  const base = FAILURE_MESSAGE[e.code]
  const detail = e.message && !/^HTTP \d+$/.test(e.message) && !base.includes(e.message) ? ` (${providerName}: ${e.message})` : ''
  return `${base}${detail}`
}

/** What goes to the logs for an error: never the provider's raw body, which can carry customer data */
export const logLine = (e: unknown) => (e instanceof ProviderError ? `${e.provider} ${e.status ?? '-'} [${e.code}] ${e.message}` : e)

/** Values a request carries that must never show up in an error: keys in headers, client_secret in the body */
function secretsOf(init: RequestInit): string[] {
  const out: string[] = []
  for (const [k, v] of Object.entries((init.headers ?? {}) as Record<string, string>)) {
    if (/authorization|token|secret|key/i.test(k) && typeof v === 'string') out.push(v, v.replace(/^(Bearer|Basic)\s+/i, ''))
  }
  if (typeof init.body === 'string') {
    let fields: [string, unknown][]
    try { fields = Object.entries(JSON.parse(init.body) ?? {}) } catch { fields = [...new URLSearchParams(init.body)] }
    for (const [k, v] of fields) if (/secret|token|password|key/i.test(k) && typeof v === 'string') out.push(v)
  }
  return out.filter((v) => v.length >= 8)
}

const redact = (text: string, secrets: string[]) => secrets.reduce((t, v) => t.split(v).join('[redacted]'), text)

export async function http(provider: string, url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 15_000)
  let res: Response
  try {
    res = await fetch(url, { ...init, signal: ctrl.signal })
  } catch (e) {
    const timeout = (e as Error).name === 'AbortError'
    throw new ProviderError(provider, timeout ? 'timeout' : `network error: ${(e as Error).message}`, true, undefined, undefined, timeout ? 'timeout' : 'provider_unavailable')
  } finally {
    clearTimeout(t)
  }
  const text = await res.text()
  let body: any = text
  try { body = text ? JSON.parse(text) : null } catch { /* keep text */ }
  if (!res.ok) {
    // the message reaches the merchant (dashboard, API details) and the logs: a provider that echoes the key must not leak it
    const secrets = secretsOf(init)
    const msg = redact(extractMessage(body) ?? `HTTP ${res.status}`, secrets)
    if (secrets.length && body && text.length && secrets.some((v) => text.includes(v))) body = JSON.parse(redact(JSON.stringify(body), secrets))
    // 5xx / 429 / timeouts are infrastructure problems, and 401/403 means this account's keys are broken:
    // in all of these another account may succeed. 4xx about the data would fail anywhere.
    const retriable = res.status >= 500 || res.status === 429 || res.status === 401 || res.status === 403 || res.status === 408
    throw new ProviderError(provider, msg, retriable, res.status, body)
  }
  return body
}

function extractMessage(body: any): string | undefined {
  if (!body || typeof body !== 'object') return typeof body === 'string' && body ? body.slice(0, 300) : undefined
  // Laravel-style validation (Appmax): { errors: { message: { field: ["..."] } } }
  const nested = body.errors && !Array.isArray(body.errors) ? Object.values(body.errors.message ?? body.errors).flat()[0] : undefined
  return (
    body.error?.message ?? body.errors?.[0]?.description ?? body.errors?.[0]?.message ?? (typeof nested === 'string' ? nested : undefined) ??
    body.error_description ?? body.cause?.[0]?.description ?? body.mensagem ?? body.message ?? (typeof body.error === 'string' ? body.error : undefined)
  )
}

export const toReais = (cents: number) => (cents / 100).toFixed(2)
export const toCents = (v: number | string) => Math.round(Number(v) * 100)
export const digits = (s?: string | null) => (s ?? '').replace(/\D/g, '')
/** Metadata as key/value pairs for accounts that take a list (Efí infoAdicionais, Woovi additionalInfo), within their limits */
export const metaPairs = (m: Record<string, string> | undefined, max: number, keyLen: number, valueLen: number) =>
  Object.entries(m ?? {}).slice(0, max).map(([k, v]) => [k.slice(0, keyLen), v.slice(0, valueLen)] as const)
