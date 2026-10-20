import { z } from 'zod'
import { sql } from '../lib/db.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { describeError, getProvider, ProviderError, type ProviderEvent } from '../providers/index.js'
import { emit } from './events.js'
import { contextFor, paymentWithCustomer } from './payments.js'
import type { AccountRow } from './routing.js'
import { serializeDispute } from './serialize.js'

const CLOSED = ['won', 'lost', 'canceled']

/**
 * Record a MED or chargeback reported by a provider webhook. The payment is found by the provider's id or,
 * for a MED, by the Pix end-to-end id. Emits dispute.created, then dispute.updated / dispute.closed.
 */
export async function upsertDispute(account: AccountRow, ev: ProviderEvent) {
  const d = ev.dispute!
  let [payment] = ev.providerPaymentId
    ? await sql`select id from payments where provider_account_id = ${account.id} and provider_payment_id = ${ev.providerPaymentId}`
    : []
  if (!payment && d.endToEndId) [payment] = await sql`select id from payments where org_id = ${account.org_id} and end_to_end_id = ${d.endToEndId}`
  const [cur] = await sql`select * from disputes where provider_account_id = ${account.id} and provider_dispute_id = ${d.providerDisputeId}`
  if (cur && cur.status === d.status) return cur

  const row = {
    org_id: account.org_id, payment_id: payment?.id ?? cur?.payment_id ?? null, provider: account.provider, provider_account_id: account.id,
    provider_dispute_id: d.providerDisputeId, kind: d.kind, status: d.status, amount: d.amount ?? null, reason: d.reason ?? null,
    due_at: d.dueAt ? new Date(d.dueAt) : null,
  }
  const [saved] = cur
    ? await sql`update disputes set status = ${row.status}, amount = coalesce(${row.amount}, amount), reason = coalesce(${row.reason}, reason),
        due_at = coalesce(${row.due_at}, due_at), payment_id = coalesce(${row.payment_id}, payment_id), updated_at = now() where id = ${cur.id} returning *`
    : await sql`insert into disputes ${sql({ id: id('dp'), ...row })} returning *`
  const type = !cur ? 'dispute.created' : CLOSED.includes(d.status) ? 'dispute.closed' : 'dispute.updated'
  await emit(account.org_id, type, serializeDispute(saved), { paymentId: saved.payment_id ?? undefined, provider: account.provider, raw: ev.raw })
  // A lost dispute takes the money back: the sale stops counting as received
  if (d.status === 'lost' && saved.payment_id) {
    const [p] = await sql`update payments set status = 'refunded', amount_refunded = amount, updated_at = now()
      where id = ${saved.payment_id} and status in ('succeeded','partially_refunded') returning *`
    if (p) await emit(account.org_id, 'payment.refunded', await paymentWithCustomer(p), { paymentId: p.id, provider: account.provider })
  }
  return saved
}

export async function listDisputes(orgId: string, mode: string, q: Record<string, string>) {
  const limit = Math.min(Number(q.limit ?? 50) || 50, 100)
  const rows = await sql`
    select d.*, p.amount as payment_amount, p.method as payment_method, cu.name as customer_name
    from disputes d left join payments p on p.id = d.payment_id left join customers cu on cu.id = p.customer_id
    where d.org_id = ${orgId} and (p.mode = ${mode} or d.payment_id is null)
      ${q.status === 'open' ? sql`and d.status in ('open','under_review')` : q.status ? sql`and d.status = ${q.status}` : sql``}
      ${q.payment_id ? sql`and d.payment_id = ${q.payment_id}` : sql``}
    order by (d.status in ('open','under_review')) desc, d.due_at nulls last, d.created_at desc limit ${limit}`
  return rows.map((r) => ({
    ...serializeDispute(r),
    payment: r.payment_id ? { id: r.payment_id, amount: Number(r.payment_amount), method: r.payment_method, customer_name: r.customer_name } : null,
  }))
}

