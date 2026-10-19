import { z } from 'zod'
import { actorOf, type AuthCtx } from '../auth.js'
import { isValidDocument, isValidPhone } from '../lib/br.js'
import { sql } from '../lib/db.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { subaccountCredentials, subaccountCredentialsOf } from '../lib/secrets.js'
import {
  describeError, digits, getProvider, logLine, ProviderError, type ProviderAdapter, type ProviderPayout, type ProviderSubaccount,
  type SubaccountField, type SubaccountInput, type SubaccountRef,
} from '../providers/index.js'
import { emit } from './events.js'
import { addressSchema, contextFor } from './payments.js'
import { pixKeySchema, payoutSettings, serializePayout, applyPayoutUpdate } from './payouts.js'
import { envForMode, type AccountRow, type Mode } from './routing.js'

/**
 * Subaccounts: sellers, partners or branches that receive part of a sale. Each one lives inside one connected account
 * (a Pagar.me recebedor, an Asaas subconta, a Woovi subconta) and a payment made through that account can send it a
 * part (split). What keeps it safe:
 * - restricted API keys never reach these routes, nor send splits
 * - a withdrawal only goes to the subaccount's own bank account or Pix key, registered at the provider at creation
 * - every new subaccount is announced to the company's webhooks (subaccount.created)
 */

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a data no formato AAAA-MM-DD.')
const document = z.string().max(24).refine((d) => isValidDocument(d), 'Esse CPF ou CNPJ não é válido. Confira os números.')
const phone = z.string().max(24).refine((p) => isValidPhone(p), 'Escreva o celular com DDD, como (11) 91234-5678.')

const personSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().max(254).email('Esse e-mail não parece certo.').optional(),
  document,
  phone: phone.optional(),
  birthdate: date.optional(),
  mother_name: z.string().trim().max(120).optional(),
  occupation: z.string().trim().max(80).optional(),
  monthly_income: z.number().int().min(0).max(100_000_000_00).optional(),
})

export const createSubaccountSchema = personSchema.extend({
  provider_account_id: z.string().min(1),
  type: z.enum(['individual', 'company']).optional(),
  address: addressSchema.optional(),
  bank_account: z.object({
    holder_name: z.string().trim().min(2).max(120).optional(),
    bank: z.string().regex(/^\d{3}$/, 'Use o código do banco com 3 números, como 341.'),
    branch: z.string().regex(/^\d{1,5}$/, 'A agência tem até 5 números, sem o dígito.'),
    branch_digit: z.string().regex(/^\w?$/).optional(),
    account: z.string().regex(/^\d{1,13}$/, 'A conta tem até 13 números, sem o dígito.'),
    account_digit: z.string().regex(/^\w{1,2}$/, 'Informe o dígito da conta.'),
    type: z.enum(['checking', 'savings']).default('checking'),
  }).optional(),
  pix_key: pixKeySchema.optional(),
  company: z.object({
    trading_name: z.string().trim().max(120).optional(),
    company_type: z.string().trim().max(40).optional(),
    founding_date: date.optional(),
    annual_revenue: z.number().int().min(0).max(1_000_000_000_00).optional(),
  }).optional(),
  partner: personSchema.optional(),
  transfer_interval: z.enum(['daily', 'weekly', 'monthly']).optional(),
  metadata: z.record(z.string().max(40), z.string().max(500)).refine((m) => Object.keys(m).length <= 20, 'Envie no máximo 20 chaves em metadata.').default({}),
})
export type CreateSubaccountInput = z.infer<typeof createSubaccountSchema>

const FIELD_LABEL: Record<SubaccountField, string> = {
  email: 'e-mail', phone: 'celular', birthdate: 'data de nascimento', mother_name: 'nome da mãe', occupation: 'profissão',
  monthly_income: 'renda ou faturamento mensal', address: 'endereço completo', zip: 'CEP', bank_account: 'conta bancária', pix_key: 'chave Pix',
  trading_name: 'razão social', company_type: 'tipo de empresa', founding_date: 'data de abertura', annual_revenue: 'faturamento anual',
  partner: 'dados do sócio administrador',
}

function has(input: CreateSubaccountInput, f: SubaccountField) {
  const a = input.address
  switch (f) {
    case 'address': return !!(a?.street && a.number && a.neighborhood && a.city && a.state && a.zip)
    case 'zip': return (a?.zip ?? '').replace(/\D/g, '').length === 8
    case 'bank_account': return !!input.bank_account
    case 'pix_key': return !!input.pix_key
    case 'trading_name': return !!input.company?.trading_name
    case 'company_type': return !!input.company?.company_type
    case 'founding_date': return !!input.company?.founding_date
    case 'annual_revenue': return input.company?.annual_revenue != null
    case 'partner': return !!(input.partner?.birthdate && input.partner.email)
    default: return input[f] != null && input[f] !== ''
  }
}

