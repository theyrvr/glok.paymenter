import { z } from 'zod'
import type { AuthCtx } from '../auth.js'
import { isValidDocument } from '../lib/br.js'
import { num, sql } from '../lib/db.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { describeError, digits, getProvider, logLine, PIX_KEY_TYPES, ProviderError, type PayoutDestination, type PayoutStatus, type PixKeyType, type ProviderPayout } from '../providers/index.js'
import { emit, type EventType } from './events.js'
import { contextFor, notificationUrl } from './payments.js'
import { envForMode, type AccountRow, type Mode } from './routing.js'

/**
 * Money out of a connected account: a saque to the account the merchant registered inside the provider, or a Pix
 * transfer to a key saved in Glok. What keeps it safe:
 * - by API key, only to a saved destination or to the provider's own registered account, and only when the owner
 *   turned API payouts on; restricted keys never reach this code
 * - a new destination waits an hour before it can receive money (live mode)
 * - a daily ceiling per company, checked under a lock so two requests can't both slip under it
 * - one Idempotency-Key per payout, and a payout the account didn't answer is never sent again blindly
 */

export const DEFAULT_DAILY_LIMIT = 500_000 // R$ 5.000,00
export const DESTINATION_DELAY_MIN = 60

const STATUS_EVENT: Record<PayoutStatus, EventType> = {
  pending: 'payout.updated', processing: 'payout.updated', paid: 'payout.paid', failed: 'payout.failed', canceled: 'payout.canceled',
}
const FINAL: PayoutStatus[] = ['paid', 'failed', 'canceled']

export const pixKeySchema = z.object({
  key_type: z.enum(PIX_KEY_TYPES as [PixKeyType, ...PixKeyType[]]),
  key: z.string().trim().min(3).max(140),
}).superRefine((v, ctx) => {
  const d = digits(v.key)
  const bad = (message: string) => ctx.addIssue({ code: 'custom', path: ['key'], message })
  if (v.key_type === 'cpf' && (d.length !== 11 || !isValidDocument(d))) bad('Esse CPF não é válido. Confira os números.')
  if (v.key_type === 'cnpj' && (d.length !== 14 || !isValidDocument(d))) bad('Esse CNPJ não é válido. Confira os números.')
  if (v.key_type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.key)) bad('Esse e-mail não parece certo.')
  if (v.key_type === 'phone' && !/^(55)?\d{10,11}$/.test(d)) bad('Escreva o celular com DDD, como (11) 91234-5678.')
  if (v.key_type === 'random' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.key)) bad('A chave aleatória tem o formato 123e4567-e89b-12d3-a456-426614174000.')
})

/** Keys are stored the way each type is compared: digits for documents and phones, lower case for e-mails */
export const normalizeKey = (type: PixKeyType, key: string) =>
  type === 'cpf' || type === 'cnpj' ? digits(key) : type === 'phone' ? digits(key).replace(/^55(?=\d{10,11}$)/, '') : type === 'email' ? key.trim().toLowerCase() : key.trim().toLowerCase()

/** Enough to recognize the key, not enough to read it back from a log or a webhook */
export function maskKey(type: PixKeyType, key: string) {
  if (type === 'cpf') return `***.${key.slice(3, 6)}.${key.slice(6, 9)}-**`
  if (type === 'cnpj') return `**.${key.slice(2, 5)}.${key.slice(5, 8)}/${key.slice(8, 12)}-**`
  if (type === 'phone') return `(${key.slice(0, 2)}) *****-${key.slice(-4)}`
  if (type === 'email') { const [u, d] = key.split('@'); return `${u.slice(0, 1)}***@${d}` }
  return `${key.slice(0, 4)}…${key.slice(-4)}`
}

export function serializePayout(p: any) {
  return {
    id: p.id, object: 'payout', mode: p.mode, status: p.status, amount: num(p.amount), fee: num(p.fee),
    provider: p.provider, provider_account_id: p.provider_account_id, provider_payout_id: p.provider_payout_id,
    destination: p.destination, destination_id: p.destination_id, subaccount_id: p.subaccount_id ?? null, description: p.description,
    /** True when the account didn't answer: check its dashboard before asking again */
    uncertain: p.uncertain, failure_code: p.failure_code, failure_reason: p.failure_reason, end_to_end_id: p.end_to_end_id,
    metadata: p.metadata, paid_at: p.paid_at, created_at: p.created_at, updated_at: p.updated_at,
  }
}

