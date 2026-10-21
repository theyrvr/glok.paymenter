import { z } from 'zod'
import type { AuthCtx } from '../auth.js'
import { sql } from '../lib/db.js'
import { badRequest } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { maskKey, normalizeKey, pixKeySchema } from '../lib/pixkey.js'
import { describeError, getProvider, logLine, ProviderError, providers, type PixKeyType, type SplitPart } from '../providers/index.js'
import type { AccountRow } from './routing.js'
import { serializeFee } from './serialize.js'

/*
 * The app's fee (application fee), for whoever builds on SuyPay with OAuth: a Discord sales bot, a store plugin, a
 * marketplace. The developer sets fixed cents + a percentage, and where they receive it at each provider. A company
 * sees the fee on the consent page and accepts it with the rest; the grant keeps what was accepted.
 *
 * On each payment the app creates, the fee is one more part of the provider's split: the merchant's own account
 * sends it straight to the developer's account at that provider (Asaas walletId, Efí account). SuyPay never holds
 * the money. A provider that can't split that way but sends Pix by API to any key (WyviPay, Pagmaster, InvictusPay,
 * ClownPay...) pays it as a Pix from the merchant's account to the developer's key once the sale is paid (`pix`): a payout of the company,
 * listed in its Saques like any other. An account that can do neither is skipped (`required`, the default: the
 * app only sells where it is paid) or charges without the fee, which then shows as "skipped".
 *
 * What the company pays is never more than it accepted: the lower of the grant's terms and the app's current ones.
 * An app may ask for less on one payment (`application_fee_amount`), never more.
 */

export const MAX_PERCENT = 20
export const MAX_FIXED = 100_000

export const appFeeSchema = z.object({
  /** Cents per sale */
  fixed: z.number().int().min(0).max(MAX_FIXED, 'A parte fixa vai até R$ 1.000,00.'),
  /** Of the sale, up to two decimals */
  percent: z.number().min(0).max(MAX_PERCENT, `O percentual vai até ${MAX_PERCENT}%.`).multipleOf(0.01),
  /** true: only accounts that can pay the fee take the app's sales. false: the others charge without it. */
  required: z.boolean().default(true),
  /** Where the developer receives, by provider id: { asaas: "<walletId>", efi: "<CPF ou CNPJ>:<conta>" } */
  receivers: z.record(z.string(), z.string().trim().min(1).max(200)).default({}),
  /** The developer's Pix key, for the accounts that can't split: the fee goes as a Pix after the sale is paid */
  pix: pixKeySchema.nullable().default(null),
}).superRefine((f, ctx) => {
  if (!f.fixed && !f.percent) ctx.addIssue({ code: 'custom', message: 'Informe a parte fixa, o percentual ou os dois. Para não cobrar, envie fee: null.', path: ['fixed'] })
  for (const [provider, ref] of Object.entries(f.receivers)) {
    const ext = providers[provider]?.split?.external
    if (!ext) ctx.addIssue({ code: 'custom', message: `${providers[provider]?.name ?? provider} não divide uma venda com uma conta de fora: não dá para receber a taxa por ela.`, path: ['receivers', provider] })
    else if (!ext.pattern.test(ref)) ctx.addIssue({ code: 'custom', message: `Esse não parece um ${ext.label}.`, path: ['receivers', provider] })
  }
})
export type AppFee = z.infer<typeof appFeeSchema>
export type FeeTerms = Pick<AppFee, 'fixed' | 'percent'>

/** What a payment of `amount` cents gives the app under these terms */
export const feeFor = (t: FeeTerms | null | undefined, amount: number) => (t ? t.fixed + Math.round((amount * t.percent) / 100) : 0)