export function serializeSubaccount(s: any) {
  return {
    id: s.id, object: 'subaccount', mode: s.mode, status: s.status, status_detail: s.status_detail,
    provider: s.provider, provider_account_id: s.provider_account_id, provider_subaccount_id: s.provider_subaccount_id,
    type: s.type, name: s.name, document: s.document, email: s.email, details: s.details, metadata: s.metadata,
    created_at: s.created_at, updated_at: s.updated_at,
  }
}

const refOf = (s: any): SubaccountRef => ({ providerSubaccountId: s.provider_subaccount_id, splitRef: s.split_ref, credentials: subaccountCredentialsOf(s) })

/** The subaccount, its connected account and what the provider can do with it */
async function load(orgId: string, subaccountId: string) {
  const [s] = await sql`select * from subaccounts where id = ${subaccountId} and org_id = ${orgId}`
  if (!s) throw notFound('Subconta')
  const [account] = s.provider_account_id ? await sql<AccountRow[]>`select * from provider_accounts where id = ${s.provider_account_id}` : []
  if (!account) throw badRequest('A conta dessa subconta foi desconectada. Conecte a conta de novo para mexer nela.')
  const adapter = getProvider(account.provider)
  if (!adapter.subaccounts) throw badRequest(`${adapter.name} não tem subcontas pela API.`)
  return { s, account, adapter, sub: adapter.subaccounts }
}

const providerFailure = (e: unknown, adapter: ProviderAdapter) => {
  if (!(e instanceof ProviderError)) return e
  return new ApiError(e.status === 401 || e.status === 403 ? 502 : 422, 'provider_error', describeError(e, adapter.name), { code: e.code })
}

export async function createSubaccount(auth: AuthCtx, input: CreateSubaccountInput) {
  const [account] = await sql<AccountRow[]>`select * from provider_accounts where id = ${input.provider_account_id} and org_id = ${auth.orgId}`
  if (!account) throw notFound('Conta')
  if (!account.enabled || account.environment !== envForMode(auth.mode)) throw badRequest(`Essa conta não está ativa no modo ${auth.mode === 'live' ? 'real' : 'de teste'}.`, 'provider_account_id')
  const adapter = getProvider(account.provider)
  const sub = adapter.subaccounts
  if (!sub) throw badRequest(`${adapter.name} não cria subcontas pela API. Use uma conta Pagar.me, Asaas, Woovi, Wyvi Pay ou Pagmaster.`, 'provider_account_id')

  const doc = digits(input.document)
  const type = input.type ?? (doc.length === 14 ? 'company' : 'individual')
  if ((type === 'company') !== (doc.length === 14)) throw badRequest(type === 'company' ? 'Empresa usa CNPJ.' : 'Pessoa física usa CPF.', 'document')
  if (sub.types && !sub.types.includes(type)) throw badRequest(`${adapter.name} só cria subcontas de ${sub.types.includes('individual') ? 'pessoa física (CPF)' : 'empresa (CNPJ)'} pela API.`, 'document')
  const missing = sub.requires[type].filter((f) => !has(input, f))
  if (missing.length) throw badRequest(`${adapter.name} precisa de ${missing.map((f) => FIELD_LABEL[f]).join(', ')} para criar a subconta.`, missing[0])
  const [dup] = await sql`select id from subaccounts where org_id = ${auth.orgId} and provider_account_id = ${account.id} and document = ${doc} and status not in ('refused', 'inactive')`
  if (dup) throw new ApiError(409, 'conflict', `Esse CPF/CNPJ já tem uma subconta nessa conta (${dup.id}).`, { param: 'document' })

  const ref = { id: id('sub'), org_id: auth.orgId }
  const person = (p: z.infer<typeof personSchema>) => ({
    name: p.name, email: p.email ?? null, document: digits(p.document), phone: p.phone ?? null, birthdate: p.birthdate ?? null,
    motherName: p.mother_name ?? null, occupation: p.occupation ?? null, monthlyIncome: p.monthly_income ?? null,
  })
  const payload: SubaccountInput = {
    ...person(input), reference: ref.id, type, address: input.address ?? null,
    bankAccount: input.bank_account ? {
      holderName: input.bank_account.holder_name ?? input.name, holderDocument: doc, bank: input.bank_account.bank, branch: input.bank_account.branch,
      branchDigit: input.bank_account.branch_digit ?? null, account: input.bank_account.account, accountDigit: input.bank_account.account_digit, type: input.bank_account.type,
    } : null,
    pixKey: input.pix_key ? { keyType: input.pix_key.key_type, key: input.pix_key.key } : null,
    company: input.company ? { tradingName: input.company.trading_name ?? null, companyType: input.company.company_type ?? null, foundingDate: input.company.founding_date ?? null, annualRevenue: input.company.annual_revenue ?? null } : null,
    partner: input.partner ? person(input.partner) : null,
    transferInterval: input.transfer_interval ?? null,
  }

  let res: ProviderSubaccount
  try {
    res = await sub.create(contextFor(account), payload)
  } catch (e) {
    console.error(`[subaccount ${ref.id}]`, logLine(e))
    throw providerFailure(e, adapter)
  }
  const row = {
    ...ref, mode: auth.mode, provider: account.provider, provider_account_id: account.id,
    provider_subaccount_id: res.providerSubaccountId, split_ref: res.splitRef, type, name: input.name, document: doc, email: input.email ?? null,
    status: res.status, status_detail: res.statusDetail ?? null, details: (res.details ?? {}) as any,
    credentials: res.credentials ? subaccountCredentials.seal(ref, res.credentials) : null,
    metadata: input.metadata as any, created_by: actorOf(auth),
  }
  const [created] = await sql`insert into subaccounts ${sql(row)} returning *`
  const out = serializeSubaccount(created)
  await emit(auth.orgId, 'subaccount.created', out, { provider: account.provider })
  return out
}