export function serializeDestination(d: any) {
  return {
    id: d.id, object: 'payout_destination', label: d.label, key_type: d.key_type, key: maskKey(d.key_type, d.pix_key),
    holder_name: d.holder_name, usable_at: d.usable_at, usable: new Date(d.usable_at).getTime() <= Date.now(), created_at: d.created_at,
  }
}

export async function payoutSettings(orgId: string) {
  const [o] = await sql`select payout_settings from organizations where id = ${orgId}`
  const s = o?.payout_settings ?? {}
  return { api_enabled: s.api_enabled === true, daily_limit: Number.isInteger(s.daily_limit) ? s.daily_limit : DEFAULT_DAILY_LIMIT }
}

export const createPayoutSchema = z.object({
  provider_account_id: z.string().min(1),
  amount: z.number().int().positive().max(100_000_000),
  /** "account": the account registered in the provider · or the id of a saved Pix key (pdst_…) */
  destination: z.union([
    z.object({ type: z.literal('account') }),
    z.object({ type: z.literal('pix_key'), destination_id: z.string().min(1) }),
  ]),
  description: z.string().max(140).optional(),
  metadata: z.record(z.string().max(40), z.string().max(500)).refine((m) => Object.keys(m).length <= 20, 'Envie no máximo 20 chaves em metadata.').default({}),
})

export async function createPayout(auth: AuthCtx, input: z.infer<typeof createPayoutSchema>, idempotencyKey: string) {
  const { orgId, mode } = auth
  if (!/^[\w.:-]{8,120}$/.test(idempotencyKey)) throw badRequest('Envie um cabeçalho Idempotency-Key único para cada saque (8 a 120 letras, números, ponto, hífen ou dois-pontos).', 'Idempotency-Key')
  const [replay] = await sql`select * from payouts where org_id = ${orgId} and idempotency_key = ${idempotencyKey}`
  if (replay) return serializePayout(replay)

  const settings = await payoutSettings(orgId)
  if (auth.via === 'api_key' && !settings.api_enabled) {
    throw new ApiError(403, 'permission', 'Saques pela API estão desligados. O dono da empresa pode ligar em Saques › Segurança.', { code: 'payouts_api_disabled' })
  }
  const [account] = await sql<AccountRow[]>`select * from provider_accounts where id = ${input.provider_account_id} and org_id = ${orgId}`
  if (!account) throw notFound('Conta')
  if (!account.enabled || account.environment !== envForMode(mode)) throw badRequest(`Essa conta não está ativa no modo ${mode === 'live' ? 'real' : 'de teste'}.`, 'provider_account_id')
  const adapter = getProvider(account.provider)
  const out = adapter.payouts
  if (!out) throw badRequest(`${adapter.name} não faz saques pela API. Saque pelo painel dela.`, 'provider_account_id')
  if (!out.destinations.includes(input.destination.type)) {
    throw badRequest(input.destination.type === 'account'
      ? `${adapter.name} não saca para a conta cadastrada nela pela API. Escolha uma chave Pix salva.`
      : `${adapter.name} só saca para a conta cadastrada no painel dela.`, 'destination')
  }
  if (out.minAmount && input.amount < out.minAmount) throw badRequest(`O valor mínimo de saque na ${adapter.name} é R$ ${(out.minAmount / 100).toFixed(2).replace('.', ',')}.`, 'amount')

  let destination: PayoutDestination = { type: 'account' }
  let snapshot: Record<string, unknown> = { type: 'account' }
  let destinationId: string | null = null
  if (input.destination.type === 'pix_key') {
    const [d] = await sql`select * from payout_destinations where id = ${input.destination.destination_id} and org_id = ${orgId} and disabled_at is null`
    if (!d) throw notFound('Chave Pix salva')
    if (mode === 'live' && new Date(d.usable_at).getTime() > Date.now()) {
      throw badRequest(`Essa chave foi cadastrada agora e fica liberada às ${new Date(d.usable_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}. É uma proteção para chaves novas.`, 'destination')
    }
    destination = { type: 'pix_key', keyType: d.key_type, key: d.pix_key, holderName: d.holder_name, holderDocument: d.holder_document }
    snapshot = { type: 'pix_key', key_type: d.key_type, key: maskKey(d.key_type, d.pix_key), label: d.label }
    destinationId = d.id
  }

  // Reserve the payout under a per-company lock: the daily ceiling and the Idempotency-Key are checked against
  // every other payout of this company, and only one request at a time gets here.
  const payout = await sql.begin(async (tx): Promise<{ row: any; replayed: boolean }> => {
    await tx`select pg_advisory_xact_lock(hashtext(${`payouts:${orgId}`}))`
    const [again] = await tx`select * from payouts where org_id = ${orgId} and idempotency_key = ${idempotencyKey}`
    if (again) return { row: again, replayed: true }
    const [{ used }] = await tx`select coalesce(sum(amount), 0)::bigint as used from payouts
      where org_id = ${orgId} and mode = ${mode} and status not in ('failed', 'canceled') and created_at > now() - interval '24 hours'`
    if (Number(used) + input.amount > settings.daily_limit) {
      const left = Math.max(0, settings.daily_limit - Number(used))
      throw new ApiError(422, 'invalid_request', `Esse saque passa do limite de 24 horas da empresa. Ainda dá para sacar R$ ${(left / 100).toFixed(2).replace('.', ',')}. O dono pode mudar o limite em Saques › Segurança.`, { code: 'limit_exceeded', param: 'amount' })
    }
    const row = {
      id: id('po'), org_id: orgId, mode, status: 'pending', amount: input.amount, provider: account.provider, provider_account_id: account.id,
      destination: snapshot as any, destination_id: destinationId, description: input.description ?? null, idempotency_key: idempotencyKey,
      requested_by: auth.via === 'api_key' ? `key:${auth.apiKeyId}` : `user:${auth.userId}`, metadata: input.metadata as any,
    }
    const [created] = await tx`insert into payouts ${tx(row)} returning *`
    return { row: created, replayed: false }
  })
  if (payout.replayed) return serializePayout(payout.row)
  await emit(orgId, 'payout.created', serializePayout(payout.row))

  let res: ProviderPayout
  try {
    res = await out.create(contextFor(account), {
      reference: payout.row.id, amount: input.amount, destination, description: input.description,
      idempotencyKey: payout.row.id, notificationUrl: notificationUrl(account),
    })
  } catch (e) {
    const err = e instanceof ProviderError ? e : new ProviderError(account.provider, (e as Error).message, true)
    console.error(`[payout ${payout.row.id}]`, logLine(err))
    // The account may have sent the money and lost the answer (timeout, 5xx): the payout stays open and marked
    // uncertain. It is only asked again with the same key where the account guarantees that returns the same transfer.
    const uncertain = ['timeout', 'provider_unavailable', 'rate_limited', 'unknown'].includes(err.code) && !(err.status && err.status >= 400 && err.status < 500)
    const [row] = await sql`update payouts set status = ${uncertain ? 'processing' : 'failed'}, uncertain = ${uncertain},
      failure_code = ${err.code}, failure_reason = ${uncertain
        ? `${adapter.name} não confirmou o envio. Não repita o saque: a Glok consulta de novo e, se não der, confira o extrato da conta.`
        : describeError(err, adapter.name)}, updated_at = now()
      where id = ${payout.row.id} returning *`
    const serialized = serializePayout(row)
    await emit(orgId, uncertain ? 'payout.updated' : 'payout.failed', serialized)
    if (!uncertain) throw new ApiError(err.status === 401 || err.status === 403 ? 502 : 422, 'provider_error', describeError(err, adapter.name), { code: err.code, details: { payout: serialized } })
    return serialized
  }
  return serializePayout(await applyPayoutUpdate(payout.row, res))
}

