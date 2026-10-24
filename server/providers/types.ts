import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { proxyFetch, VaultError } from '../lib/vault.js'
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
  /** Buyer's IP. Falls back to the IP that called the SuyPay API (Asaas, Appmax and Mercado Pago use it against fraud). */
  ip?: string | null
}

/**
 * A card saved in SuyPay's vault. The card fields are vault expressions, not data: the request carrying them must go
 * through `http(..., { vault })`, where the vault proxy fills them in on the way to the account.
 */
export interface VaultCard {
  number: string
  /** Two digits */
  expMonth: string
  /** Four digits */
  expYear: string
  /** Two digits, for accounts that want "28" */
  expYear2: string
  /** Null once the vault dropped it (an hour after the buyer typed it) */
  cvc: string | null
  holderName: string
  /** Vault spelling: visa, mastercard, american-express, elo, hipercard, diners-club... */
  brand: string | null
  last4: string
}

export interface CardInput {
  /** Token produced by the provider's client-side SDK (MP card token, Stripe pm_, Efí payment_token, Asaas creditCardToken) */
  token?: string
  /** A card from SuyPay's vault (card_...), usable on any account with `capabilities.vaultCard` */
  vault?: VaultCard
  /** What this account handed back before to charge the same card again (`ProviderPayment.savedCard`) */
  saved?: string
  /** "customer": the buyer is paying now · "merchant": a cycle charged without the buyer (recurring) */
  initiator?: 'customer' | 'merchant'
  /** Part of a recurrence (SuyPay subscription): the first charge and the cycles are flagged as such to the brands */
  recurring?: boolean
  installments?: number
  holder_name?: string
  /** Card brand / payment_method_id when the provider requires it (Mercado Pago: "visa", "master"...) */
  brand?: string
}

export interface CreateInput {
  /** SuyPay payment id — sent to providers as external reference */
  reference: string
  method: Method
  amount: number // cents
  currency: string
  description?: string | null
  customer: Customer
  card?: CardInput
  expires_in_minutes?: number
  /** ISO date for a Pix charge with due date (COBV), instead of an immediate charge (COB). */
  pix_due_date?: string
  notificationUrl: string
  idempotencyKey: string
  returnUrl: string
  remoteIp?: string
  /** The merchant's own key/values, copied to the account when it has a place for them */
  metadata?: Record<string, string>
  /**
   * The buyer's device, for the accounts' own anti-fraud: the browser, a session id of this checkout and the device
   * ids collected by each account's fingerprint script (Mercado Pago's MP_DEVICE_SESSION_ID). Banks and gateways
   * weigh these when they approve a card; sending them raises approval and lowers chargebacks.
   */
  device?: DeviceInfo
  /** Where the sale came from (utm_*, src, sck, click ids), for accounts that keep it */
  tracking?: Tracking
  /**
   * Parts of the sale that go to subaccounts, in cents of the gross amount. The rest, fees included, stays with
   * the main account, which is also the one answering for refunds and chargebacks.
   */
  splits?: SplitPart[]
}

export interface DeviceInfo {
  userAgent?: string | null
  /** One id per checkout visit (SuyPay's own), for accounts that take a session id (Pagar.me session_id) */
  sessionId?: string | null
  /** Device ids from the accounts' scripts, by provider id */
  fingerprints?: Partial<Record<string, string>>
}

export const TRACKING_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck', 'fbclid', 'gclid', 'ttclid', 'fbp', 'fbc', 'ttp'] as const
export type Tracking = Partial<Record<(typeof TRACKING_KEYS)[number], string>>

export interface SplitPart {
  /** What the provider calls the receiver in a split: recipient id (Pagar.me), walletId (Asaas), Pix key (Woovi) */
  splitRef: string
  amount: number
}

export type NextAction =
  | { type: 'pix_qr'; qr_code: string; qr_code_base64?: string | null; expires_at?: string | null; due_date?: string | null }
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
  /**
   * After a vault card is approved: what this account keeps to charge it again without the CVC (Asaas
   * creditCardToken, Appmax token, Mercado Pago customer card). SuyPay stores it encrypted, per card and account.
   */
  savedCard?: string | null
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
  webhookSecret: string // per-account secret SuyPay generated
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

