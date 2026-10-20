import { z } from 'zod'
import type { AuthCtx } from '../auth.js'
import { sql } from '../lib/db.js'
import { badRequest } from '../lib/errors.js'
import { getProvider, providers, type SplitPart } from '../providers/index.js'
import type { AccountRow } from './routing.js'
import { serializeFee } from './serialize.js'

/*
 * The app's fee (application fee), for whoever builds on SuyPay with OAuth: a Discord sales bot, a store plugin, a
 * marketplace. The developer sets fixed cents + a percentage, and where they receive it at each provider. A company
 * sees the fee on the consent page and accepts it with the rest; the grant keeps what was accepted.
 *
 * On each payment the app creates, the fee is one more part of the provider's split: the merchant's own account
 * sends it straight to the developer's account at that provider (Asaas walletId). SuyPay never holds the money.
 * An account whose provider can't split to someone outside it either is skipped (`required`, the default: the app
 * only sells where it is paid) or charges without the fee, which then shows as "skipped".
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
  /** Where the developer receives, by provider id: { asaas: "<walletId>" } */
  receivers: z.record(z.string(), z.string().trim().min(1).max(200)).default({}),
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

/** The providers a developer can receive through, for the app's form */
export const feeProviders = () => Object.values(providers).filter((p) => p.split?.external && p.id !== 'sandbox')
  .map((p) => ({ id: p.id, name: p.name, label: p.split!.external!.label, hint: p.split!.external!.hint }))

/** Stored on the payment. Its status is read from the payment's (serializeFee), never kept in two places. */
export type StoredAppFee = { app_id: string; grant_id: string; app_name: string; amount: number; required: boolean; provider?: string | null; skipped?: string | null }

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
export async function feeReceivers(fee: StoredAppFee | null | undefined): Promise<Record<string, string> | null> {
  if (!fee) return null
  const [a] = await sql`select fee from oauth_apps where id = ${fee.app_id}`
  return { sandbox: `app:${fee.app_id}`, ...(a?.fee?.receivers ?? {}) }
}

/** The split part that pays the app on this account, or null when the account can't */
export function feePart(fee: StoredAppFee | null | undefined, receivers: Record<string, string> | null, account: Pick<AccountRow, 'provider'>, method: string): SplitPart | null {
  if (!fee || !receivers) return null
  const split = getProvider(account.provider).split
  const ref = receivers[account.provider]
  if (!split?.external || !ref || !split.methods.includes(method as never) || split.whole) return null
  return { splitRef: ref, amount: fee.amount }
}

/** Whether an account may take a sale with this fee */
export const feeAccountOk = (fee: StoredAppFee | null | undefined, receivers: Record<string, string> | null, account: Pick<AccountRow, 'provider'>, method: string) =>
  !fee || !fee.required || !!feePart(fee, receivers, account, method)

/**
 * For the developer (Desenvolvedores › Apps): what the app's fee brought in, per mode, and the latest payments.
 * Never the buyer: only the company, the amounts and where it went.
 */
export async function appFeeReport(appId: string, mode: 'test' | 'live') {
  const [t] = await sql`
    select
      coalesce(sum((application_fee->>'amount')::int) filter (where status in ('succeeded','partially_refunded') and application_fee->>'skipped' is null), 0)::bigint as collected,
      coalesce(sum((application_fee->>'amount')::int) filter (where status in ('pending','processing','requires_method') and application_fee->>'skipped' is null), 0)::bigint as pending,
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