/** Record what the account says about a payout. Final states don't move back, except a paid transfer returned later. */
export async function applyPayoutUpdate(payout: any, res: ProviderPayout) {
  const [updated] = await sql.begin(async (tx): Promise<any[]> => {
    const [cur] = await tx`select * from payouts where id = ${payout.id} for update`
    const moves = cur.status === res.status ? false : !FINAL.includes(cur.status) || (cur.status === 'paid' && res.status === 'failed')
    const status = moves ? res.status : cur.status
    const rows = await tx`
      update payouts set status = ${status}, provider_payout_id = coalesce(provider_payout_id, ${res.providerPayoutId}),
        fee = coalesce(${res.fee ?? null}, fee), uncertain = false,
        failure_reason = ${status === 'failed' ? res.failureReason ?? cur.failure_reason ?? 'A conta recusou o envio.' : null},
        failure_code = ${status === 'failed' ? cur.failure_code ?? 'unknown' : null},
        end_to_end_id = coalesce(${res.endToEndId ?? null}, end_to_end_id),
        paid_at = ${status === 'paid' ? cur.paid_at ?? (res.paidAt ? new Date(res.paidAt) : new Date()) : cur.paid_at},
        updated_at = now()
      where id = ${payout.id} returning *`
    return rows.map((r) => ({ ...r, previous_status: cur.status, was_uncertain: cur.uncertain }))
  })
  const { previous_status, was_uncertain, ...row } = updated
  if (row.status !== previous_status || was_uncertain) await emit(row.org_id, STATUS_EVENT[row.status as PayoutStatus], serializePayout(row), { provider: row.provider })
  return row
}