/** The proofs of a contested sale one by one (services/evidence.ts), for the accounts that keep them in their own fields */
export interface DisputeDetails {
  customerName?: string
  customerEmail?: string
  customerIp?: string
  productDescription?: string
  trackingNumber?: string
  carrier?: string
  deliveredAt?: string
  serviceDate?: string
  accessLog?: string
  customerCommunication?: string
  receiptCode?: string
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

export type PayoutStatus = 'pending' | 'processing' | 'paid' | 'failed' | 'canceled'
export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random'

/**
 * Where a payout goes. "account": the bank account or Pix key the merchant registered inside the provider's own
 * dashboard (the provider decides the destination, nothing to tamper with). "pix_key": a key saved in SuyPay.
 */
export type PayoutDestination =
  | { type: 'account' }
  | { type: 'pix_key'; keyType: PixKeyType; key: string; holderName?: string | null; holderDocument?: string | null }

export interface PayoutInput {
  /** SuyPay payout id, sent as the provider's external reference */
  reference: string
  /** Cents asked to the provider. Whether its fee comes on top or out of it is the adapter's `feeMode`. */
  amount: number
  destination: PayoutDestination
  description?: string | null
  /** Stable for this payout: a retry after a timeout must return the same transfer, never a second one */
  idempotencyKey: string
  notificationUrl: string
}

export interface ProviderPayout {
  providerPayoutId: string
  status: PayoutStatus
  fee?: number | null
  /** Why it failed, in the provider's words */
  failureReason?: string | null
  paidAt?: string | null
  endToEndId?: string | null
  raw?: unknown
}

export interface ProviderBalance {
  /** What can leave the account now, in cents */
  available: number
  /** Sales still settling */
  pending?: number | null
  /** Held by disputes or the provider */
  blocked?: number | null
}

export interface PayoutAdapter {
  destinations: PayoutDestination['type'][]
  /** Smallest amount the provider accepts, in cents */
  minAmount?: number
  /** "added": the provider's fee is charged on top of `amount` · "included": it comes out of `amount` */
  feeMode: 'added' | 'included'
  /** The same idempotency key returns the same transfer. Only then can a payout left uncertain by a timeout be asked again. */
  idempotent?: boolean
  create(ctx: ProviderContext, input: PayoutInput): Promise<ProviderPayout>
  retrieve(ctx: ProviderContext, providerPayoutId: string): Promise<ProviderPayout>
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
  /** A payout (saque/transferência) changed. Always fetched from the provider API, never taken from the body alone. */
  payout?: ProviderPayout
  /** A subaccount changed (approval, block). Only the id: SuyPay reads the state back from the API. */
  subaccount?: { providerSubaccountId: string }
  raw: unknown
}

export type SubaccountStatus = 'pending' | 'active' | 'refused' | 'blocked' | 'inactive'
export type SubaccountType = 'individual' | 'company'

/** Data a subaccount may need, so the dashboard asks only what the provider wants */
export type SubaccountField =
  | 'email' | 'phone' | 'birthdate' | 'mother_name' | 'occupation' | 'monthly_income' | 'address' | 'zip' | 'bank_account' | 'pix_key'
  | 'trading_name' | 'company_type' | 'founding_date' | 'annual_revenue' | 'partner'

export interface SubaccountPerson {
  name: string
  email?: string | null
  document: string // digits
  phone?: string | null
  birthdate?: string | null // YYYY-MM-DD
  motherName?: string | null
  occupation?: string | null
  /** cents */
  monthlyIncome?: number | null
}

export interface SubaccountInput extends SubaccountPerson {
  /** SuyPay subaccount id, sent as the provider's external code */
  reference: string
  type: SubaccountType
  address?: Customer['address']
  bankAccount?: {
    holderName: string; holderDocument: string; bank: string; branch: string; branchDigit?: string | null
    account: string; accountDigit: string; type: 'checking' | 'savings'
  } | null
  pixKey?: { keyType: PixKeyType; key: string } | null
  company?: { tradingName?: string | null; companyType?: string | null; foundingDate?: string | null; annualRevenue?: number | null } | null
  /** The legal representative of a company (Pagar.me asks for one) */
  partner?: SubaccountPerson | null
  /** How often the provider sends the subaccount's balance to its bank account by itself */
  transferInterval?: 'daily' | 'weekly' | 'monthly' | null
}

export interface ProviderSubaccount {
  providerSubaccountId: string
  /** What a split points to: may differ from the id (Asaas walletId) */
  splitRef: string
  status: SubaccountStatus
  /** The provider's own words about the status, when it says more than the status */
  statusDetail?: string | null
  /** A secret the provider shows only once (Asaas gives each subaccount its own API key). Stored encrypted. */
  credentials?: Record<string, string>
  /** Safe to show: masked bank account, account number at the provider, login e-mail */
  details?: Record<string, unknown>
  raw?: unknown
}

/** A subaccount as SuyPay stored it, handed back to the adapter */
export interface SubaccountRef {
  providerSubaccountId: string
  splitRef: string
  credentials: Record<string, string>
}

export interface SubaccountAdapter {
  /** Who can be a subaccount by API; both when absent */
  types?: SubaccountType[]
  /** Fields required besides name and CPF/CNPJ, per type of person */
  requires: Record<SubaccountType, SubaccountField[]>
  /** Where the subaccount's money ends up: its bank account, its Pix key, or an account it gets at the provider */
  receives: 'bank_account' | 'pix_key' | 'provider_account'
  create(ctx: ProviderContext, input: SubaccountInput): Promise<ProviderSubaccount>
  retrieve(ctx: ProviderContext, sub: SubaccountRef): Promise<ProviderSubaccount>
  /** A page where the subaccount's owner sends documents or proves identity (KYC) */
  onboardingLink?(ctx: ProviderContext, sub: SubaccountRef): Promise<{ url: string; expiresAt?: string | null; qrCodeBase64?: string | null }>
  balance?(ctx: ProviderContext, sub: SubaccountRef): Promise<ProviderBalance>
  /** Send the subaccount's balance to its own registered bank account or Pix key (never anywhere else) */
  withdraw?: {
    /** The provider only withdraws everything at once (amount is ignored) */
    fullBalanceOnly?: boolean
    minAmount?: number
    feeMode: 'added' | 'included'
    create(ctx: ProviderContext, sub: SubaccountRef, input: { reference: string; amount: number; idempotencyKey: string }): Promise<ProviderPayout>
    /** Absent when the provider has no way to read a withdrawal back */
    retrieve?(ctx: ProviderContext, sub: SubaccountRef, providerPayoutId: string): Promise<ProviderPayout>
  }
}

export interface SplitCapability {
  methods: Method[]
  /** Subaccounts per payment */
  maxParts: number
  /**
   * The provider can't divide a sale: it creates the whole charge inside one subaccount instead.
   * Then a payment names one subaccount and all of it goes there, fees paid by that subaccount.
   */
  whole?: boolean
  /**
   * A part may go to someone outside this account (another account at the same provider): what an OAuth app's fee
   * uses (services/appfees.ts). `label`/`hint` tell the developer what to paste; `pattern` checks it.
   */
  external?: { label: string; hint: string; pattern: RegExp }
}

export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'semiannually' | 'annually'

export interface AuthorizationInput {
  /** SuyPay subscription id */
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

export interface EvidenceRules {
  /** Proof links: some providers need them (Woovi), some refuse any link in the text */
  links: 'required' | 'optional' | 'none'
  minText?: number
  maxText?: number
}

/** What an account can do beyond the basics — shown in the dashboard and used to validate requests */
export interface Capabilities {
  /** The provider safely collects card details for a public SuyPay payment link. */
  publicCardCheckout?: boolean
  /**
   * Charges a card from SuyPay's vault (card_...), sent through the vault proxy. `cvcRequired`: the first charge on
   * this account needs the CVC (so within the hour after the buyer typed it); later ones use `savedCard`.
   */
  vaultCard?: { cvcRequired?: boolean; requires?: ('document' | 'email' | 'phone' | 'address')[] }
  pixAutomatic?: boolean
  /** The provider account can create Pix charges with due dates (COBV), in addition to immediate charges (COB). */
  pixDueDate?: boolean
  /**
   * Smallest charge the provider accepts, in cents, per payment method, from its documentation. An account can
   * replace it (fees[method].minimum_amount) when its contract says otherwise; routing also adds the fee floor.
   */
  minimumAmount?: Partial<Record<Method, number>>
  /** Smallest card installment, in cents: a charge in N installments needs at least N times this. */
  minimumInstallment?: number
  /** Extra customer fields required only when creating a Pix charge with a due date. */
  pixDueDateRequires?: ('document' | 'email' | 'phone' | 'address')[]
  /** Test-mode confirmation is implemented for due-date Pix charges. */
  simulatePixDueDate?: boolean
  /** Pix Automático is always available on this provider, without account-level activation. */
  pixAutomaticAlways?: boolean
  /** Extra customer fields needed when creating a Pix Automático authorization. */
  pixAutomaticRequires?: ('document' | 'email' | 'phone' | 'address')[]
  /** SuyPay hears about MED/chargebacks from this provider (webhook) and lists them in Contestações */
  disputes?: boolean
  /** The provider takes a defense through the API, and what it accepts */
  disputeEvidence?: EvidenceRules
  /**
   * How MED and chargebacks work on a provider that doesn't report them to SuyPay: who handles them and where the
   * merchant answers. Shown in Contas conectadas and Contestações, so nobody waits for an alert that never comes.
   */
  disputesNote?: string
  refundBoleto?: boolean
  partialRefund?: boolean
  /** The account has its own page for Pix/boleto charges, which the merchant customizes there */
  hostedCheckout?: boolean
  maxInstallments?: number
  /** Fields the provider needs that SuyPay treats as optional */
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
  /** The company in SuyPay's card vault: a request with vault card expressions goes through the vault as it */
  vaultMerchant?: string
}

export interface ProviderAdapter {
  id: string
  name: string
  methods: Method[]
  /** Only show the provider in environments with a documented, separate API. */
  environments?: Environment[]
  credentialFields: CredentialField[]
  /** Default fees (pct as %, fixed in cents) — merchants override per account */
  defaultFees: Partial<Record<Method, { pct: number; fixed: number; min?: number; max?: number; with_due?: { pct: number; fixed: number; min?: number; max?: number }; free_monthly?: number }>>
  /** Read the authenticated account's contractual fees when the provider exposes them. Never guesses from transaction history. */
  fetchFees?(ctx: ProviderContext): Promise<{ fees: Partial<Record<Method, { pct: number; fixed: number; min?: number; max?: number; installments?: Record<string, { pct: number; fixed: number; min?: number; max?: number }> }>>; notes: string[] }>
  capabilities?: Capabilities
  pixAutomatic?: PixAutomaticAdapter
  /** Money out of the account: saques to the merchant's own account and Pix transfers. Absent when the API has none. */
  payouts?: PayoutAdapter
  /** Balance of the connected account, when the API exposes it */
  balance?(ctx: ProviderContext): Promise<ProviderBalance>
  /** Subaccounts (recebedores, subcontas) the merchant creates under this account for sellers, partners, branches */
  subaccounts?: SubaccountAdapter
  /** The account divides a payment between itself and its subaccounts when the payment is made */
  split?: SplitCapability
  /**
   * MED/chargebacks opened in a period, for providers that report them only on request (Efí): SuyPay asks every day
   * and when someone opens Contestações. Providers with webhooks may have it too, as a safety net.
   */
  listDisputes?(ctx: ProviderContext, since: Date, until: Date): Promise<(ProviderDispute & { endToEndId?: string | null })[]>
  /** Send a defense for a dispute (text + public document URLs; details: each proof alone, for accounts with fields) */
  submitDisputeEvidence?(ctx: ProviderContext, providerDisputeId: string, evidence: { text: string; urls: string[]; details?: DisputeDetails }): Promise<void>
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
  | 'invalid_document' | 'missing_document' | 'missing_email' | 'missing_phone' | 'invalid_data' | 'amount_too_small'
  | 'invalid_credentials' | 'account_not_enabled' | 'provider_unavailable' | 'rate_limited' | 'timeout'
  | 'already_paid' | 'not_refundable' | 'not_cancelable' | 'not_found'
  | 'insufficient_balance' | 'invalid_pix_key' | 'payout_blocked' | 'limit_exceeded' | 'missing_scope' | 'risk_blocked' | 'charge_unconfirmed' | 'unknown'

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
  [/valor.{0,80}(?:n[aã]o pode ser menor|abaixo do m[ií]nimo)|(?:minimum|minimal).{0,30}(?:amount|charge|payment|valor)|amount.{0,40}(?:below|less than).{0,20}(?:minimum|min)/i, 'amount_too_small'],
  // the account's own balance (payouts, refunds) before the buyer's card limit
  [/saldo_insuficiente|insufficient_available_balance|insufficient balance|saldo dispon[ií]vel insuficiente|balance_insufficient/i, 'insufficient_balance'],
  [/chave.{0,20}(inv[aá]lid|n[aã]o (encontrad|confere))|invalid.{0,10}pix.?key|tipo_chave|chave_nao_confere|key_type|pix_key/i, 'invalid_pix_key'],
  [/saque.{0,20}bloquead|withdrawals?.?frozen|conta_bloqueada|recurso_desligado|kyc|withdraw(al)?s? (are )?(blocked|disabled)|transfers?.?frozen/i, 'payout_blocked'],
  [/limite_(diario|mensal|por_transacao)|limit exceeded|limite (di[aá]rio|mensal) /i, 'limit_exceeded'],
  [/sem_escopo|insufficient_scope|missing scope|permiss[aã]o insuficiente/i, 'missing_scope'],
  [/insufficient|saldo insuficiente|sem saldo/i, 'insufficient_funds'],
  [/expired card|cart[aã]o (vencido|expirado)|expiration/i, 'card_expired'],
  [/fraud|risco|risk|high_risk/i, 'fraud_suspected'],
  [/declin|recusad|not authorized|n[aã]o autorizad|rejected|cc_rejected/i, 'card_declined'],
  // a card copy the account no longer knows (Asaas "CreditCardToken não encontrado") is about the card, not the charge
  [/invalid (card|number)|card number|cart[aã]o inv[aá]lido|token.*(cart|card)|(card|cart[aã]o).?token|credit.?card.{0,20}(not found|n[aã]o encontrad)/i, 'invalid_card'],
  [/cpf|cnpj|document|taxid|tax_id|identification/i, 'invalid_document'],
  [/already paid|j[aá] (foi )?pag|j[aá] recebid|CONCLUIDA|succeeded/i, 'already_paid'],
  [/not found|n[aã]o encontrad/i, 'not_found'],
]

function classify(status: number | undefined, message: string, retriable: boolean): FailureCode {
  if (status === 403 && /sem_escopo|insufficient_scope|missing.?scope|permiss[aã]o insuficiente/i.test(message)) return 'missing_scope'
  if (status === 403 && /kyc|recurso_desligado|operation_not_allowed|frozen|bloquead/i.test(message)) return 'payout_blocked'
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
  amount_too_small: 'O valor está abaixo do mínimo aceito por esta conta. Aumente o valor ou escolha uma conta compatível.',
  invalid_credentials: 'As chaves dessa conta não funcionam mais. Atualize em Contas conectadas.',
  account_not_enabled: 'Esse recurso não está liberado na sua conta. Peça a liberação para a empresa da conta.',
  provider_unavailable: 'A conta está fora do ar agora. Tente de novo em instantes.',
  rate_limited: 'A conta recebeu pedidos demais. Tente de novo em alguns segundos.',
  timeout: 'A conta demorou demais para responder. Tente de novo.',
  already_paid: 'Essa cobrança já foi paga.',
  not_refundable: 'Essa conta não deixa devolver esse pagamento por aqui. Devolva pelo painel dela.',
  not_cancelable: 'Essa conta não deixa cancelar essa cobrança por aqui. Cancele pelo painel dela ou espere vencer.',
  not_found: 'A conta não encontrou essa cobrança.',
  insufficient_balance: 'A conta não tem saldo disponível para isso. Confira o saldo e o que está retido por contestações.',
  invalid_pix_key: 'A chave Pix não confere com o tipo informado. Confira a chave e o tipo (CPF, CNPJ, e-mail, celular ou aleatória).',
  payout_blocked: 'Os saques estão bloqueados nessa conta. Confira a verificação (KYC) e os bloqueios no painel dela.',
  limit_exceeded: 'O valor passa do limite de saque da conta. Tente um valor menor ou peça aumento do limite.',
  missing_scope: 'A chave dessa conta não tem permissão para isso. Crie uma chave com a permissão de saque/transferência e atualize em Contas conectadas.',
  risk_blocked: 'A SuyPay barrou a venda pelas regras de Proteção da empresa. O motivo está na cobrança; ajuste em Proteção se foi engano.',
  charge_unconfirmed: 'O gateway pode ter criado a cobrança, mas não confirmou o estado. Verifique no painel da conta antes de tentar novamente.',
  unknown: 'A conta recusou o pedido.',
}

/**
 * What the buyer reads on the payment page after a failed attempt: what to do, without the account's name, the
 * internal reason or anything that helps someone testing stolen cards (a decline never says which check failed).
 */
export const CUSTOMER_MESSAGE: Record<FailureCode, string> = {
  card_declined: 'O banco não aprovou o cartão. Tente outro cartão ou pague com Pix.',
  insufficient_funds: 'O cartão não tem limite para esse valor. Tente outro cartão ou pague com Pix.',
  card_expired: 'O cartão está vencido. Use outro cartão.',
  invalid_card: 'Os dados do cartão não conferem. Digite o cartão de novo, com atenção ao número, à validade e ao CVV.',
  fraud_suspected: 'O banco não aprovou o cartão por segurança. Tente outro cartão ou pague com Pix.',
  invalid_document: 'O CPF ou CNPJ não foi aceito. Confira os números e tente de novo.',
  missing_document: 'Falta o CPF ou CNPJ para esta forma de pagamento.',
  missing_email: 'Falta o e-mail para esta forma de pagamento.',
  missing_phone: 'Falta o celular com DDD para esta forma de pagamento.',
  invalid_data: 'Algum dado não foi aceito. Confira e tente de novo, ou escolha outra forma.',
  amount_too_small: 'O valor desta cobrança está abaixo do mínimo aceito para essa forma. Peça um novo link com valor maior ou escolha outra forma.',
  invalid_credentials: 'Esta forma de pagamento está indisponível agora. Escolha outra.',
  account_not_enabled: 'Esta forma de pagamento está indisponível agora. Escolha outra.',
  provider_unavailable: 'O sistema de pagamento está instável agora. Tente de novo em instantes ou escolha outra forma.',
  rate_limited: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.',
  timeout: 'O pagamento demorou para responder. Tente de novo em instantes.',
  already_paid: 'Esta cobrança já foi paga.',
  not_refundable: 'Não foi possível concluir.', not_cancelable: 'Não foi possível concluir.', not_found: 'Não foi possível concluir. Tente de novo.',
  insufficient_balance: 'Não foi possível concluir.', invalid_pix_key: 'Não foi possível concluir.', payout_blocked: 'Não foi possível concluir.',
  limit_exceeded: 'Não foi possível concluir.', missing_scope: 'Esta forma de pagamento está indisponível agora. Escolha outra.',
  risk_blocked: 'Não foi possível concluir este pagamento. Fale com quem enviou o link.',
  charge_unconfirmed: 'Não foi possível confirmar a cobrança. Fale com quem enviou o link antes de tentar novamente.',
  unknown: 'Não foi possível concluir. Tente de novo ou escolha outra forma.',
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

/** Card numbers an account may echo back in an error: never kept in a message, a log or the stored body */
const redactPan = (text: string) => text.replace(/\b(?:\d[ -]?){12,18}\d\b/g, '[cartão]')

/**
 * Call an account. With `vault`, the request goes through the card vault proxy of that environment, which fills
 * in the card expressions of a `VaultCard` (see lib/vault.ts); the answer comes back untouched.
 */
export async function http(provider: string, url: string, init: RequestInit & { timeoutMs?: number; vault?: ProviderContext } = {}) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 15_000)
  let res: Response
  try {
    const { vault, timeoutMs: _t, ...rest } = init
    res = vault ? await proxyFetch(vault.environment, url, { ...rest, vaultMerchant: vault.vaultMerchant }) : await fetch(url, { ...rest, signal: ctrl.signal })
  } catch (e) {
    // the vault itself refused (CVC already gone, card deleted) or is down, before anything reached the account
    if (e instanceof VaultError) {
      const down = e.status >= 500
      throw new ProviderError(provider, `cofre de cartões: ${e.message}`, down, e.status, undefined, down ? 'provider_unavailable' : 'invalid_card')
    }
    const timeout = (e as Error).name === 'AbortError'
    throw new ProviderError(provider, timeout ? 'timeout' : `network error: ${(e as Error).message}`, true, undefined, undefined, timeout ? 'timeout' : 'provider_unavailable')
  } finally {
    clearTimeout(t)
  }
  let text = await res.text()
  // the vault already blanks card numbers in what comes back; this is a second net
  if (init.vault) text = redactPan(text)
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
    // the provider's stable error code ("saldo_insuficiente", "kyc_required"...) says more than its message
    const code = extractCode(body)
    const failure = classify(res.status, code ? `${msg} ${code}` : msg, retriable)
    // A minimum amount belongs to this account, not to the buyer's data. Another routed account may accept it.
    throw new ProviderError(provider, msg, retriable || failure === 'amount_too_small', res.status, body, failure)
  }
  return body
}

