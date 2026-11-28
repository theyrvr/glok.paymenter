import { z } from 'zod'
import { actorOf, type AuthCtx } from '../auth.js'
import { env } from '../env.js'
import { isValidDocument, isValidPhone } from '../lib/br.js'
import { safeEqual } from '../lib/crypto.js'
import { sql, num } from '../lib/db.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { maskKey, normalizeKey, pixKeySchema } from '../lib/pixkey.js'
import { walletCredentials, walletCredentialsOf, walletKycSnapshot } from '../lib/secrets.js'
import { aiReady, complete } from '../lib/ai.js'
import { describeError, digits, getProvider, http, ProviderError, toCents, toReais, type PixKeyType, type ProviderPayout } from '../providers/index.js'
import { applyProviderUpdate, contextFor, paymentWithCustomer } from './payments.js'
import { type Mode } from './routing.js'
import { walletBillingEntitled, walletBillingSnapshot, WALLET_MONTHLY_AMOUNT } from './wallet-billing.js'
import { isWalletRoute, walletRouteAccount, walletRoutingAccountSnapshot, type WalletRouteAccount } from './wallet-routes.js'
import { summarizeWalletAnticipationSimulation, walletAnticipationEligibilityError } from './wallet-anticipation-summary.js'
import { summarizeWalletWebhook, type WalletWebhookSummary } from './wallet-webhook-summary.js'
import { gatherEvidence, templateDefense } from './evidence.js'

const DEFAULT_DAILY_LIMIT = 500_000 // R$ 5.000,00
const DESTINATION_DELAY_MIN = 60

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a data no formato AAAA-MM-DD.')
const document = z.string().max(24).refine((value) => isValidDocument(value), 'Esse CPF ou CNPJ não é válido. Confira os números.')
const phone = z.string().max(24).refine((value) => isValidPhone(value), 'Escreva o celular com DDD, como (11) 91234-5678.')
const addressSchema = z.object({
  street: z.string().trim().min(2).max(160),
  number: z.string().trim().min(1).max(20),
  complement: z.string().trim().max(80).optional(),
  neighborhood: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().length(2).transform((value) => value.toUpperCase()),
  zip: z.string().min(8).max(12).refine((value) => digits(value).length === 8, 'Informe um CEP com 8 números.'),
})

/**
 * The fields are intentionally collected only for BaaS KYC and encrypted as
 * one immutable snapshot. The public response exposes a display name and a
 * document hint, never the actual document or API key.
 */
export const createWalletSchema = z.object({
  person_type: z.enum(['individual', 'company']),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email('Esse e-mail não parece certo.').max(254),
  document,
  phone,
  monthly_income: z.number().int().min(0).max(100_000_000_00),
  birth_date: date.optional(),
  company_type: z.string().trim().max(40).optional(),
  tax_regime: z.enum(['MEI', 'NATIONAL_SIMPLE', 'NORMAL_REGIME', 'UNKNOWN']).optional(),
  address: addressSchema,
}).superRefine((input, ctx) => {
  const doc = digits(input.document)
  if (input.person_type === 'individual' && doc.length !== 11) {
    ctx.addIssue({ code: 'custom', path: ['document'], message: 'Pessoa física usa CPF.' })
  }
  if (input.person_type === 'company' && doc.length !== 14) {
    ctx.addIssue({ code: 'custom', path: ['document'], message: 'Empresa usa CNPJ.' })
  }
  if (input.person_type === 'individual' && !input.birth_date) {
    ctx.addIssue({ code: 'custom', path: ['birth_date'], message: 'Informe a data de nascimento.' })
  }
  if (input.person_type === 'company' && !input.company_type) {
    ctx.addIssue({ code: 'custom', path: ['company_type'], message: 'Informe o tipo de empresa.' })
  }
})

export type CreateWalletInput = z.infer<typeof createWalletSchema>

export type WalletStatus = 'draft' | 'creating' | 'provisioning_uncertain' | 'pending_kyc' | 'under_review' | 'approved' | 'refused' | 'blocked' | 'closed'
export type KycStatus = 'not_started' | 'pending' | 'under_review' | 'approved' | 'refused' | 'expired'
export type WalletPayoutStatus = 'pending' | 'processing' | 'paid' | 'failed' | 'canceled'

type WalletRow = {
  id: string
  org_id: string
  mode: Mode
  provider: 'asaas'
  status: WalletStatus
  kyc_status: KycStatus
  provider_account_id: string | null
  provider_wallet_id: string | null
  credentials: string | null
  display_name: string
  person_type: 'individual' | 'company'
  document_hint: string
  details: Record<string, unknown>
  payout_settings: Record<string, unknown>
  available_balance: number | bigint | null
  blocked_balance: number | bigint | null
  balance_checked_at: Date | string | null
  blocked_at: Date | string | null
  blocked_reason: string | null
  created_by: string | null
  created_at: Date | string
  updated_at: Date | string
}

type WalletAsaas = {
  apiKey: string
  webhookToken: string
  expectedEmail: string
  environment: 'sandbox' | 'production'
  baasEnabled: boolean
  operationReady: boolean
  disclosureUrl: string | null
}

type WalletPayoutRow = {
  id: string
  wallet_id: string
  status: WalletPayoutStatus
  amount: number | bigint
  fee: number | bigint | null
  provider_transfer_id: string | null
  destination: Record<string, unknown>
  destination_id: string | null
  description: string | null
  idempotency_key: string | null
  requested_by: string
  uncertain: boolean
  failure_code: string | null
  failure_reason: string | null
  end_to_end_id: string | null
  receipt_url: string | null
  paid_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
}

type Transfer = {
  id: string
  status: WalletPayoutStatus
  fee: number | null
  failureReason: string | null
  paidAt: Date | null
  endToEndId: string | null
  receiptUrl: string | null
}

const asaasBase = (environment: WalletAsaas['environment']) =>
  environment === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3'

const modeForEnvironment = (environment: WalletAsaas['environment']): Mode =>
  environment === 'production' ? 'live' : 'test'

export function walletAsaas(): WalletAsaas | null {
  return env.WALLET_ASAAS
}

function safeString(value: unknown, max = 255) {
  return typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null
}

function providerRequest(config: WalletAsaas, apiKey: string, path: string, init: RequestInit = {}) {
  return http('asaas', `${asaasBase(config.environment)}${path}`, {
    ...init,
    headers: {
      access_token: apiKey,
      'Content-Type': 'application/json',
      'User-Agent': 'suypay-wallet/1.0',
      ...init.headers,
    },
  })
}

function configuredFor(mode: Mode) {
  const config = walletAsaas()
  if (!config) return { config: null, reasons: ['As credenciais isoladas da Carteira ainda não estão configuradas.'] }
  if (modeForEnvironment(config.environment) !== mode) {
    return {
      config,
      reasons: [`A configuração BaaS disponível é do modo ${config.environment === 'production' ? 'real' : 'de teste'}.`],
    }
  }
  const reasons: string[] = []
  if (!config.baasEnabled) reasons.push('A operação BaaS ainda não foi marcada como habilitada.')
  if (!config.operationReady) reasons.push('A homologação operacional da Carteira ainda não foi confirmada.')
  if (mode === 'live' && !config.disclosureUrl) reasons.push('Falta configurar a página pública com os avisos regulatórios da instituição prestadora.')
  return { config, reasons }
}

/**
 * Exposed to the dashboard as a safety/readiness report, without returning any
 * configuration values or whether an API key has a particular prefix.
 */
export function walletBaasReadiness(mode: Mode) {
  const { config, reasons } = configuredFor(mode)
  return {
    ready: !!config && reasons.length === 0,
    baas_configured: !!config,
    operation_ready: !!config?.operationReady && !!config?.baasEnabled,
    disclosure_url: config?.disclosureUrl ?? null,
    reasons,
  }
}

async function verifyParentAccount(config: WalletAsaas) {
  try {
    const account = await providerRequest(config, config.apiKey, '/myAccount/commercialInfo/') as { email?: unknown }
    if (safeString(account.email)?.toLowerCase() !== config.expectedEmail) {
      throw new ApiError(503, 'api_error', 'A configuração BaaS da Carteira não pôde ser validada. Nenhuma conta foi criada.')
    }
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof ProviderError) {
      throw new ApiError(503, 'api_error', 'Não foi possível validar a configuração BaaS da Carteira. Nenhuma conta foi criada.')
    }
    throw error
  }
}

async function assertProvisioningReady(orgId: string, mode: Mode) {
  const { config, reasons } = configuredFor(mode)
  if (!config || reasons.length) {
    throw new ApiError(503, 'api_error', reasons[0] ?? 'A Carteira ainda não está disponível para criação.')
  }
  if (!(await walletBillingEntitled(orgId))) {
    throw new ApiError(403, 'permission', 'Contrate a Carteira para abrir a conta. A assinatura mensal é de R$ 13,00.', { code: 'wallet_subscription_required' })
  }
  return config
}

function maskDocument(document: string) {
  const digitsOnly = digits(document)
  return digitsOnly.length === 14
    ? `**.${digitsOnly.slice(2, 5)}.${digitsOnly.slice(5, 8)}/${digitsOnly.slice(8, 12)}-**`
    : `***.${digitsOnly.slice(3, 6)}.${digitsOnly.slice(6, 9)}-**`
}

function accountStatus(general: unknown): { status: WalletStatus; kyc: KycStatus } {
  if (general === 'APPROVED') return { status: 'approved', kyc: 'approved' }
  if (general === 'REJECTED') return { status: 'refused', kyc: 'refused' }
  if (general === 'AWAITING_APPROVAL') return { status: 'under_review', kyc: 'under_review' }
  return { status: 'pending_kyc', kyc: 'pending' }
}