export async function syncPayout(orgId: string, payoutId: string) {
  const [p] = await sql`select * from payouts where id = ${payoutId} and org_id = ${orgId}`
  if (!p) throw notFound('Saque')
  const [a] = await sql<AccountRow[]>`select * from provider_accounts where id = ${p.provider_account_id}`
  if (!a) throw badRequest('A conta desse saque foi desconectada. Confira pelo painel dela.')
  const adapter = getProvider(a.provider)
  if (p.subaccount_id) {
    // loaded here: subaccounts.ts builds its schemas from this module
    const { retrieveSubaccountWithdrawal } = await import('./subaccounts.js')
    try {
      const res = await retrieveSubaccountWithdrawal(p)
      return res ? await applyPayoutUpdate(p, res) : p
    } catch (e) {
      if (e instanceof ProviderError) throw new ApiError(502, 'provider_error', describeError(e, adapter.name), { code: e.code })
      throw e
    }
  }
  if (!adapter.payouts) return p
  try {
    if (p.provider_payout_id) return await applyPayoutUpdate(p, await adapter.payouts.retrieve(contextFor(a), p.provider_payout_id))
    // No id yet: the create call never answered. Asking again is safe only where the same key returns the same transfer.
    if (p.uncertain && adapter.payouts.idempotent) {
      const destination: PayoutDestination = p.destination.type === 'account' ? { type: 'account' } : await savedDestination(p.destination_id)
      return await applyPayoutUpdate(p, await adapter.payouts.create(contextFor(a), {
        reference: p.id, amount: Number(p.amount), destination, description: p.description, idempotencyKey: p.id, notificationUrl: notificationUrl(a),
      }))
    }
    return p
  } catch (e) {
    if (e instanceof ProviderError) throw new ApiError(502, 'provider_error', describeError(e, adapter.name), { code: e.code })
    throw e
  }
}

async function savedDestination(destinationId: string | null): Promise<PayoutDestination> {
  const [d] = destinationId ? await sql`select * from payout_destinations where id = ${destinationId}` : []
  if (!d) throw badRequest('A chave Pix desse saque foi removida. Confira o envio pelo painel da conta.')
  return { type: 'pix_key', keyType: d.key_type, key: d.pix_key, holderName: d.holder_name, holderDocument: d.holder_document }
}

/** Open payouts are asked again until they settle (daily cron, and the webhook in between) */
export async function syncOpenPayouts(limit = 200) {
  const rows = await sql`select org_id, id from payouts where status in ('pending', 'processing') and created_at > now() - interval '30 days' order by created_at limit ${limit}`
  const results = await Promise.allSettled(rows.map((r) => syncPayout(r.org_id, r.id)))
  return { checked: rows.length, failed: results.filter((r) => r.status === 'rejected').length }
}

/** A payout event from an account's webhook. Only payouts Glok created are matched; anything else is just logged. */
export async function applyPayoutEvent(account: AccountRow, res: ProviderPayout, raw: unknown) {
  const [p] = await sql`select * from payouts where provider_account_id = ${account.id} and provider_payout_id = ${res.providerPayoutId}`
  if (!p) {
    await emit(account.org_id, 'ping', { note: 'payout webhook for a transfer not made through Glok', provider_payout_id: res.providerPayoutId }, { provider: account.provider, raw })
    return null
  }
  return applyPayoutUpdate(p, res)
}

export async function balances(orgId: string, mode: Mode) {
  const accounts = await sql<AccountRow[]>`select * from provider_accounts where org_id = ${orgId} and environment = ${envForMode(mode)} and enabled order by priority, created_at`
  return Promise.all(accounts.map(async (a) => {
    const adapter = getProvider(a.provider)
    const base = {
      provider_account_id: a.id, provider: a.provider, label: a.label,
      payouts: adapter.payouts ? { destinations: adapter.payouts.destinations, min_amount: adapter.payouts.minAmount ?? null, fee_mode: adapter.payouts.feeMode } : null,
    }
    if (!adapter.balance) return { ...base, balance: null, error: null }
    try {
      return { ...base, balance: await adapter.balance(contextFor(a)), error: null }
    } catch (e) {
      return { ...base, balance: null, error: e instanceof ProviderError ? describeError(e, adapter.name) : 'Não deu para consultar o saldo agora.' }
    }
  }))
}