function extractCode(body: any): string | undefined {
  if (!body || typeof body !== 'object') return undefined
  const code = body.erro?.codigo ?? body.error?.code ?? (typeof body.error === 'string' ? body.error : undefined) ?? body.code
  return typeof code === 'string' ? code : undefined
}

function extractMessage(body: any): string | undefined {
  if (!body || typeof body !== 'object') return typeof body === 'string' && body ? body.slice(0, 300) : undefined
  // Laravel-style validation (Appmax): { errors: { message: { field: ["..."] } } }
  const nested = body.errors && !Array.isArray(body.errors) ? Object.values(body.errors.message ?? body.errors).flat()[0] : undefined
  return (
    body.error?.message ?? body.erro?.mensagem ?? body.errors?.[0]?.description ?? body.errors?.[0]?.message ?? (typeof nested === 'string' ? nested : undefined) ??
    body.error_description ?? body.cause?.[0]?.description ?? body.mensagem ?? body.message ?? (typeof body.error === 'string' ? body.error : undefined)
  )
}

export const toReais = (cents: number) => (cents / 100).toFixed(2)
export const toCents = (v: number | string) => Math.round(Number(v) * 100)
export const digits = (s?: string | null) => (s ?? '').replace(/\D/g, '')
/** Metadata as key/value pairs for accounts that take a list (Efí infoAdicionais, Woovi additionalInfo), within their limits */
export const metaPairs = (m: Record<string, string> | undefined, max: number, keyLen: number, valueLen: number) =>
  Object.entries(m ?? {}).slice(0, max).map(([k, v]) => [k.slice(0, keyLen), v.slice(0, valueLen)] as const)