export const evidenceSchema = z.object({
  text: z.string().trim().min(10, 'Explique em poucas linhas por que a venda é legítima.').max(5000),
  urls: z.array(z.string().url('Use links públicos, começando com https://')).max(10).default([]),
})

/** Send the merchant's defense to the provider (Stripe, Woovi). Others are answered in their own panel. */
export async function submitEvidence(orgId: string, disputeId: string, input: z.infer<typeof evidenceSchema>) {
  const [d] = await sql`select * from disputes where id = ${disputeId} and org_id = ${orgId}`
  if (!d) throw notFound('Contestação')
  if (CLOSED.includes(d.status)) throw badRequest('Essa contestação já foi encerrada.')
  const [a] = await sql<AccountRow[]>`select * from provider_accounts where id = ${d.provider_account_id}`
  if (!a) throw badRequest('A conta que recebeu este pagamento foi desconectada.')
  const adapter = getProvider(a.provider)
  if (!adapter.submitDisputeEvidence) throw badRequest(`${adapter.name} não recebe defesa pela API. Responda pelo painel da ${adapter.name}.`)
  // each account has its own rules; checked here so the merchant reads them in plain words before anything is sent
  const rules = adapter.capabilities?.disputeEvidence
  if (rules) {
    const len = input.text.trim().length
    if (rules.minText && len < rules.minText) throw badRequest(`${adapter.name} pede pelo menos ${rules.minText} caracteres na defesa.`, 'text')
    if (rules.maxText && len > rules.maxText) throw badRequest(`${adapter.name} aceita até ${rules.maxText} caracteres na defesa. Resuma o texto.`, 'text')
    if (rules.links === 'required' && !input.urls.length) throw badRequest(`${adapter.name} pede pelo menos um link público de comprovante.`, 'urls')
    if (rules.links === 'none' && (input.urls.length || /https?:\/\/|www\./i.test(input.text))) {
      throw badRequest(`${adapter.name} recusa links na defesa. Descreva as provas (pedido, nota, rastreio) e envie os documentos pelo atendimento dela.`, 'urls')
    }
  }
  try {
    await adapter.submitDisputeEvidence(contextFor(a), d.provider_dispute_id, input)
  } catch (e) {
    if (e instanceof ProviderError) throw new ApiError(502, 'provider_error', describeError(e, adapter.name), { code: e.code })
    throw e
  }
  const [saved] = await sql`update disputes set evidence = ${sql.json(input)}, evidence_sent_at = now(), status = 'under_review', updated_at = now() where id = ${d.id} returning *`
  await emit(orgId, 'dispute.updated', serializeDispute(saved), { paymentId: saved.payment_id ?? undefined, provider: a.provider })
  return serializeDispute(saved)
}

/**
 * Ask the accounts that report MED only on request (Efí) for the disputes of the last 30 days. Runs daily and when
 * someone opens Contestações; a failure in one account doesn't stop the others.
 */
export async function syncDisputes(orgId?: string) {
  const accounts = await sql<AccountRow[]>`select * from provider_accounts where enabled and environment = 'production' ${orgId ? sql`and org_id = ${orgId}` : sql``}`
  const until = new Date()
  const since = new Date(until.getTime() - 30 * 86400_000)
  let found = 0, failed = 0
  for (const a of accounts) {
    const adapter = getProvider(a.provider)
    if (!adapter.listDisputes) continue
    try {
      const list = await adapter.listDisputes(contextFor(a), since, until)
      for (const d of list) { await upsertDispute(a, { providerPaymentId: '', dispute: d, raw: null }); found++ }
    } catch (e) {
      failed++
      console.error(`[disputes ${a.id}]`, e instanceof ProviderError ? `${e.provider} ${e.status ?? '-'} [${e.code}] ${e.message}` : (e as Error).message)
    }
  }
  return { accounts: accounts.length, found, failed }
}