/** "R$ 0,50 + 1,5%", the way the consent page and the panel say it */
export function describeFee(t: FeeTerms | null | undefined) {
  if (!t || (!t.fixed && !t.percent)) return null
  const fixed = t.fixed ? (t.fixed / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : null
  const pct = t.percent ? `${t.percent.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%` : null
  return [fixed, pct].filter(Boolean).join(' + ')
}

/** For the app's form: where the developer receives by split, and the providers that send the fee by Pix instead */
export const feeProviders = () => {
  const all = Object.values(providers).filter((p) => p.id !== 'sandbox')
  return {
    split: all.filter((p) => p.split?.external).map((p) => ({ id: p.id, name: p.name, label: p.split!.external!.label, hint: p.split!.external!.hint })),
    pix: all.filter((p) => !p.split?.external && p.payouts?.destinations.includes('pix_key')).map((p) => p.name),
  }
}

/**
 * Stored on the payment. Its status is read from the payment's (serializeFee), never kept in two places, except the
 * Pix sent to the developer (`via: 'pix'`), which is a payout of its own: `transfer` follows it (applyPayoutUpdate).
 */
export type StoredAppFee = {
  app_id: string; grant_id: string; app_name: string; amount: number; required: boolean; provider?: string | null; skipped?: string | null
  via?: 'split' | 'pix' | null
  transfer?: { payout_id: string; status: string; attempts: number; reason?: string | null } | null
}

/** Where the developer receives: at each provider in the split, and by Pix where there is no split */
export type FeeReceivers = { split: Record<string, string>; pix: { keyType: PixKeyType; key: string } | null }

/**
 * The fee of a payment about to be created. Only an app (OAuth) has one; `override` is the app's
 * application_fee_amount for this payment, at most what the company accepted.
 */
export async function feeForPayment(a: AuthCtx, amount: number, override?: number): Promise<StoredAppFee | null> {
  if (a.via !== 'oauth') {
    if (override != null) throw badRequest('application_fee_amount é só para apps OAuth: é a taxa do app sobre a venda que ele cria.', 'application_fee_amount')
    return null
  }
  const [g] = await sql`select g.id, g.fee as agreed, a.id as app_id, a.name, a.fee from oauth_grants g join oauth_apps a on a.id = g.app_id where g.id = ${a.grantId!}`
  if (!g?.fee || !g.agreed) {
    if (override) throw badRequest('Esta empresa não aceitou nenhuma taxa deste app. Defina a taxa no app e peça para a empresa autorizar de novo.', 'application_fee_amount')
    return null
  }
  const max = Math.min(feeFor(g.agreed, amount), feeFor(g.fee, amount))
  if (override != null && override > max) throw badRequest(`A taxa deste app nesta venda vai até ${(max / 100).toFixed(2).replace('.', ',')} (o que a empresa aceitou: ${describeFee(g.agreed)}).`, 'application_fee_amount')
  const fee = override ?? max
  if (fee <= 0) return null
  if (fee >= amount) throw badRequest('A taxa do app precisa ser menor que o valor da venda.', 'application_fee_amount')
  return { app_id: g.app_id, grant_id: g.id, app_name: g.name, amount: fee, required: g.fee.required !== false }
}

/** Where the developer receives at the providers they set (test mode: the sandbox always works) */
export async function feeReceivers(fee: StoredAppFee | null | undefined): Promise<FeeReceivers | null> {
  if (!fee) return null
  const [a] = await sql`select fee from oauth_apps where id = ${fee.app_id}`
  const pix = a?.fee?.pix
  return { split: { sandbox: `app:${fee.app_id}`, ...(a?.fee?.receivers ?? {}) }, pix: pix?.key ? { keyType: pix.key_type, key: pix.key } : null }
}

/** The split part that pays the app on this account, or null when the account can't */
export function feePart(fee: StoredAppFee | null | undefined, receivers: FeeReceivers | null, account: Pick<AccountRow, 'provider'>, method: string): SplitPart | null {
  if (!fee || !receivers) return null
  const split = getProvider(account.provider).split
  const ref = receivers.split[account.provider]
  if (!split?.external || !ref || !split.methods.includes(method as never) || split.whole) return null
  return { splitRef: ref, amount: fee.amount }
}

/** No split to the developer here, but the account sends Pix by API: the fee goes as a Pix once the sale is paid */
export const feeByPix = (fee: StoredAppFee | null | undefined, receivers: FeeReceivers | null, account: Pick<AccountRow, 'provider'>) =>
  !!fee && !!receivers?.pix && !!getProvider(account.provider).payouts?.destinations.includes('pix_key')

/** Whether an account may take a sale with this fee */
export const feeAccountOk = (fee: StoredAppFee | null | undefined, receivers: FeeReceivers | null, account: Pick<AccountRow, 'provider'>, method: string) =>
  !fee || !fee.required || !!feePart(fee, receivers, account, method) || feeByPix(fee, receivers, account)

/** Tries per payment, about one a day (cron): a card sale's money may take days to be available */
const MAX_TRANSFER_ATTEMPTS = 10

/**
 * The fee of a paid sale as a Pix from the merchant's account to the developer's key (`via: 'pix'`). Runs when
 * the payment succeeds (events.ts) and again from the daily cron while it hasn't gone through. It is a payout of
 * the company like any other (Saques), marked as the app's fee, never shown as "Saque pago" on the phone.
 * One payout per try, keyed by payment and try: two runs at the same time make one.
 */
export async function sendFeeByPix(paymentId: string) {
  const [p] = await sql`select id, org_id, mode, status, provider_account_id, application_fee from payments where id = ${paymentId}`
  const f = p?.application_fee as StoredAppFee | null
  if (!f || f.via !== 'pix' || !['succeeded', 'partially_refunded'].includes(p.status)) return null
  if (f.transfer && f.transfer.status !== 'failed') return null
  const attempt = (f.transfer?.attempts ?? 0) + 1
  if (attempt > MAX_TRANSFER_ATTEMPTS) return null
  const note = (status: string, payoutId: string | null, reason?: string | null) => sql`
    update payments set application_fee = application_fee || ${sql.json({ transfer: { payout_id: payoutId, status, attempts: attempt, reason: reason ?? null } } as any)}, updated_at = now()
    where id = ${p.id}`
  const [account] = await sql<AccountRow[]>`select * from provider_accounts where id = ${p.provider_account_id}`
  const [app] = await sql`select fee from oauth_apps where id = ${f.app_id}`
  const key = app?.fee?.pix as { key_type: PixKeyType; key: string } | undefined
  const out = account ? getProvider(account.provider).payouts : null
  if (!account || !out?.destinations.includes('pix_key') || !key?.key) {
    await note('failed', null, !account ? 'A conta que recebeu a venda foi desconectada.' : !key?.key ? `${f.app_name} não tem mais chave Pix para receber.` : `${getProvider(account.provider).name} não envia Pix pela API.`)
    return null
  }
  const adapter = getProvider(account.provider)
  const [row] = await sql`insert into payouts ${sql({
    id: id('po'), org_id: p.org_id, mode: p.mode, status: 'pending', amount: f.amount, provider: account.provider, provider_account_id: account.id,
    destination: { type: 'pix_key', key_type: key.key_type, key: maskKey(key.key_type, normalizeKey(key.key_type, key.key)), label: `Taxa de ${f.app_name}` } as any,
    destination_id: null, description: `Taxa de ${f.app_name} na venda ${p.id}`.slice(0, 140), idempotency_key: `appfee:${p.id}:${attempt}`,
    requested_by: `app:${f.app_id}`, metadata: { app_fee_for: p.id, app: f.app_id } as any,
  })} on conflict do nothing returning *`
  if (!row) return null
  await note('pending', row.id)
  // loaded here: payouts.ts and payments.ts import this module
  const { applyPayoutUpdate, serializePayout } = await import('./payouts.js')
  const { contextFor, notificationUrl } = await import('./payments.js')
  const { emit } = await import('./events.js')
  await emit(p.org_id, 'payout.created', serializePayout(row))
  try {
    const res = await out.create(contextFor(account), {
      reference: row.id, amount: f.amount, destination: { type: 'pix_key', keyType: key.key_type, key: normalizeKey(key.key_type, key.key) },
      description: `Taxa de ${f.app_name}`.slice(0, 140), idempotencyKey: row.id, notificationUrl: notificationUrl(account),
    })
    return await applyPayoutUpdate(row, res)
  } catch (e) {
    const err = e instanceof ProviderError ? e : new ProviderError(account.provider, (e as Error).message, true)
    console.error(`[app fee ${p.id}]`, logLine(err))
    // the account may have sent it and lost the answer: left open, never sent a second time blindly
    const uncertain = ['timeout', 'provider_unavailable', 'unknown'].includes(err.code) && !(err.status && err.status >= 400 && err.status < 500)
    const reason = uncertain ? `${adapter.name} não confirmou o envio da taxa. A SuyPay consulta de novo.` : describeError(err, adapter.name)
    const [updated] = await sql`update payouts set status = ${uncertain ? 'processing' : 'failed'}, uncertain = ${uncertain}, failure_code = ${err.code},
      failure_reason = ${reason}, updated_at = now() where id = ${row.id} returning *`
    await note(updated.status, row.id, reason)
    await emit(p.org_id, uncertain ? 'payout.updated' : 'payout.failed', serializePayout(updated))
    return updated
  }
}

/** Fees by Pix that didn't go through yet (no balance yet, account down): asked again by the daily cron */
export async function retryFeeTransfers(limit = 100) {
  const rows = await sql`select id from payments
    where application_fee->>'via' = 'pix' and status in ('succeeded', 'partially_refunded') and paid_at > now() - interval '30 days'
      and coalesce(application_fee->'transfer'->>'status', 'failed') = 'failed'
      and coalesce((application_fee->'transfer'->>'attempts')::int, 0) < ${MAX_TRANSFER_ATTEMPTS}
    order by paid_at limit ${limit}`
  const results = await Promise.allSettled(rows.map((r) => sendFeeByPix(r.id)))
  return { checked: rows.length, failed: results.filter((r) => r.status === 'rejected').length }
}

/**
 * For the developer (Desenvolvedores › Apps): what the app's fee brought in, per mode, and the latest payments.
 * Never the buyer: only the company, the amounts and where it went.
 */
export async function appFeeReport(appId: string, mode: 'test' | 'live') {
  const [t] = await sql`
    select
      coalesce(sum((application_fee->>'amount')::int) filter (where application_fee->>'skipped' is null and (
        (application_fee->>'via' is distinct from 'pix' and status in ('succeeded','partially_refunded')) or application_fee->'transfer'->>'status' = 'paid')), 0)::bigint as collected,
      -- by Pix: a paid sale whose Pix to the developer hasn't gone through yet is still on its way
      coalesce(sum((application_fee->>'amount')::int) filter (where application_fee->>'skipped' is null and (status in ('pending','processing','requires_method')
        or (application_fee->>'via' = 'pix' and status in ('succeeded','partially_refunded') and coalesce(application_fee->'transfer'->>'status', '') <> 'paid'))), 0)::bigint as pending,
      count(*) filter (where status in ('succeeded','partially_refunded') and application_fee->>'skipped' is null)::int as sales,
      count(*) filter (where application_fee->>'skipped' is not null)::int as skipped,
      count(distinct org_id)::int as companies
    from payments where application_fee->>'app_id' = ${appId} and mode = ${mode} and created_at > now() - interval '30 days'`
  const rows = await sql`
    select p.id, p.amount, p.status, p.created_at, p.application_fee, p.provider, o.name as org_name
    from payments p join organizations o on o.id = p.org_id
    where p.application_fee->>'app_id' = ${appId} and p.mode = ${mode}
    order by p.created_at desc limit 30`
  return {
    object: 'app_fee_report', mode, period_days: 30,
    collected: Number(t.collected), pending: Number(t.pending), sales: t.sales, skipped: t.skipped, companies: t.companies,
    // the payment id is the company's: the developer sees the last characters only, to match with their own records
    data: rows.map((r) => ({ payment: `…${String(r.id).slice(-6)}`, company: r.org_name, amount: Number(r.amount), fee: serializeFee(r), created_at: r.created_at })),
  }
}