/** Pix "copia e cola" anywhere in a provider answer, for APIs that don't document the field name */
export function findPixCode(obj: unknown, depth = 0): string | null {
  if (typeof obj === 'string') return /^000201/.test(obj) && /br\.gov\.bcb\.pix/i.test(obj) ? obj : null
  if (!obj || typeof obj !== 'object' || depth > 4) return null
  for (const v of Object.values(obj)) { const found = findPixCode(v, depth + 1); if (found) return found }
  return null
}

/** A base64 QR image without the "data:image/png;base64," prefix (the payment page and the QR endpoint add it back) */
export const bareBase64 = (v: unknown) => (typeof v === 'string' && v ? v.replace(/^data:image\/[a-z]+;base64,/i, '') : null)

/** A UUID derived from any string, for APIs whose idempotency key must be a UUID: the same input always maps to the same key */
export function uuidFrom(input: string) {
  const h = createHash('sha256').update(input).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/** HMAC-SHA256 over "<timestamp>.<raw body>", the scheme most of the newer Brazilian gateways use, with a 5-minute window */
export function verifyTimestampedHmac(provider: string, secret: string, timestamp: string | undefined, signature: string | undefined, body: string) {
  const sig = (signature ?? '').replace(/^(sha256|v1)=/, '')
  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) throw new ProviderError(provider, 'stale or missing signature timestamp', false, 401)
  const expected = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')
  const a = Buffer.from(expected), b = Buffer.from(sig)
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ProviderError(provider, 'invalid webhook signature', false, 401)
}

/** SuyPay's Pix key type in the spelling each provider wants */
export const PIX_KEY_TYPES: PixKeyType[] = ['cpf', 'cnpj', 'email', 'phone', 'random']

/** Phone keys always go with +55: without it eleven digits can't be told apart from a CPF */
export const pixPhone = (key: string) => { const d = digits(key).replace(/^55(?=\d{10,11}$)/, ''); return `+55${d}` }