/** Read the subaccount back from the provider; announces only real changes */
export async function syncSubaccount(orgId: string, subaccountId: string) {
  const { s, account, adapter, sub } = await load(orgId, subaccountId)
  let res: ProviderSubaccount
  try { res = await sub.retrieve(contextFor(account), refOf(s)) } catch (e) { throw providerFailure(e, adapter) }
  const details = res.details ? { ...s.details, ...res.details } : s.details
  const [u] = await sql`update subaccounts set status = ${res.status}, status_detail = ${res.statusDetail ?? null}, details = ${sql.json(details)}, updated_at = now()
    where id = ${s.id} returning *`
  if (u.status !== s.status) await emit(orgId, 'subaccount.updated', serializeSubaccount(u), { provider: account.provider })
  return u
}

/** A subaccount event from an account's webhook */
export async function applySubaccountEvent(account: AccountRow, providerSubaccountId: string) {
  const [s] = await sql`select id from subaccounts where provider_account_id = ${account.id} and provider_subaccount_id = ${providerSubaccountId}`
  if (s) await syncSubaccount(account.org_id, s.id)
}

/** Subaccounts still under review are asked again daily (and on their webhook in between) */
export async function syncPendingSubaccounts(limit = 200) {
  const rows = await sql`select org_id, id from subaccounts where status = 'pending' and created_at > now() - interval '60 days' order by updated_at limit ${limit}`
  const results = await Promise.allSettled(rows.map((r) => syncSubaccount(r.org_id, r.id)))
  return { checked: rows.length, failed: results.filter((r) => r.status === 'rejected').length }
}

export async function onboardingLink(orgId: string, subaccountId: string) {
  const { s, account, adapter, sub } = await load(orgId, subaccountId)
  if (!sub.onboardingLink) throw badRequest(`${adapter.name} não tem link de cadastro: a subconta já fica ativa ao ser criada.`)
  try {
    const link = await sub.onboardingLink(contextFor(account), refOf(s))
    return { url: link.url, expires_at: link.expiresAt ?? null, qr_code_base64: link.qrCodeBase64 ?? null }
  } catch (e) { throw providerFailure(e, adapter) }
}

export async function subaccountBalance(orgId: string, subaccountId: string) {
  const { s, account, adapter, sub } = await load(orgId, subaccountId)
  if (!sub.balance) return { balance: null, withdraw: null, error: null }
  const withdraw = sub.withdraw ? { full_balance_only: !!sub.withdraw.fullBalanceOnly, min_amount: sub.withdraw.minAmount ?? null, fee_mode: sub.withdraw.feeMode } : null
  try {
    return { balance: await sub.balance(contextFor(account), refOf(s)), withdraw, error: null }
  } catch (e) {
    return { balance: null, withdraw, error: e instanceof ProviderError ? describeError(e, adapter.name) : 'Não deu para consultar o saldo agora.' }
  }
}

export const withdrawSchema = z.object({
  /** Ignored where the provider only withdraws the whole balance (Woovi) */
  amount: z.number().int().positive().max(100_000_000).optional(),
  description: z.string().max(140).optional(),
})

/**
 * Money from a subaccount to its own registered destination. It never goes anywhere the caller chooses, so the
 * company's daily ceiling (meant for transfers to third parties) doesn't count it; API keys still need payouts by API on.
 */