function serializeWallet(row: WalletRow, route: Awaited<ReturnType<typeof walletRoutingAccountSnapshot>>, held: number) {
  return {
    id: row.id,
    object: 'wallet',
    mode: row.mode,
    status: row.status,
    kyc_status: row.kyc_status,
    provider: 'asaas',
    display_name: row.display_name,
    person_type: row.person_type,
    document_hint: row.document_hint,
    details: row.details ?? {},
    balance: {
      available: num(row.available_balance),
      held,
      blocked: num(row.blocked_balance),
      checked_at: row.balance_checked_at,
    },
    routing: route,
    blocked_at: row.blocked_at,
    blocked_reason: row.blocked_reason,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function serializePayout(row: WalletPayoutRow) {
  return {
    id: row.id,
    object: 'wallet_payout',
    status: row.status,
    amount: num(row.amount),
    fee: num(row.fee),
    destination: row.destination,
    destination_id: row.destination_id,
    description: row.description,
    uncertain: row.uncertain,
    failure_code: row.failure_code,
    failure_reason: row.failure_reason,
    end_to_end_id: row.end_to_end_id,
    receipt_url: row.receipt_url,
    paid_at: row.paid_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function serializeDestination(row: any) {
  return {
    id: row.id,
    object: 'wallet_payout_destination',
    label: row.label,
    key_type: row.key_type,
    key: maskKey(row.key_type, row.pix_key),
    holder_name: row.holder_name,
    usable_at: row.usable_at,
    usable: new Date(row.usable_at).getTime() <= Date.now(),
    created_at: row.created_at,
  }
}

async function heldBalance(walletId: string) {
  const [row] = await sql`
    select coalesce(sum(case when action = 'blocked' then amount else -amount end), 0)::bigint as held
    from wallet_holds where wallet_id = ${walletId}`
  return Math.max(0, Number(row?.held ?? 0))
}

async function rowFor(orgId: string, mode: Mode) {
  const [row] = await sql<WalletRow[]>`select * from wallets where org_id = ${orgId} and mode = ${mode} limit 1`
  return row ?? null
}

async function rowById(walletId: string) {
  const [row] = await sql<WalletRow[]>`select * from wallets where id = ${walletId} limit 1`
  return row ?? null
}

async function audit(walletId: string, action: string, actor: string | null, detail: Record<string, unknown> = {}) {
  await sql`insert into wallet_audit_log ${sql({ id: id('waud'), wallet_id: walletId, action, actor, detail: sql.json(detail as any) })}`
}

async function walletKey(row: WalletRow, config: WalletAsaas) {
  const credentials = walletCredentialsOf(row)
  const apiKey = credentials.api_key
  if (!apiKey) throw new ApiError(409, 'conflict', 'A credencial desta Carteira não está disponível. A equipe da plataforma precisa conferir a criação da conta.')
  if (modeForEnvironment(config.environment) !== row.mode) {
    throw new ApiError(503, 'api_error', 'A configuração BaaS deste ambiente não corresponde a esta Carteira.')
  }
  return apiKey
}

async function walletRequest(row: WalletRow, path: string, init: RequestInit = {}) {
  const config = walletAsaas()
  if (!config) throw new ApiError(503, 'api_error', 'A operação BaaS da Carteira não está configurada agora.')
  return providerRequest(config, await walletKey(row, config), path, init)
}

const WEBHOOK_EVENTS = [
  'PAYMENT_CREATED', 'PAYMENT_UPDATED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_REFUNDED',
  'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE',
  'ACCOUNT_STATUS_BANK_ACCOUNT_INFO_APPROVED', 'ACCOUNT_STATUS_BANK_ACCOUNT_INFO_AWAITING_APPROVAL',
  'ACCOUNT_STATUS_BANK_ACCOUNT_INFO_PENDING', 'ACCOUNT_STATUS_BANK_ACCOUNT_INFO_REJECTED',
  'ACCOUNT_STATUS_COMMERCIAL_INFO_APPROVED', 'ACCOUNT_STATUS_COMMERCIAL_INFO_AWAITING_APPROVAL',
  'ACCOUNT_STATUS_COMMERCIAL_INFO_PENDING', 'ACCOUNT_STATUS_COMMERCIAL_INFO_REJECTED',
  'ACCOUNT_STATUS_DOCUMENT_APPROVED', 'ACCOUNT_STATUS_DOCUMENT_AWAITING_APPROVAL',
  'ACCOUNT_STATUS_DOCUMENT_PENDING', 'ACCOUNT_STATUS_DOCUMENT_REJECTED',
  'ACCOUNT_STATUS_GENERAL_APPROVAL_APPROVED', 'ACCOUNT_STATUS_GENERAL_APPROVAL_AWAITING_APPROVAL',
  'ACCOUNT_STATUS_GENERAL_APPROVAL_PENDING', 'ACCOUNT_STATUS_GENERAL_APPROVAL_REJECTED',
  'BALANCE_VALUE_BLOCKED', 'BALANCE_VALUE_UNBLOCKED',
  'TRANSFER_CREATED', 'TRANSFER_PENDING', 'TRANSFER_IN_BANK_PROCESSING', 'TRANSFER_BLOCKED',
  'TRANSFER_DONE', 'TRANSFER_FAILED', 'TRANSFER_CANCELLED',
]

function walletWebhookUrl() {
  return `${env.API_URL}/wallets/asaas`
}

export async function walletSnapshot(orgId: string, mode: Mode, includeCheckout = false) {
  const [billing, row, readiness] = await Promise.all([
    walletBillingSnapshot(orgId, includeCheckout),
    rowFor(orgId, mode),
    Promise.resolve(walletBaasReadiness(mode)),
  ])
  if (!row) return {
    ...billing,
    price: WALLET_MONTHLY_AMOUNT,
    readiness,
    wallet: null,
  }
  const [route, held] = await Promise.all([walletRoutingAccountSnapshot(orgId, mode), heldBalance(row.id)])
  return {
    ...billing,
    price: WALLET_MONTHLY_AMOUNT,
    readiness,
    wallet: serializeWallet(row, route, held),
  }
}

export async function createWallet(auth: AuthCtx, input: CreateWalletInput) {
  const config = await assertProvisioningReady(auth.orgId, auth.mode)
  const existing = await rowFor(auth.orgId, auth.mode)
  if (existing) {
    throw new ApiError(409, 'conflict',
      existing.status === 'provisioning_uncertain'
        ? 'A criação anterior precisa de conferência antes de tentar outra conta. Fale com o suporte.'
        : 'Esta empresa já tem uma Carteira neste modo.', { code: 'wallet_exists' })
  }
  await verifyParentAccount(config)

  const walletRef = { id: id('wal'), org_id: auth.orgId }
  const snapshotRef = { id: id('wkyc'), org_id: auth.orgId }
  const documentDigits = digits(input.document)
  const snapshot = {
    person_type: input.person_type,
    name: input.name,
    email: input.email,
    document: documentDigits,
    phone: input.phone,
    monthly_income: input.monthly_income,
    birth_date: input.birth_date ?? null,
    company_type: input.company_type ?? null,
    tax_regime: input.tax_regime ?? null,
    address: input.address,
  }
  const seed = {
    ...walletRef,
    mode: auth.mode,
    status: 'creating' as const,
    kyc_status: 'pending' as const,
    display_name: input.name,
    person_type: input.person_type,
    document_hint: maskDocument(documentDigits),
    details: {} as any,
    created_by: auth.userId ?? null,
  }
  try {
    await sql.begin(async (tx) => {
      await tx`insert into wallets ${tx(seed)}`
      await tx`insert into wallet_kyc_snapshots ${tx({
        ...snapshotRef,
        wallet_id: walletRef.id,
        version: 1,
        payload: walletKycSnapshot.seal(snapshotRef, snapshot),
        submitted_by: auth.userId ?? null,
      })}`
      await tx`insert into wallet_kyc_events ${tx({
        id: id('wkye'), wallet_id: walletRef.id, status: 'pending', source: 'customer',
        detail: tx.json({ version: 1 }),
      })}`
      await tx`insert into wallet_audit_log ${tx({
        id: id('waud'), wallet_id: walletRef.id, action: 'wallet.provisioning_started', actor: actorOf(auth),
        detail: tx.json({ mode: auth.mode, person_type: input.person_type }),
      })}`
    })
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new ApiError(409, 'conflict', 'Esta empresa já tem uma Carteira neste modo.', { code: 'wallet_exists' })
    }
    throw error
  }

  let remote: any
  try {
    remote = await providerRequest(config, config.apiKey, '/accounts', {
      method: 'POST',
      body: JSON.stringify({
        name: input.name,
        email: input.email,
        cpfCnpj: documentDigits,
        birthDate: input.person_type === 'individual' ? input.birth_date : undefined,
        companyType: input.person_type === 'company' ? input.company_type : undefined,
        taxRegime: input.person_type === 'company' ? input.tax_regime : undefined,
        mobilePhone: digits(input.phone).replace(/^55(?=\d{10,11}$)/, ''),
        incomeValue: Number(toReais(input.monthly_income)),
        address: input.address.street,
        addressNumber: input.address.number,
        complement: input.address.complement || undefined,
        province: input.address.neighborhood,
        postalCode: digits(input.address.zip),
        webhooks: [{
          name: 'SuyPay Carteira',
          url: walletWebhookUrl(),
          sendType: 'SEQUENTIALLY',
          interrupted: false,
          enabled: true,
          apiVersion: 3,
          authToken: config.webhookToken,
          events: WEBHOOK_EVENTS,
        }],
      }),
    })
  } catch (error) {
    const uncertain = error instanceof ProviderError && (error.retriable || error.status === undefined || error.status === 408 || (error.status ?? 0) >= 500)
    await sql`update wallets set status = ${uncertain ? 'provisioning_uncertain' : 'draft'}, updated_at = now() where id = ${walletRef.id}`
    await audit(walletRef.id, uncertain ? 'wallet.provisioning_uncertain' : 'wallet.provisioning_failed', actorOf(auth), {
      code: error instanceof ProviderError ? error.code : 'unknown',
    })
    if (uncertain) {
      throw new ApiError(503, 'provider_error', 'O Asaas não confirmou a criação. Para evitar duas contas, esta solicitação precisa ser conferida pela equipe antes de tentar outra.', { code: 'wallet_provisioning_uncertain' })
    }
    if (error instanceof ProviderError) {
      throw new ApiError(error.status === 401 || error.status === 403 ? 502 : 422, 'provider_error', `O Asaas recusou o cadastro da Carteira. ${error.message}`, { code: error.code })
    }
    throw error
  }

  const providerAccountId = safeString(remote?.id)
  const providerWalletId = safeString(remote?.walletId)
  const apiKey = safeString(remote?.apiKey) ?? safeString(remote?.accessToken?.apiKey)
  if (!providerAccountId || !providerWalletId || !apiKey) {
    await sql`update wallets set status = 'provisioning_uncertain', updated_at = now() where id = ${walletRef.id}`
    await audit(walletRef.id, 'wallet.provisioning_uncertain', actorOf(auth), { response_complete: false })
    throw new ApiError(503, 'api_error', 'O Asaas respondeu à criação sem todos os identificadores necessários. A solicitação foi retida para conferência, sem nova tentativa automática.')
  }

  const accountNumber = remote.accountNumber && typeof remote.accountNumber === 'object'
    ? `${remote.accountNumber.agency ?? ''} / ${remote.accountNumber.account ?? ''}${remote.accountNumber.accountDigit ? `-${remote.accountNumber.accountDigit}` : ''}`.trim()
    : null
  const route = {
    id: id('wra'),
    wallet_id: walletRef.id,
    org_id: auth.orgId,
    mode: auth.mode,
    provider: 'asaas',
    label: 'Carteira',
    enabled: false,
    priority: 90,
    methods: ['pix', 'card', 'boleto'],
    fees: {} as any,
  }
  const [saved] = await sql.begin(async (tx): Promise<WalletRow[]> => {
    await tx`insert into wallet_routing_accounts ${tx(route)}`
    await tx`insert into wallet_kyc_events ${tx({
      id: id('wkye'), wallet_id: walletRef.id, status: 'pending', source: 'provider',
      detail: tx.json({ account_created: true }),
    })}`
    await tx`insert into wallet_audit_log ${tx({
      id: id('waud'), wallet_id: walletRef.id, action: 'wallet.provisioned', actor: actorOf(auth),
      detail: tx.json({ route_id: route.id }),
    })}`
    return tx<WalletRow[]>`
      update wallets
      set status = 'pending_kyc', kyc_status = 'pending',
          provider_account_id = ${providerAccountId}, provider_wallet_id = ${providerWalletId},
          credentials = ${walletCredentials.seal(walletRef, { api_key: apiKey })},
          details = ${tx.json({ login_email: input.email, account_number: accountNumber })}, updated_at = now()
      where id = ${walletRef.id} returning *`
  })
  return serializeWallet(saved, await walletRoutingAccountSnapshot(auth.orgId, auth.mode), 0)
}

const FINAL_PAYOUTS: WalletPayoutStatus[] = ['paid', 'failed', 'canceled']

export const walletPayoutDestinationSchema = z.object({
  label: z.string().trim().min(1).max(60),
  holder_name: z.string().trim().max(120).optional(),
  holder_document: z.string().max(24).optional().refine((value) => !value || isValidDocument(value), 'Esse CPF ou CNPJ não é válido.'),
}).and(pixKeySchema)

export const walletPayoutSchema = z.object({
  amount: z.number().int().positive().max(100_000_000),
  destination: z.object({ destination_id: z.string().min(1) }),
  description: z.string().trim().max(140).optional(),
}).strict()

export const walletPayoutSettingsSchema = z.object({
  api_enabled: z.boolean().optional(),
  daily_limit: z.number().int().min(0).max(100_000_000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Informe ao menos uma regra para alterar.')

export const walletRoutingSchema = z.object({
  enabled: z.boolean().optional(),
  priority: z.number().int().min(1).max(1_000).optional(),
  methods: z.array(z.enum(['pix', 'card', 'boleto'])).min(1).max(3).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Informe ao menos uma configuração para alterar.')

export const walletMedDraftSchema = z.object({
  text: z.string().trim().min(20, 'Explique a defesa em pelo menos 20 caracteres.').max(5_000),
}).strict()

export const walletAnticipationSimulationSchema = z.object({
  payment_id: z.string().trim().min(1).max(160),
}).strict()

type WalletDestinationRow = {
  id: string
  wallet_id: string
  label: string
  key_type: PixKeyType
  pix_key: string
  holder_name: string | null
  holder_document: string | null
  usable_at: Date | string
  disabled_at: Date | string | null
  created_by: string | null
  created_at: Date | string
}

type WalletMovementRow = {
  id: string
  wallet_id: string
  payment_id: string | null
  kind: 'receipt' | 'refund' | 'payout' | 'payout_fee' | 'adjustment'
  amount: number | bigint
  provider_object_id: string
  provider_payment_id: string | null
  source_event_id: string | null
  detail: Record<string, unknown>
  occurred_at: Date | string
  created_at: Date | string
}

type WalletReceivableRow = {
  id: string
  provider_payment_id: string
  method: 'card' | 'boleto'
  amount: number | bigint
  paid_at: Date | string | null
  description: string | null
}

type WalletHoldRow = {
  id: string
  wallet_id: string
  action: 'blocked' | 'released'
  amount: number | bigint
  reason: string
  provider_payment_id: string | null
  source_event_id: string
  detail: Record<string, unknown>
  occurred_at: Date | string
  created_at: Date | string
}

type WalletDisputeRow = {
  id: string
  wallet_id: string
  payment_id: string | null
  provider_payment_id: string | null
  kind: 'med'
  status: 'open' | 'hold_released' | 'closed'
  amount: number | bigint | null
  reason: string | null
  opened_by_event_id: string
  auto_defense: Record<string, unknown> | null
  created_at: Date | string
  updated_at: Date | string
}

const text = (value: unknown, max = 255) => typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null
const object = (value: unknown): Record<string, unknown> | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
const asCents = (value: unknown) => {
  if ((typeof value !== 'number' && typeof value !== 'string') || !Number.isFinite(Number(value))) return null
  const cents = toCents(value)
  return Number.isSafeInteger(cents) && cents >= 0 ? cents : null
}
const safeReason = (value: unknown) => {
  const valueText = text(value, 120)
  return valueText && /^[A-Za-z0-9_ -]+$/.test(valueText) ? valueText.toUpperCase() : 'PROVIDER_BLOCK'
}
const isSafeExternalUrl = (value: unknown) => {
  const candidate = text(value, 1_000)
  if (!candidate) return null
  try {
    const parsed = new URL(candidate)
    return parsed.protocol === 'https:' && (parsed.hostname === 'asaas.com' || parsed.hostname.endsWith('.asaas.com')) ? parsed.toString() : null
  } catch {
    return null
  }
}

function walletProviderFailure(error: unknown, action: string) {
  if (error instanceof ApiError) return error
  if (error instanceof ProviderError) {
    return new ApiError(error.status === 401 || error.status === 403 ? 502 : 502, 'provider_error', `Não foi possível ${action} na Carteira agora.`, { code: error.code })
  }
  return error
}

function payoutSettingsOf(row: WalletRow) {
  const source = row.payout_settings && typeof row.payout_settings === 'object' ? row.payout_settings : {}
  return {
    api_enabled: source.api_enabled === true,
    daily_limit: Number.isInteger(source.daily_limit) ? Number(source.daily_limit) : DEFAULT_DAILY_LIMIT,
  }
}

function serializeMovement(row: WalletMovementRow) {
  return {
    id: row.id,
    object: 'wallet_movement',
    payment_id: row.payment_id,
    kind: row.kind,
    amount: num(row.amount),
    provider_payment_id: row.provider_payment_id,
    occurred_at: row.occurred_at,
    created_at: row.created_at,
  }
}

function serializeHold(row: WalletHoldRow) {
  return {
    id: row.id,
    object: 'wallet_hold',
    action: row.action,
    amount: num(row.amount),
    reason: row.reason,
    provider_payment_id: row.provider_payment_id,
    occurred_at: row.occurred_at,
    created_at: row.created_at,
  }
}

function serializeDispute(row: WalletDisputeRow) {
  const defense = row.auto_defense && typeof row.auto_defense === 'object' ? row.auto_defense : null
  return {
    id: row.id,
    object: 'wallet_dispute',
    kind: row.kind,
    status: row.status,
    payment_id: row.payment_id,
    amount: num(row.amount),
    reason: row.reason,
    // A draft is never represented as sent: the contracted BaaS submission
    // flow must be explicitly available before any automatic dispatch exists.
    draft: defense ? {
      text: typeof defense.text === 'string' ? defense.text : null,
      sent: false,
      note: typeof defense.reason === 'string' ? defense.reason : null,
      source: defense.source === 'ai' || defense.source === 'template' || defense.source === 'manual' ? defense.source : null,
      state: defense.state === 'queued' || defense.state === 'generating' || defense.state === 'ready' || defense.state === 'fallback' ? defense.state : null,
      updated_at: defense.updated_at ?? null,
    } : null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

async function walletFor(orgId: string, mode: Mode) {
  const row = await rowFor(orgId, mode)
  if (!row) throw notFound('Carteira')
  return row
}

async function walletRouteFor(row: WalletRow): Promise<WalletRouteAccount> {
  const [route] = await sql<{ id: string }[]>`select id from wallet_routing_accounts where wallet_id = ${row.id} limit 1`
  const account = route ? await walletRouteAccount(route.id, row.org_id) : null
  if (!account || !isWalletRoute(account)) {
    throw new ApiError(409, 'conflict', 'A rota privada desta Carteira não está disponível. A equipe da plataforma precisa conferir a conta.')
  }
  return account
}

async function assertOperationalWallet(orgId: string, mode: Mode) {
  const row = await walletFor(orgId, mode)
  if (!(await walletBillingEntitled(orgId))) {
    throw new ApiError(403, 'permission', 'A assinatura da Carteira não está ativa. Regularize-a antes de receber ou movimentar saldo.', { code: 'wallet_subscription_required' })
  }
  if (row.status === 'blocked' || row.blocked_at) {
    throw new ApiError(409, 'conflict', 'Esta Carteira está temporariamente bloqueada para movimentações. Confira as retenções ou fale com o suporte.', { code: 'wallet_blocked' })
  }
  if (row.status !== 'approved') {
    throw new ApiError(409, 'conflict', 'A Carteira só movimenta saldo depois da aprovação cadastral.', { code: 'wallet_not_approved' })
  }
  if (!row.credentials) {
    throw new ApiError(409, 'conflict', 'A credencial desta Carteira não está disponível. A equipe da plataforma precisa conferir a criação da conta.')
  }
  return row
}

async function refreshWalletBalanceRow(row: WalletRow) {
  const remote = await walletRequest(row, '/finance/balance') as Record<string, unknown>
  const available = asCents(remote.balance)
  if (available === null) throw new ApiError(502, 'provider_error', 'A Carteira respondeu um saldo inválido. Nenhuma movimentação foi iniciada.')
  const blocked = asCents(remote.blockedBalance ?? remote.blockedValue ?? remote.blocked)
  const [updated] = await sql<WalletRow[]>`
    update wallets set available_balance = ${available},
      blocked_balance = coalesce(${blocked}, blocked_balance),
      balance_checked_at = now(), updated_at = now()
    where id = ${row.id} returning *`
  return updated
}

/** Read the provider's current KYC state; webhook payloads alone never approve a wallet. */
export async function syncWallet(orgId: string, mode: Mode, actor: string | null = null) {
  const row = await walletFor(orgId, mode)
  return syncWalletById(row.id, actor)
}

export async function syncWalletById(walletId: string, actor: string | null = null) {
  const row = await rowById(walletId)
  if (!row) throw notFound('Carteira')
  if (!row.credentials) throw new ApiError(409, 'conflict', 'A Carteira ainda não tem uma credencial para consulta.')
  let remote: Record<string, unknown>
  try {
    remote = await walletRequest(row, '/myAccount/status/') as Record<string, unknown>
  } catch (error) {
    throw walletProviderFailure(error, 'consultar a aprovação')
  }
  const nested = object(remote.status)
  const general = text(remote.general ?? nested?.general, 64)
  const target = accountStatus(general)
  const [updated] = await sql.begin(async (tx): Promise<WalletRow[]> => {
    const [current] = await tx<WalletRow[]>`select * from wallets where id = ${row.id} for update`
    if (!current) throw notFound('Carteira')
    // A provider approval does not clear a local fraud or operator block.
    const status = current.status === 'closed' ? 'closed'
      : current.status === 'blocked' && current.blocked_at ? 'blocked'
        : target.status
    const changed = current.status !== status || current.kyc_status !== target.kyc
    const rows = await tx<WalletRow[]>`
      update wallets set status = ${status}, kyc_status = ${target.kyc}, updated_at = now()
      where id = ${current.id} returning *`
    if (changed) {
      await tx`insert into wallet_kyc_events ${tx({
        id: id('wkye'), wallet_id: current.id, status: target.kyc, source: 'provider',
        detail: tx.json({ general: general ?? 'UNKNOWN' }),
      })}`
      await tx`insert into wallet_audit_log ${tx({
        id: id('waud'), wallet_id: current.id, action: 'wallet.kyc_synced', actor,
        detail: tx.json({ status, kyc_status: target.kyc }),
      })}`
    }
    return rows
  })
  const [route, held] = await Promise.all([walletRoutingAccountSnapshot(updated.org_id, updated.mode), heldBalance(updated.id)])
  return serializeWallet(updated, route, held)
}

export async function walletBalance(orgId: string, mode: Mode, refresh = false) {
  let row = await walletFor(orgId, mode)
  let error: string | null = null
  if (refresh) {
    try {
      row = await refreshWalletBalanceRow(row)
    } catch (reason) {
      error = 'Não foi possível consultar o saldo agora. O último saldo conhecido continua exibido.'
      if (!(reason instanceof ProviderError || reason instanceof ApiError)) throw reason
    }
  }
  const held = await heldBalance(row.id)
  return {
    available: num(row.available_balance),
    held,
    blocked: num(row.blocked_balance),
    checked_at: row.balance_checked_at,
    error,
  }
}

export async function walletOnboardingLink(orgId: string, mode: Mode) {
  const row = await walletFor(orgId, mode)
  if (!row.credentials) throw new ApiError(409, 'conflict', 'A Carteira ainda não tem um link de cadastro disponível.')
  let response: Record<string, unknown>
  try {
    response = await walletRequest(row, '/myAccount/documents') as Record<string, unknown>
  } catch (error) {
    throw walletProviderFailure(error, 'abrir o cadastro')
  }
  const documents = Array.isArray(response.data) ? response.data : []
  const first = documents.map(object).find((document) => {
    const status = text(document?.status, 64)
    return !!isSafeExternalUrl(document?.onboardingUrl ?? document?.url) && status !== 'APPROVED'
  }) ?? documents.map(object).find((document) => !!isSafeExternalUrl(document?.onboardingUrl ?? document?.url))
  const url = first && isSafeExternalUrl(first.onboardingUrl ?? first.url)
  if (!url) throw new ApiError(404, 'not_found', 'O Asaas não informou um link de cadastro pendente para esta Carteira.')
  await audit(row.id, 'wallet.onboarding_link_opened', null)
  return { url }
}

export async function walletPayoutSettings(orgId: string, mode: Mode) {
  return payoutSettingsOf(await walletFor(orgId, mode))
}

export async function updateWalletPayoutSettings(orgId: string, mode: Mode, patch: z.infer<typeof walletPayoutSettingsSchema>, actor: string | null) {
  const row = await walletFor(orgId, mode)
  const next = { ...payoutSettingsOf(row), ...Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) }
  await sql`update wallets set payout_settings = ${sql.json(next)}, updated_at = now() where id = ${row.id}`
  await audit(row.id, 'wallet.payout_settings_updated', actor, {
    api_enabled: next.api_enabled,
    daily_limit: next.daily_limit,
  })
  return next
}

export async function walletPayoutDestinations(orgId: string, mode: Mode) {
  const row = await walletFor(orgId, mode)
  const destinations = await sql<WalletDestinationRow[]>`
    select * from wallet_payout_destinations
    where wallet_id = ${row.id} and disabled_at is null
    order by created_at desc`
  return destinations.map(serializeDestination)
}

export async function createWalletPayoutDestination(auth: AuthCtx, input: z.infer<typeof walletPayoutDestinationSchema>) {
  const wallet = await walletFor(auth.orgId, auth.mode)
  const pixKey = normalizeKey(input.key_type, input.key)
  const destination = {
    id: id('wpdst'),
    wallet_id: wallet.id,
    label: input.label,
    key_type: input.key_type,
    pix_key: pixKey,
    holder_name: input.holder_name || null,
    holder_document: input.holder_document ? digits(input.holder_document) : null,
    created_by: auth.userId ?? null,
    usable_at: new Date(Date.now() + (auth.mode === 'live' ? DESTINATION_DELAY_MIN * 60_000 : 0)),
  }
  try {
    const [created] = await sql<WalletDestinationRow[]>`insert into wallet_payout_destinations ${sql(destination)} returning *`
    await audit(wallet.id, 'wallet.payout_destination_created', actorOf(auth), { destination_id: created.id, key_type: created.key_type })
    return serializeDestination(created)
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new ApiError(409, 'conflict', 'Essa chave Pix já está salva na Carteira.', { param: 'key' })
    }
    throw error
  }
}

export async function disableWalletPayoutDestination(auth: AuthCtx, destinationId: string) {
  const wallet = await walletFor(auth.orgId, auth.mode)
  const [disabled] = await sql<WalletDestinationRow[]>`
    update wallet_payout_destinations set disabled_at = now()
    where id = ${destinationId} and wallet_id = ${wallet.id} and disabled_at is null
    returning *`
  if (!disabled) throw notFound('Chave Pix salva da Carteira')
  await audit(wallet.id, 'wallet.payout_destination_disabled', actorOf(auth), { destination_id: disabled.id })
  return { deleted: true }
}

export async function updateWalletRouting(auth: AuthCtx, patch: z.infer<typeof walletRoutingSchema>) {
  const wallet = await walletFor(auth.orgId, auth.mode)
  if (patch.enabled) {
    await assertOperationalWallet(auth.orgId, auth.mode)
    const readiness = walletBaasReadiness(auth.mode)
    if (!readiness.ready) throw new ApiError(503, 'api_error', readiness.reasons[0] ?? 'A Carteira ainda não está pronta para receber cobranças.')
  }
  const current = await walletRoutingAccountSnapshot(auth.orgId, auth.mode)
  if (!current) throw new ApiError(409, 'conflict', 'A rota privada desta Carteira ainda não foi criada.')
  const update: Record<string, unknown> = {}
  if (patch.enabled !== undefined) update.enabled = patch.enabled
  if (patch.priority !== undefined) update.priority = patch.priority
  if (patch.methods !== undefined) update.methods = sql.array([...new Set(patch.methods)])
  const [saved] = await sql`
    update wallet_routing_accounts set ${sql(update as any)}, updated_at = now()
    where id = ${current.id} and wallet_id = ${wallet.id}
    returning id, label, enabled, priority, methods`
  await audit(wallet.id, 'wallet.routing_updated', actorOf(auth), {
    enabled: saved.enabled,
    priority: saved.priority,
    methods: (saved.methods as string[]).join(','),
  })
  return {
    id: saved.id,
    label: saved.label,
    enabled: saved.enabled,
    priority: saved.priority,
    methods: saved.methods,
    status: wallet.status,
    kyc_status: wallet.kyc_status,
  }
}

function maskedDestination(row: WalletDestinationRow) {
  return {
    type: 'pix_key',
    key_type: row.key_type,
    key: maskKey(row.key_type, row.pix_key),
    label: row.label,
  }
}

function payoutError(error: unknown) {
  if (!(error instanceof ProviderError)) return null
  return {
    uncertain: ['timeout', 'provider_unavailable', 'rate_limited', 'unknown'].includes(error.code)
      && !(error.status && error.status >= 400 && error.status < 500),
    message: describeError(error, 'Asaas'),
  }
}

function receiptUrlOf(payout: ProviderPayout) {
  const raw = object(payout.raw)
  return isSafeExternalUrl(raw?.receiptUrl ?? raw?.receiptUrlPdf ?? raw?.transferReceiptUrl)
}

/**
 * Create a transfer from the Carteira. There is deliberately no automatic
 * retry path when Asaas did not answer the creation request: without a known
 * transfer id it would be impossible to distinguish a retry from a duplicate
 * Pix transfer.
 */
export async function createWalletPayout(auth: AuthCtx, input: z.infer<typeof walletPayoutSchema>, idempotencyKey: string) {
  if (!/^[\w.:-]{8,120}$/.test(idempotencyKey)) {
    throw badRequest('Envie um cabeçalho Idempotency-Key único para cada saque (8 a 120 letras, números, ponto, hífen ou dois-pontos).', 'Idempotency-Key')
  }
  const wallet = await assertOperationalWallet(auth.orgId, auth.mode)
  const [replay] = await sql<WalletPayoutRow[]>`
    select * from wallet_payouts where wallet_id = ${wallet.id} and idempotency_key = ${idempotencyKey}`
  if (replay) return serializePayout(replay)

  const settings = payoutSettingsOf(wallet)
  if (auth.via !== 'session' && !settings.api_enabled) {
    throw new ApiError(403, 'permission', 'Saques da Carteira pela API estão desligados. A dona da empresa pode ligá-los em Carteira › Segurança.', { code: 'wallet_payouts_api_disabled' })
  }
  const route = await walletRouteFor(wallet)
  const transfers = getProvider(route.provider).payouts
  if (!transfers || !transfers.destinations.includes('pix_key')) {
    throw new ApiError(503, 'api_error', 'A Carteira não tem transferência Pix disponível nesta configuração.')
  }
  const [destination] = await sql<WalletDestinationRow[]>`
    select * from wallet_payout_destinations
    where id = ${input.destination.destination_id} and wallet_id = ${wallet.id} and disabled_at is null`
  if (!destination) throw notFound('Chave Pix salva da Carteira')
  if (auth.mode === 'live' && new Date(destination.usable_at).getTime() > Date.now()) {
    throw badRequest(`Essa chave foi cadastrada agora e fica liberada às ${new Date(destination.usable_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}. É uma proteção para chaves novas.`, 'destination')
  }

  // The balance is fetched before taking the daily reservation. If it cannot
  // be confirmed, doing nothing is safer than trusting a stale value.
  try {
    await refreshWalletBalanceRow(wallet)
  } catch (error) {
    throw walletProviderFailure(error, 'consultar o saldo antes do saque')
  }
  const reserved = await sql.begin(async (tx): Promise<{ row: WalletPayoutRow; replayed: boolean }> => {
    await tx`select pg_advisory_xact_lock(hashtext(${`wallet-payout:${wallet.id}`}))`
    const [again] = await tx<WalletPayoutRow[]>`
      select * from wallet_payouts where wallet_id = ${wallet.id} and idempotency_key = ${idempotencyKey}`
    if (again) return { row: again, replayed: true }
    // Balance is refreshed before this transaction, then every local payout
    // reservation is serialized here. Without this second check, two browser
    // requests could both see the same fresh balance and send more than it.
    const [lockedWallet] = await tx<WalletRow[]>`
      select * from wallets where id = ${wallet.id} for update`
    if (!lockedWallet) throw notFound('Carteira')
    // A hold or platform review can arrive while the provider balance is being
    // refreshed. Do not let that short window turn into a transfer.
    if (lockedWallet.status === 'blocked' || lockedWallet.blocked_at) {
      throw new ApiError(409, 'conflict', 'Esta Carteira está temporariamente bloqueada para movimentações. Confira as retenções ou fale com o suporte.', { code: 'wallet_blocked' })
    }
    if (lockedWallet.status !== 'approved' || !lockedWallet.credentials) {
      throw new ApiError(409, 'conflict', 'A Carteira não está disponível para criar um saque agora.', { code: 'wallet_not_operational' })
    }
    const [{ held }] = await tx`
      select coalesce(sum(case when action = 'blocked' then amount else -amount end), 0)::bigint as held
      from wallet_holds where wallet_id = ${wallet.id}`
    const [{ reservedAmount }] = await tx`
      select coalesce(sum(amount), 0)::bigint as "reservedAmount"
      from wallet_payouts
      where wallet_id = ${wallet.id}
        and (
          status in ('pending', 'processing')
          -- A transfer confirmed after the balance read can be absent from the
          -- provider balance for a short propagation window. Keep it reserved
          -- until the next balance read that is newer than its settlement.
          or (status = 'paid' and paid_at > coalesce(${lockedWallet.balance_checked_at}, to_timestamp(0)))
        )`
    const available = num(lockedWallet.available_balance)
    const spendable = available === null ? null : Math.max(0, available - Number(held) - Number(reservedAmount))
    if (spendable !== null && input.amount > spendable) {
      throw badRequest(`O valor passa do disponível para saque (${(spendable / 100).toFixed(2).replace('.', ',')} reais).`, 'amount')
    }
    const [{ used }] = await tx`
      select coalesce(sum(amount), 0)::bigint as used from wallet_payouts
      where wallet_id = ${wallet.id} and status not in ('failed', 'canceled')
        and created_at > now() - interval '24 hours'`
    if (Number(used) + input.amount > settings.daily_limit) {
      const left = Math.max(0, settings.daily_limit - Number(used))
      throw new ApiError(422, 'invalid_request', `Esse saque passa do limite de 24 horas da Carteira. Ainda dá para sacar R$ ${(left / 100).toFixed(2).replace('.', ',')}.`, { code: 'limit_exceeded', param: 'amount' })
    }
    const row = {
      id: id('wpo'),
      wallet_id: wallet.id,
      status: 'pending' as const,
      amount: input.amount,
      destination: maskedDestination(destination) as any,
      destination_id: destination.id,
      description: input.description ?? null,
      idempotency_key: idempotencyKey,
      requested_by: actorOf(auth),
    }
    const [created] = await tx<WalletPayoutRow[]>`insert into wallet_payouts ${tx(row)} returning *`
    return { row: created, replayed: false }
  })
  if (reserved.replayed) return serializePayout(reserved.row)
  await audit(wallet.id, 'wallet.payout_requested', actorOf(auth), { payout_id: reserved.row.id, amount: input.amount, destination_id: destination.id })

  let remote: ProviderPayout
  try {
    remote = await transfers.create(contextFor(route), {
      reference: reserved.row.id,
      amount: input.amount,
      destination: {
        type: 'pix_key',
        keyType: destination.key_type,
        key: destination.pix_key,
        holderName: destination.holder_name,
        holderDocument: destination.holder_document,
      },
      description: input.description ?? null,
      idempotencyKey: reserved.row.id,
      notificationUrl: walletWebhookUrl(),
    })
  } catch (error) {
    const provider = payoutError(error)
    const uncertain = provider?.uncertain ?? true
    const [updated] = await sql<WalletPayoutRow[]>`
      update wallet_payouts
      set status = ${uncertain ? 'processing' : 'failed'}, uncertain = ${uncertain},
          failure_code = ${error instanceof ProviderError ? error.code : 'unknown'},
          failure_reason = ${uncertain
            ? 'O Asaas não confirmou o envio. Não repita o saque: a Carteira vai conferir o extrato antes de qualquer nova ação.'
            : provider?.message ?? 'O Asaas recusou o saque.'},
          updated_at = now()
      where id = ${reserved.row.id} returning *`
    await audit(wallet.id, uncertain ? 'wallet.payout_uncertain' : 'wallet.payout_failed', actorOf(auth), {
      payout_id: updated.id,
      code: updated.failure_code ?? 'unknown',
    })
    if (!uncertain) {
      throw new ApiError(error instanceof ProviderError && (error.status === 401 || error.status === 403) ? 502 : 422, 'provider_error', provider?.message ?? 'O Asaas recusou o saque.', { code: updated.failure_code ?? undefined, details: { payout: serializePayout(updated) } })
    }
    return serializePayout(updated)
  }
  return serializePayout(await applyWalletPayoutUpdate(reserved.row, remote))
}

/** Provider-confirmed transfer status. A `TRANSFER_DONE` is the only state that books money out. */
export async function applyWalletPayoutUpdate(payout: WalletPayoutRow | any, remote: ProviderPayout) {
  const receiptUrl = receiptUrlOf(remote)
  const [updated] = await sql.begin(async (tx): Promise<any[]> => {
    const [current] = await tx<any[]>`select * from wallet_payouts where id = ${payout.id} for update`
    if (!current) throw notFound('Saque da Carteira')
    // A final local answer is never moved backwards by a delayed webhook.
    const status: WalletPayoutStatus = FINAL_PAYOUTS.includes(current.status) ? current.status : remote.status
    const rows = await tx<any[]>`
      update wallet_payouts
      set status = ${status},
          provider_transfer_id = coalesce(provider_transfer_id, ${remote.providerPayoutId}),
          fee = coalesce(${remote.fee ?? null}, fee),
          uncertain = false,
          failure_code = ${status === 'failed' ? current.failure_code ?? 'unknown' : null},
          failure_reason = ${status === 'failed' ? remote.failureReason ?? current.failure_reason ?? 'O Asaas recusou o saque.' : null},
          end_to_end_id = coalesce(${remote.endToEndId ?? null}, end_to_end_id),
          receipt_url = coalesce(${receiptUrl}, receipt_url),
          paid_at = ${status === 'paid' ? current.paid_at ?? (remote.paidAt ? new Date(remote.paidAt) : new Date()) : current.paid_at},
          updated_at = now()
      where id = ${current.id} returning *`
    return rows.map((row) => ({ ...row, previous_status: current.status }))
  })
  const { previous_status, ...row } = updated
  if (row.status === 'paid') await recordWalletPayoutMovements(row.wallet_id, row.id)
  if (row.status !== previous_status) {
    await audit(row.wallet_id, `wallet.payout_${row.status}`, null, { payout_id: row.id, provider_transfer_id: row.provider_transfer_id ?? '' })
  }
  return row as WalletPayoutRow
}

export async function syncWalletPayout(orgId: string, mode: Mode, payoutId: string) {
  const wallet = await walletFor(orgId, mode)
  const [payout] = await sql<WalletPayoutRow[]>`
    select * from wallet_payouts where id = ${payoutId} and wallet_id = ${wallet.id}`
  if (!payout) throw notFound('Saque da Carteira')
  // An unanswered creation has no remote identifier. Retrying POST /transfers
  // could send the same money twice, so it stays explicitly uncertain.
  if (!payout.provider_transfer_id) return serializePayout(payout)
  try {
    const route = await walletRouteFor(wallet)
    const transfers = getProvider(route.provider).payouts
    if (!transfers) throw new ApiError(503, 'api_error', 'A Carteira não tem consulta de transferências disponível.')
    return serializePayout(await applyWalletPayoutUpdate(payout, await transfers.retrieve(contextFor(route), payout.provider_transfer_id)))
  } catch (error) {
    throw walletProviderFailure(error, 'consultar o saque')
  }
}

export async function walletPayouts(orgId: string, mode: Mode, status?: string | null) {
  const wallet = await walletFor(orgId, mode)
  const rows = await sql<WalletPayoutRow[]>`
    select * from wallet_payouts where wallet_id = ${wallet.id}
      ${status ? sql`and status = ${status}` : sql``}
    order by created_at desc, id desc limit 100`
  return rows.map(serializePayout)
}

export async function recordWalletPayoutMovements(walletId: string, payoutId: string) {
  await sql.begin(async (tx) => {
    const [payout] = await tx<WalletPayoutRow[]>`select * from wallet_payouts where id = ${payoutId} and wallet_id = ${walletId} for update`
    if (!payout || payout.status !== 'paid' || !payout.provider_transfer_id) return
    const when = payout.paid_at ? new Date(payout.paid_at) : new Date()
    await tx`
      insert into wallet_movements
        (id, wallet_id, kind, amount, provider_object_id, detail, occurred_at)
      values
        (${id('wmov')}, ${walletId}, 'payout', ${-num(payout.amount)!}, ${payout.provider_transfer_id},
         ${tx.json({ payout_id: payout.id, destination_id: payout.destination_id })}, ${when})
      on conflict (wallet_id, kind, provider_object_id) do nothing`
    const fee = num(payout.fee)
    if (fee && fee > 0) {
      await tx`
        insert into wallet_movements
          (id, wallet_id, kind, amount, provider_object_id, detail, occurred_at)
        values
          (${id('wmov')}, ${walletId}, 'payout_fee', ${-fee}, ${payout.provider_transfer_id},
           ${tx.json({ payout_id: payout.id })}, ${when})
        on conflict (wallet_id, kind, provider_object_id) do nothing`
    }
  })
}

/** Add immutable receipt/refund rows for one payment. Corrections become a new adjustment row. */
export async function recordWalletPaymentMovements(walletId: string, paymentId: string) {
  await sql.begin(async (tx) => {
    const [payment] = await tx<any[]>`
      select * from payments where id = ${paymentId} and wallet_id = ${walletId} for update`
    if (!payment?.provider_payment_id || !['succeeded', 'partially_refunded', 'refunded'].includes(payment.status)) return
    const providerObject = String(payment.provider_payment_id)
    const fee = num(payment.fee) ?? 0
    const net = Math.max(0, num(payment.amount)! - fee)
    const [receipt] = await tx<WalletMovementRow[]>`
      select * from wallet_movements
      where wallet_id = ${walletId} and kind = 'receipt' and provider_object_id = ${`${providerObject}:receipt`}
      limit 1`
    if (!receipt) {
      await tx`
        insert into wallet_movements
          (id, wallet_id, payment_id, kind, amount, provider_object_id, provider_payment_id, detail, occurred_at)
        values
          (${id('wmov')}, ${walletId}, ${payment.id}, 'receipt', ${net}, ${`${providerObject}:receipt`}, ${providerObject},
           ${tx.json({ gross: num(payment.amount), fee, net })}, ${payment.paid_at ?? new Date()})`
    } else if (num(receipt.amount) !== net) {
      const correction = net - num(receipt.amount)!
      if (correction) {
        await tx`
          insert into wallet_movements
            (id, wallet_id, payment_id, kind, amount, provider_object_id, provider_payment_id, detail, occurred_at)
          values
            (${id('wmov')}, ${walletId}, ${payment.id}, 'adjustment', ${correction}, ${`${providerObject}:fee:${net}`}, ${providerObject},
             ${tx.json({ reason: 'fee_correction', previous_net: num(receipt.amount), net })}, now())
          on conflict (wallet_id, kind, provider_object_id) do nothing`
      }
    }
    const refunds = await tx<any[]>`
      select id, amount, provider_refund_id, created_at from refunds
      where payment_id = ${payment.id} and status = 'succeeded'`
    for (const refund of refunds) {
      await tx`
        insert into wallet_movements
          (id, wallet_id, payment_id, kind, amount, provider_object_id, provider_payment_id, detail, occurred_at)
        values
          (${id('wmov')}, ${walletId}, ${payment.id}, 'refund', ${-num(refund.amount)!}, ${`refund:${refund.id}`}, ${providerObject},
           ${tx.json({ refund_id: refund.id, provider_refund_id: refund.provider_refund_id ?? null })}, ${refund.created_at})
        on conflict (wallet_id, kind, provider_object_id) do nothing`
    }
  })
}

export async function walletMovements(orgId: string, mode: Mode) {
  const wallet = await walletFor(orgId, mode)
  const rows = await sql<WalletMovementRow[]>`
    select * from wallet_movements where wallet_id = ${wallet.id}
    order by occurred_at desc, id desc limit 100`
  return rows.map(serializeMovement)
}

/**
 * Eligible is intentionally not guessed locally: this is only a short list of
 * settled card/boleto receivables that can be sent to Asaas for its official,
 * non-mutating simulation endpoint.
 */
export async function walletReceivables(orgId: string, mode: Mode) {
  const wallet = await walletFor(orgId, mode)
  const rows = await sql<WalletReceivableRow[]>`
    select id, provider_payment_id, method, amount, paid_at, description
    from payments
    where wallet_id = ${wallet.id}
      and provider = 'asaas'
      and provider_payment_id is not null
      and method in ('card', 'boleto')
      and status in ('succeeded', 'partially_refunded')
    order by paid_at desc nulls last, created_at desc
    limit 100`
  return rows.map((row) => ({
    id: row.id,
    provider_payment_id: row.provider_payment_id,
    method: row.method,
    amount: num(row.amount),
    paid_at: row.paid_at,
    description: row.description,
  }))
}

/**
 * A simulation is the only receivables action exposed here. It is supported by
 * Asaas, does not create an anticipation, and tells us whether documents would
 * be required before the operator can decide how to proceed.
 */
export async function simulateWalletAnticipation(auth: AuthCtx, input: z.infer<typeof walletAnticipationSimulationSchema>) {
  const wallet = await assertOperationalWallet(auth.orgId, auth.mode)
  if (wallet.mode !== 'live') {
    throw new ApiError(409, 'conflict', 'A simulação de antecipação do Asaas não está disponível no modo de teste.', { code: 'anticipation_simulation_unavailable' })
  }
  const [payment] = await sql<WalletReceivableRow[]>`
    select id, provider_payment_id, method, amount, paid_at, description
    from payments
    where id = ${input.payment_id} and wallet_id = ${wallet.id}
      and provider = 'asaas'
      and provider_payment_id is not null
      and method in ('card', 'boleto')
      and status in ('succeeded', 'partially_refunded')
    limit 1`
  if (!payment) throw notFound('Recebível elegível da Carteira')
  let response: unknown
  try {
    response = await walletRequest(wallet, '/anticipations/simulate', {
      method: 'POST',
      body: JSON.stringify({ payment: payment.provider_payment_id }),
    })
  } catch (error) {
    throw walletAnticipationEligibilityError(error) ?? walletProviderFailure(error, 'simular a antecipação')
  }
  const simulation = summarizeWalletAnticipationSimulation(response, {
    id: payment.id,
    provider_payment_id: payment.provider_payment_id,
    amount: num(payment.amount),
  })
  if (!simulation) {
    throw new ApiError(502, 'provider_error', 'A Carteira recebeu uma resposta inválida do Asaas ao simular a antecipação.')
  }
  return simulation
}

export async function walletHolds(orgId: string, mode: Mode) {
  const wallet = await walletFor(orgId, mode)
  const rows = await sql<WalletHoldRow[]>`
    select * from wallet_holds where wallet_id = ${wallet.id}
    order by occurred_at desc, id desc limit 100`
  return rows.map(serializeHold)
}

export async function walletDisputes(orgId: string, mode: Mode) {
  const wallet = await walletFor(orgId, mode)
  const rows = await sql<WalletDisputeRow[]>`
    select * from wallet_disputes where wallet_id = ${wallet.id}
    order by (status = 'open') desc, created_at desc, id desc limit 100`
  return rows.map(serializeDispute)
}

export async function updateWalletMedDraft(auth: AuthCtx, disputeId: string, input: z.infer<typeof walletMedDraftSchema>) {
  const wallet = await walletFor(auth.orgId, auth.mode)
  const [updated] = await sql<WalletDisputeRow[]>`
    update wallet_disputes
    set auto_defense = coalesce(auto_defense, '{}'::jsonb) || ${sql.json({
      text: input.text,
      sent: false,
      reason: 'Rascunho salvo. O envio ao Asaas não está automatizado.',
      source: 'manual',
      state: 'ready',
      retry_at: null,
      last_error: null,
      updated_at: new Date().toISOString(),
    })}, updated_at = now()
    where id = ${disputeId} and wallet_id = ${wallet.id} and status = 'open'
    returning *`
  if (!updated) throw notFound('MED da Carteira')
  await audit(wallet.id, 'wallet.med_draft_updated', actorOf(auth), { dispute_id: updated.id })
  return serializeDispute(updated)
}

type WalletWebhookEventRow = {
  id: string
  wallet_id: string | null
  provider_account_id: string | null
  event: string
  payload: WalletWebhookSummary
  received_at: Date | string
  processed_at: Date | string | null
  attempts: number
  last_error: string | null
}

async function walletForWebhook(summary: WalletWebhookSummary) {
  let wallet: WalletRow | null = null
  if (summary.provider_account_id) {
    const [found] = await sql<WalletRow[]>`
      select * from wallets where provider_account_id = ${summary.provider_account_id} limit 1`
    wallet = found ?? null
  }
  if (!wallet && summary.provider_payment_id) {
    const [found] = await sql<WalletRow[]>`
      select w.* from wallets w join payments p on p.wallet_id = w.id
      where p.provider_payment_id = ${summary.provider_payment_id}
      limit 1`
    wallet = found ?? null
  }
  if (!wallet && summary.provider_transfer_id) {
    const [found] = await sql<WalletRow[]>`
      select w.* from wallets w join wallet_payouts p on p.wallet_id = w.id
      where p.provider_transfer_id = ${summary.provider_transfer_id}
      limit 1`
    wallet = found ?? null
  }
  return wallet
}

function draftForMed(reason: string) {
  return {
    text: 'Recebemos a notificação de bloqueio relacionada a este Pix. Antes de qualquer resposta, conferiremos os dados da cobrança, a identificação do comprador e as evidências de entrega ou uso. Este texto é apenas um rascunho e não foi enviado à instituição.',
    sent: false,
    reason: `MED em análise (${reason}). O envio à instituição ainda não está automatizado.`,
    source: 'template',
    state: 'queued',
    attempts: 0,
    retry_at: null,
    updated_at: new Date().toISOString(),
  }
}

const WALLET_MED_SYSTEM = `Você escreve um rascunho de defesa de um vendedor brasileiro para uma MED (Mecanismo Especial de Devolução do Pix).
A instituição que recebeu o Pix decide o caso. O texto será revisado por uma pessoa e nunca é enviado automaticamente.

O MED só cabe com fundada suspeita de fraude cometida pelo recebedor ou falha operacional. Desacordo comercial, arrependimento,
Pix repetido e erro do pagador não são hipótese de MED. Uma compra feita de boa-fé de um terceiro não deve ser devolvida
apenas porque o dinheiro original veio de golpe.

Regras:
- Use exclusivamente os fatos fornecidos. Nunca invente pedido, nota, entrega, rastreio, acesso, conversa, identificação ou política.
- Escreva em português, primeira pessoa do plural, tom formal, sem markdown ou listas.
- Descreva a venda, o pagamento, a entrega ou uso somente se constarem nos dados; então aplique a regra do Banco Central indicada.
- Termine pedindo análise da improcedência somente se os dados fornecidos sustentarem essa conclusão.
- Responda somente com o texto do rascunho.`

type WalletDefenseState = 'queued' | 'generating' | 'ready' | 'fallback'
type WalletDefenseSource = 'ai' | 'template' | 'manual'
type WalletDefense = {
  text?: string
  sent?: boolean
  reason?: string
  source?: WalletDefenseSource
  state?: WalletDefenseState
  attempts?: number
  retry_at?: string | null
  last_error?: string | null
  updated_at?: string
}

function walletDefenseOf(value: unknown): WalletDefense {
  return object(value) ?? {}
}

function retryDue(defense: WalletDefense, now = Date.now()) {
  if (defense.state === 'queued' || !defense.state) return true
  if (defense.state !== 'fallback' || (defense.attempts ?? 0) >= 3) return false
  const retry = defense.retry_at ? new Date(defense.retry_at).getTime() : 0
  return !Number.isFinite(retry) || retry <= now
}

function tidyWalletMed(text: string) {
  const clean = text.replace(/\*\*|__|^#+\s*|^[-•]\s+/gm, '').replace(/https?:\/\/\S+|www\.\S+/gi, '').trim()
  if (clean.length <= 5_000 && /[.!?]$/.test(clean)) return clean
  return clean.slice(0, 5_000).replace(/[^.!?]*$/, '').trim() || clean.slice(0, 5_000)
}

/**
 * Builds a reviewable MED draft from the same evidence model used by connected
 * accounts. It intentionally has no provider submission path: Asaas's BaaS
 * channel for a MED response has not been confirmed for this product.
 */
export async function draftWalletMed(disputeId: string) {
  const claimed = await sql.begin(async (tx): Promise<{ dispute: WalletDisputeRow; wallet: WalletRow; attempt: number } | null> => {
    const [dispute] = await tx<WalletDisputeRow[]>`select * from wallet_disputes where id = ${disputeId} for update`
    if (!dispute || dispute.status !== 'open') return null
    const defense = walletDefenseOf(dispute.auto_defense)
    if (!retryDue(defense)) return null
    const [wallet] = await tx<WalletRow[]>`select * from wallets where id = ${dispute.wallet_id} limit 1`
    if (!wallet) return null
    const attempt = Math.max(0, Number.isInteger(defense.attempts) ? Number(defense.attempts) : 0) + 1
    const [updated] = await tx<WalletDisputeRow[]>`
      update wallet_disputes
      set auto_defense = ${tx.json({
        ...defense,
        sent: false,
        state: 'generating',
        attempts: attempt,
        retry_at: null,
        updated_at: new Date().toISOString(),
      })},
      updated_at = now()
      where id = ${dispute.id}
      returning *`
    return { dispute: updated, wallet, attempt }
  })
  if (!claimed) return null

  const { dispute, wallet, attempt } = claimed
  const initial = draftForMed(dispute.reason ?? 'PIX_INFRACTION')
  let text = initial.text
  let source: WalletDefenseSource = 'template'
  let error = false

  try {
    const evidence = await gatherEvidence({
      ...dispute,
      org_id: wallet.org_id,
      due_at: null,
    })
    text = templateDefense({ ...dispute, org_id: wallet.org_id }, evidence, 5_000, false)
    if (aiReady()) {
      try {
        const result = await complete(
          WALLET_MED_SYSTEM,
          `Tamanho: entre 300 e 1.500 caracteres. Não escreva links.\n\nDados:\n${JSON.stringify(evidence.facts, (_, value) => typeof value === 'bigint' ? Number(value) : value, 1)}`,
        )
        const generated = tidyWalletMed(result.text)
        if (generated.length < 20) throw new Error('texto curto')
        text = generated
        source = 'ai'
      } catch (reason) {
        error = true
        console.error(`[wallet med ${dispute.id}] deterministic fallback:`, reason instanceof Error ? reason.message : 'unknown')
      }
    }
  } catch (reason) {
    error = true
    console.error(`[wallet med ${dispute.id}] evidence fallback:`, reason instanceof Error ? reason.message : 'unknown')
  }

  const retryAt = error && aiReady() && attempt < 3 ? new Date(Date.now() + 30 * 60_000).toISOString() : null
  const state: WalletDefenseState = error ? 'fallback' : 'ready'
  const reason = source === 'ai'
    ? 'Rascunho preparado com os registros disponíveis. O envio ao Asaas não está automatizado.'
    : error
      ? 'Rascunho determinístico preservado. A próxima revisão automática tenta melhorar o texto, sem enviá-lo.'
      : 'Rascunho preparado sem IA com os registros disponíveis. O envio ao Asaas não está automatizado.'
  const [saved] = await sql<WalletDisputeRow[]>`
    update wallet_disputes
    set auto_defense = ${sql.json({
      text,
      sent: false,
      reason,
      source,
      state,
      attempts: attempt,
      retry_at: retryAt,
      last_error: error ? 'A geração assistida não ficou disponível; o rascunho determinístico foi preservado.' : null,
      updated_at: new Date().toISOString(),
    })},
    updated_at = now()
    where id = ${dispute.id} and status = 'open'
      and coalesce(auto_defense->>'state', '') = 'generating'
    returning *`
  if (!saved) return null
  await audit(wallet.id, 'wallet.med_draft_generated', 'system:wallet_med', {
    dispute_id: saved.id,
    source,
    attempt,
    retry_scheduled: !!retryAt,
  })
  return saved
}

/** Scheduled repair for MEDs received while the model was unavailable or failed. */
export async function defendOpenWalletMeds(limit = 50) {
  const max = Math.max(1, Math.min(100, limit))
  const rows = await sql<{ id: string }[]>`
    select id from wallet_disputes
    where status = 'open'
      and (
        auto_defense is null
        or coalesce(auto_defense->>'state', 'queued') = 'queued'
        or (
          coalesce(auto_defense->>'state', '') = 'fallback'
          and coalesce((auto_defense->>'attempts')::int, 0) < 3
          and (
            auto_defense->>'retry_at' is null
            or (auto_defense->>'retry_at')::timestamptz <= now()
          )
        )
      )
    order by created_at asc
    limit ${max}`
  let drafted = 0
  let failed = 0
  for (const row of rows) {
    try {
      if (await draftWalletMed(row.id)) drafted++
    } catch (error) {
      failed++
      console.error(`[wallet med ${row.id}] scheduled draft failed:`, error instanceof Error ? error.message : 'unknown')
    }
  }
  return { queued: rows.length, drafted, failed }
}

async function applyWalletBalanceHold(wallet: WalletRow, eventId: string, event: string, summary: WalletWebhookSummary) {
  const reason = safeReason(summary.reason)
  const occurredAt = summary.occurred_at ? new Date(summary.occurred_at) : new Date()
  const paymentId = summary.provider_payment_id
    ? (await sql<{ id: string }[]>`select id from payments where wallet_id = ${wallet.id} and provider_payment_id = ${summary.provider_payment_id} limit 1`)[0]?.id ?? null
    : null
  const amount = summary.amount
  if (event === 'BALANCE_VALUE_BLOCKED') {
    await sql.begin(async (tx) => {
      const [current] = await tx<WalletRow[]>`select * from wallets where id = ${wallet.id} for update`
      if (!current) return
      if (amount && amount > 0) {
        await tx`
          insert into wallet_holds
            (id, wallet_id, action, amount, reason, provider_payment_id, source_event_id, detail, occurred_at)
          values
            (${id('whold')}, ${wallet.id}, 'blocked', ${amount}, ${reason}, ${summary.provider_payment_id}, ${eventId},
             ${tx.json({ provider_event: event })}, ${occurredAt})
          on conflict (source_event_id) do nothing`
      }
      const med = reason === 'PIX_INFRACTION'
      // Never let a provider balance event overwrite a human suspension: its
      // release must not later be able to clear the platform review. Every
      // provider-reported hold still makes the operational state visibly
      // blocked; only a PIX infraction permanently turns off the saved route.
      const platformReview = String(current.blocked_reason ?? '').startsWith('PLATFORM_REVIEW:')
      const status = current.status === 'closed' ? 'closed' : 'blocked'
      const blockedReason = platformReview ? current.blocked_reason : med ? reason : current.blocked_reason ?? reason
      await tx`
        update wallets
        set status = ${status},
            blocked_at = coalesce(blocked_at, now()),
            blocked_reason = ${blockedReason},
            blocked_balance = coalesce(${amount}, blocked_balance),
            updated_at = now()
        where id = ${wallet.id}`
      if (med) {
        // Explicitly turn the route off. It will never resume merely because a
        // later status sync says the KYC is approved.
        await tx`update wallet_routing_accounts set enabled = false, updated_at = now() where wallet_id = ${wallet.id}`
        await tx`
          insert into wallet_disputes
            (id, wallet_id, payment_id, provider_payment_id, kind, status, amount, reason, opened_by_event_id, auto_defense)
          values
            (${id('wmed')}, ${wallet.id}, ${paymentId}, ${summary.provider_payment_id}, 'med', 'open', ${amount}, ${reason}, ${eventId}, ${tx.json(draftForMed(reason))})
          on conflict (opened_by_event_id) do nothing`
      }
      await tx`insert into wallet_audit_log ${tx({
        id: id('waud'), wallet_id: wallet.id, action: med ? 'wallet.med_hold_opened' : 'wallet.balance_blocked',
        actor: 'provider:asaas', detail: tx.json({ event_id: eventId, amount, reason }),
      })}`
    })
    return
  }

  // A release with no usable value is kept as a processed provider event but
  // does not guess which prior hold it belongs to.
  if (!amount || amount <= 0) {
    await audit(wallet.id, 'wallet.balance_unblock_unmatched', 'provider:asaas', { event_id: eventId })
    return
  }
  await sql.begin(async (tx) => {
    const [{ held }] = await tx`
      select coalesce(sum(case when action = 'blocked' then amount else -amount end), 0)::bigint as held
      from wallet_holds where wallet_id = ${wallet.id}`
    const release = Math.min(amount, Math.max(0, Number(held)))
    if (release > 0) {
      await tx`
        insert into wallet_holds
          (id, wallet_id, action, amount, reason, provider_payment_id, source_event_id, detail, occurred_at)
        values
          (${id('whold')}, ${wallet.id}, 'released', ${release}, ${reason}, ${summary.provider_payment_id}, ${eventId},
           ${tx.json({ provider_event: event })}, ${occurredAt})
        on conflict (source_event_id) do nothing`
    }
    const [{ remaining }] = await tx`
      select coalesce(sum(case when action = 'blocked' then amount else -amount end), 0)::bigint as remaining
      from wallet_holds where wallet_id = ${wallet.id}`
    const [current] = await tx<WalletRow[]>`select * from wallets where id = ${wallet.id} for update`
    if (!current) return
    // A provider's explicit release clears its own operational block, whether
    // it came from a PIX_INFRACTION or another balance hold. A platform review
    // is different: no provider event can silently remove a human suspension.
    const providerBlock = !!current.blocked_at && !String(current.blocked_reason ?? '').startsWith('PLATFORM_REVIEW:')
    const clearProviderBlock = Number(remaining) <= 0 && providerBlock
    await tx`
      update wallets
      set status = ${clearProviderBlock && current.status === 'blocked' && current.kyc_status === 'approved' ? 'approved' : current.status},
          blocked_at = ${clearProviderBlock ? null : current.blocked_at},
          blocked_reason = ${clearProviderBlock ? null : current.blocked_reason},
          blocked_balance = ${Math.max(0, Number(remaining))},
          updated_at = now()
      where id = ${wallet.id}`
    if (summary.provider_payment_id) {
      await tx`
        update wallet_disputes set status = 'hold_released', updated_at = now()
        where wallet_id = ${wallet.id} and provider_payment_id = ${summary.provider_payment_id} and status = 'open'`
    }
    await tx`insert into wallet_audit_log ${tx({
      id: id('waud'), wallet_id: wallet.id, action: 'wallet.balance_unblocked',
      actor: 'provider:asaas', detail: tx.json({ event_id: eventId, amount: release, reason }),
    })}`
  })
}

async function syncWalletPaymentByProviderId(wallet: WalletRow, providerPaymentId: string, event: string, eventId: string) {
  const [payment] = await sql<any[]>`
    select * from payments where wallet_id = ${wallet.id} and provider_payment_id = ${providerPaymentId} limit 1`
  if (!payment) return false
  const route = await walletRouteFor(wallet)
  const remote = await getProvider(route.provider).retrieve(contextFor(route), providerPaymentId)
  const updated = await applyProviderUpdate(payment, {
    status: event === 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED' ? 'failed' : remote.status,
    fee: remote.fee,
    paidAt: remote.paidAt,
    endToEndId: remote.endToEndId,
    refunds: remote.refunds,
    amountRefunded: remote.amountRefunded,
    raw: { wallet_webhook_event: event, event_id: eventId },
  })
  await recordWalletPaymentMovements(wallet.id, updated.id)
  return true
}

async function syncWalletPayoutByProviderId(wallet: WalletRow, providerTransferId: string) {
  const [payout] = await sql<WalletPayoutRow[]>`
    select * from wallet_payouts where wallet_id = ${wallet.id} and provider_transfer_id = ${providerTransferId} limit 1`
  if (!payout) return false
  const route = await walletRouteFor(wallet)
  const transfers = getProvider(route.provider).payouts
  if (!transfers) return false
  await applyWalletPayoutUpdate(payout, await transfers.retrieve(contextFor(route), providerTransferId))
  return true
}

async function processWalletWebhookEvent(eventId: string) {
  const [entry] = await sql<WalletWebhookEventRow[]>`select * from wallet_webhook_events where id = ${eventId} limit 1`
  if (!entry || entry.processed_at) return { matched: !!entry?.wallet_id }
  await sql`update wallet_webhook_events set attempts = attempts + 1, last_error = null where id = ${eventId}`
  const summary = entry.payload
  const wallet = entry.wallet_id ? await rowById(entry.wallet_id) : await walletForWebhook(summary)
  if (!wallet) {
    await sql`update wallet_webhook_events set processed_at = now() where id = ${eventId}`
    return { matched: false }
  }
  if (!entry.wallet_id) {
    await sql`update wallet_webhook_events set wallet_id = ${wallet.id} where id = ${eventId}`
  }
  const name = entry.event
  if (name.startsWith('ACCOUNT_STATUS_')) {
    await syncWalletById(wallet.id, 'provider:asaas')
  } else if (name === 'BALANCE_VALUE_BLOCKED' || name === 'BALANCE_VALUE_UNBLOCKED') {
    await applyWalletBalanceHold(wallet, entry.id, name, summary)
  } else if (name.startsWith('TRANSFER_') && summary.provider_transfer_id) {
    await syncWalletPayoutByProviderId(wallet, summary.provider_transfer_id)
  } else if (name.startsWith('PAYMENT_') && summary.provider_payment_id) {
    await syncWalletPaymentByProviderId(wallet, summary.provider_payment_id, name, entry.id)
  }
  await sql`update wallet_webhook_events set processed_at = now(), last_error = null where id = ${eventId}`
  return { matched: true }
}

/**
 * Dedicated BaaS ingress. Unlike merchant webhook routes it identifies no
 * provider connection, stores no raw body, and has its own constant-time
 * token. A retry resumes an unprocessed inbox event rather than creating a
 * second movement.
 */
export async function receiveWalletAsaasWebhook(raw: string, token: string | undefined) {
  const config = walletAsaas()
  if (!config || !safeEqual(token ?? '', config.webhookToken)) return { accepted: false, duplicate: false }
  let payload: Record<string, unknown>
  try {
    const parsed = JSON.parse(raw)
    const candidate = object(parsed)
    if (!candidate) throw new Error('not object')
    payload = candidate
  } catch {
    throw badRequest('O webhook da Carteira não contém JSON válido.')
  }
  const eventId = text(payload.id, 255)
  const event = text(payload.event, 100)
  if (!eventId || !event) throw badRequest('O webhook da Carteira não contém um evento válido.')
  const summary = summarizeWalletWebhook(payload, event)
  const wallet = await walletForWebhook(summary)
  const [created] = await sql<WalletWebhookEventRow[]>`
    insert into wallet_webhook_events (id, wallet_id, provider_account_id, event, payload)
    values (${eventId}, ${wallet?.id ?? null}, ${summary.provider_account_id}, ${event}, ${sql.json(summary)})
    on conflict (id) do nothing
    returning *`
  const [stored] = created ? [created] : await sql<WalletWebhookEventRow[]>`
    select * from wallet_webhook_events where id = ${eventId} limit 1`
  if (!stored) throw new ApiError(503, 'api_error', 'Não foi possível registrar o webhook da Carteira.')
  if (stored.processed_at) return { accepted: true, duplicate: !created, matched: !!stored.wallet_id }
  try {
    const result = await processWalletWebhookEvent(eventId)
    return { accepted: true, duplicate: !created, ...result }
  } catch (error) {
    const message = error instanceof ProviderError ? `${error.code}: ${error.message}` : error instanceof Error ? error.message : 'erro desconhecido'
    await sql`
      update wallet_webhook_events set last_error = ${message.slice(0, 500)}
      where id = ${eventId}`.catch(() => null)
    throw error
  }
}

export async function syncOpenWalletPayouts(limit = 100) {
  const rows = await sql<{ org_id: string; mode: Mode; id: string }[]>`
    select w.org_id, w.mode, p.id
    from wallet_payouts p join wallets w on w.id = p.wallet_id
    where p.status in ('pending', 'processing') and p.provider_transfer_id is not null
      and p.created_at > now() - interval '30 days'
    order by p.created_at limit ${limit}`
  const results = await Promise.allSettled(rows.map((row) => syncWalletPayout(row.org_id, row.mode, row.id)))
  return { checked: rows.length, failed: results.filter((result) => result.status === 'rejected').length }
}

/** Daily BaaS repair: status/balance polling backs up webhooks; unknown transfer creation is never retried. */
export async function reconcileWallets(limit = 100) {
  const wallets = await sql<{ id: string }[]>`
    select id from wallets
    where credentials is not null and status not in ('closed', 'draft', 'creating', 'provisioning_uncertain')
    order by updated_at asc limit ${limit}`
  let synced = 0
  let failed = 0
  for (const wallet of wallets) {
    try {
      const row = await rowById(wallet.id)
      if (!row) continue
      await syncWalletById(row.id, 'system:reconciliation')
      await refreshWalletBalanceRow(row)
      synced++
    } catch (error) {
      failed++
      console.error(`[wallet ${wallet.id}] reconciliation failed`, error instanceof ProviderError ? `${error.code}` : (error as Error).message)
    }
  }
  const payouts = await syncOpenWalletPayouts(limit)
  const defenses = await defendOpenWalletMeds(Math.min(limit, 50))
  const cleaned = await sql`delete from wallet_webhook_events where expires_at < now()`
  return { checked: wallets.length, synced, failed, payouts, defenses, expired_events: cleaned.count }
}

function adminWalletRow(row: any) {
  return {
    id: row.id,
    organization: { id: row.org_id, name: row.organization_name ?? 'Empresa removida' },
    mode: row.mode,
    status: row.status,
    kyc_status: row.kyc_status,
    display_name: row.display_name,
    person_type: row.person_type,
    document_hint: row.document_hint,
    available_balance: num(row.available_balance),
    blocked_balance: num(row.blocked_balance),
    balance_checked_at: row.balance_checked_at,
    blocked_at: row.blocked_at,
    blocked_reason: row.blocked_reason,
    route_enabled: row.route_enabled ?? false,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

/** Private-operator listing: intentionally no API keys, KYC payloads or raw provider body. */
export async function listAdminWallets(input: { status?: string; q?: string; limit?: number } = {}) {
  const limit = Math.max(1, Math.min(100, input.limit ?? 50))
  const search = input.q?.trim() ? `%${input.q.trim().slice(0, 120)}%` : null
  const rows = await sql`
    select w.*, o.name as organization_name, r.enabled as route_enabled
    from wallets w
    join organizations o on o.id = w.org_id
    left join wallet_routing_accounts r on r.wallet_id = w.id
    where true
      ${input.status ? sql`and w.status = ${input.status}` : sql``}
      ${search ? sql`and (w.id ilike ${search} or w.display_name ilike ${search} or o.name ilike ${search} or w.document_hint ilike ${search})` : sql``}
    order by w.updated_at desc, w.id desc limit ${limit}`
  return rows.map(adminWalletRow)
}

export async function adminWalletDetail(walletId: string) {
  const row = await rowById(walletId)
  if (!row) throw notFound('Carteira')
  const [route, held, kyc, movements, holds, payouts, disputes, audits] = await Promise.all([
    walletRoutingAccountSnapshot(row.org_id, row.mode),
    heldBalance(row.id),
    sql`select status, source, detail, created_at from wallet_kyc_events where wallet_id = ${row.id} order by created_at desc limit 100`,
    sql<WalletMovementRow[]>`select * from wallet_movements where wallet_id = ${row.id} order by occurred_at desc, id desc limit 100`,
    sql<WalletHoldRow[]>`select * from wallet_holds where wallet_id = ${row.id} order by occurred_at desc, id desc limit 100`,
    sql<WalletPayoutRow[]>`select * from wallet_payouts where wallet_id = ${row.id} order by created_at desc, id desc limit 100`,
    sql<WalletDisputeRow[]>`select * from wallet_disputes where wallet_id = ${row.id} order by created_at desc, id desc limit 100`,
    sql`select action, actor, detail, created_at from wallet_audit_log where wallet_id = ${row.id} order by created_at desc limit 100`,
  ])
  const [org] = await sql`select name from organizations where id = ${row.org_id}`
  return {
    wallet: {
      ...adminWalletRow({ ...row, organization_name: org?.name, route_enabled: route?.enabled }),
      balance: { available: num(row.available_balance), held, blocked: num(row.blocked_balance), checked_at: row.balance_checked_at },
      routing: route,
    },
    kyc_events: kyc,
    movements: movements.map(serializeMovement),
    holds: holds.map(serializeHold),
    payouts: payouts.map(serializePayout),
    disputes: disputes.map(serializeDispute),
    audit: audits,
  }
}

export async function suspendWalletForReview(walletId: string, reason: string, actorUserId: string) {
  const detail = reason.trim().slice(0, 300)
  if (!detail) throw badRequest('Explique por que a Carteira será suspensa.', 'reason')
  const [updated] = await sql.begin(async (tx): Promise<WalletRow[]> => {
    const [current] = await tx<WalletRow[]>`select * from wallets where id = ${walletId} for update`
    if (!current) throw notFound('Carteira')
    if (current.status === 'closed') {
      throw new ApiError(409, 'conflict', 'Uma Carteira encerrada não pode ser suspensa por esta tela.')
    }
    if (current.blocked_at || current.status === 'blocked') {
      throw new ApiError(
        409,
        'conflict',
        String(current.blocked_reason ?? '').startsWith('PLATFORM_REVIEW:')
          ? 'Esta Carteira já está suspensa pela operação.'
          : 'Esta Carteira já tem um bloqueio da instituição. A suspensão administrativa não pode substituir esse bloqueio.',
      )
    }
    await tx`
      update wallet_routing_accounts set enabled = false, updated_at = now()
      where wallet_id = ${walletId}`
    await tx`insert into wallet_audit_log ${tx({
      id: id('waud'), wallet_id: walletId, action: 'wallet.operator_suspended', actor: `platform:${actorUserId}`,
      detail: tx.json({ reason: detail }),
    })}`
    return tx<WalletRow[]>`
      update wallets set status = 'blocked', blocked_at = now(), blocked_reason = ${`PLATFORM_REVIEW: ${detail}`}, updated_at = now()
      where id = ${walletId} returning *`
  })
  return updated
}

export async function reinstateWalletAfterReview(walletId: string, actorUserId: string) {
  await sql.begin(async (tx) => {
    const [current] = await tx<WalletRow[]>`select * from wallets where id = ${walletId} for update`
    if (!current) throw notFound('Carteira')
    if (!String(current.blocked_reason ?? '').startsWith('PLATFORM_REVIEW:')) {
      throw new ApiError(409, 'conflict', 'Esta Carteira não está em uma suspensão administrativa que possa ser removida por aqui.')
    }
    const [{ held }] = await tx`
      select coalesce(sum(case when action = 'blocked' then amount else -amount end), 0)::bigint as held
      from wallet_holds where wallet_id = ${walletId}`
    if (Number(held) > 0) {
      throw new ApiError(409, 'conflict', 'Ainda há saldo retido nesta Carteira. A retenção precisa ser liberada antes de remover a suspensão.')
    }
    await tx`
      update wallets set status = 'under_review', blocked_at = null, blocked_reason = null, updated_at = now()
      where id = ${walletId}`
    await tx`insert into wallet_audit_log ${tx({
      id: id('waud'), wallet_id: walletId, action: 'wallet.operator_reinstated', actor: `platform:${actorUserId}`,
      detail: tx.json({}),
    })}`
  })
  return syncWalletById(walletId, `platform:${actorUserId}`)
}