export async function withdrawSubaccount(auth: AuthCtx, subaccountId: string, input: z.infer<typeof withdrawSchema>, idempotencyKey: string) {
  if (!/^[\w.:-]{8,120}$/.test(idempotencyKey)) throw badRequest('Envie um cabeçalho Idempotency-Key único para cada saque (8 a 120 letras, números, ponto, hífen ou dois-pontos).', 'Idempotency-Key')
  const [replay] = await sql`select * from payouts where org_id = ${auth.orgId} and idempotency_key = ${idempotencyKey}`
  if (replay) return serializePayout(replay)
  if (auth.via !== 'session' && !(await payoutSettings(auth.orgId)).api_enabled) {
    throw new ApiError(403, 'permission', 'Saques pela API estão desligados. O dono da empresa pode ligar em Saques › Segurança.', { code: 'payouts_api_disabled' })
  }
  const { s, account, adapter, sub } = await load(auth.orgId, subaccountId)
  if (s.mode !== auth.mode) throw notFound('Subconta')
  const out = sub.withdraw
  if (!out) throw badRequest(`${adapter.name} não saca de subcontas pela API. O titular saca pelo app ${adapter.name}.`)
  if (s.status !== 'active') throw badRequest('A subconta só saca depois de aprovada. Atualize a situação dela ou envie o link de cadastro ao titular.')

  let amount = input.amount ?? 0
  if (out.fullBalanceOnly) {
    const b = await sub.balance?.(contextFor(account), refOf(s)).catch(() => null)
    if (!b?.available) throw badRequest('A subconta não tem saldo para sacar.', 'amount')
    amount = b.available
  }
  if (!amount) throw badRequest('Informe o valor do saque.', 'amount')
  if (out.minAmount && amount < out.minAmount) throw badRequest(`O valor mínimo de saque na ${adapter.name} é R$ ${(out.minAmount / 100).toFixed(2).replace('.', ',')}.`, 'amount')

  const row = {
    id: id('po'), org_id: auth.orgId, mode: auth.mode, status: 'pending', amount, provider: account.provider, provider_account_id: account.id,
    subaccount_id: s.id, destination: { type: 'subaccount', subaccount_id: s.id, label: s.name } as any, description: input.description ?? null,
    idempotency_key: idempotencyKey, requested_by: actorOf(auth), metadata: {} as any,
  }
  let created: any
  try {
    [created] = await sql`insert into payouts ${sql(row)} returning *`
  } catch (e) {
    // two requests with the same key at once: the second answers with the first
    if ((e as { code?: string }).code === '23505') return serializePayout((await sql`select * from payouts where org_id = ${auth.orgId} and idempotency_key = ${idempotencyKey}`)[0])
    throw e
  }
  await emit(auth.orgId, 'payout.created', serializePayout(created))

  let res: ProviderPayout
  try {
    res = await out.create(contextFor(account), refOf(s), { reference: created.id, amount, idempotencyKey: created.id })
  } catch (e) {
    const err = e instanceof ProviderError ? e : new ProviderError(account.provider, (e as Error).message, true)
    console.error(`[payout ${created.id}]`, logLine(err))
    const uncertain = ['timeout', 'provider_unavailable', 'rate_limited', 'unknown'].includes(err.code) && !(err.status && err.status >= 400 && err.status < 500)
    const [u] = await sql`update payouts set status = ${uncertain ? 'processing' : 'failed'}, uncertain = ${uncertain}, failure_code = ${err.code},
      failure_reason = ${uncertain ? `${adapter.name} não confirmou o saque. Não repita: confira o extrato da subconta.` : describeError(err, adapter.name)}, updated_at = now()
      where id = ${created.id} returning *`
    const serialized = serializePayout(u)
    await emit(auth.orgId, uncertain ? 'payout.updated' : 'payout.failed', serialized)
    if (!uncertain) throw new ApiError(err.status === 401 || err.status === 403 ? 502 : 422, 'provider_error', describeError(err, adapter.name), { code: err.code, details: { payout: serialized } })
    return serialized
  }
  return serializePayout(await applyPayoutUpdate(created, res))
}

/** The state of a subaccount withdrawal, for syncPayout */
export async function retrieveSubaccountWithdrawal(payout: any): Promise<ProviderPayout | null> {
  if (!payout.provider_payout_id) return null
  const { s, account, sub } = await load(payout.org_id, payout.subaccount_id)
  if (!sub.withdraw?.retrieve) return null
  return sub.withdraw.retrieve(contextFor(account), refOf(s), payout.provider_payout_id)
}
