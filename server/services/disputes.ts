import { z } from 'zod'
import { complete, aiReady } from '../lib/ai.js'
import { sql } from '../lib/db.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { describeError, getProvider, ProviderError, type ProviderEvent } from '../providers/index.js'
import { emit } from './events.js'
import { contextFor, paymentWithCustomer } from './payments.js'
import type { AccountRow } from './routing.js'
import { paymentUrl, serializeDispute } from './serialize.js'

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
  // every MED gets its defense written (and sent, where the account takes it by API) as soon as it arrives
  if (!cur && saved.kind === 'med') return (await autoDefend(saved.id)) ?? saved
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

const OPEN = ['open', 'under_review']
const brl = (cents: unknown) => (cents == null ? null : (Number(cents) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
const when = (at: unknown) => (at ? new Date(at as string).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) + ' (Brasília)' : null)
const mask = (doc?: string | null) => (doc ? doc.replace(/\D/g, '').replace(/^(\d{3})\d+(\d{2})$/, '$1•••••$2') : null)

const SYSTEM = `Você escreve a defesa de um vendedor brasileiro num MED (Mecanismo Especial de Devolução do Pix), que o banco do
pagador abriu pedindo o dinheiro de volta. A defesa vai para a instituição que recebeu o Pix, que decide se devolve.

Regras:
- Use só os fatos dados. Nunca invente pedido, nota fiscal, rastreio, conversa, entrega ou acesso que não esteja nos dados.
- Escreva em português, em primeira pessoa do plural ("recebemos", "vendemos"), tom formal e objetivo, sem markdown.
- Diga o que foi vendido (se a descrição disser), valor, data e hora do pagamento, quem pagou e o identificador do Pix.
- Mostre o que indica uma compra legítima: dados do comprador que conferem, compras anteriores dele, pagamento feito na
  página do vendedor, sem reembolso pedido. Se houver sinal de risco, não o esconda nem o destaque; fale dos fatos.
- Responda ao motivo do MED, se houver. Peça que a contestação seja considerada improcedente.
- Responda só com o texto da defesa.`

/**
 * Write the MED's defense with the AI from what SuyPay knows of the sale, and send it when the account takes
 * defenses by API (the same path as the merchant's own answer: submitEvidence). Otherwise, or when sending fails, it
 * stays as a draft in auto_defense for the merchant to send from the account's panel. Every MED, no exception; one
 * at a time (a repeated webhook finds it taken).
 */
export async function autoDefend(disputeId: string) {
  if (!aiReady()) return null
  const [d] = await sql`update disputes set auto_defense = ${sql.json({ pending: true, at: new Date().toISOString() })}
    where id = ${disputeId} and kind = 'med' and status in ${sql(OPEN)} and evidence_sent_at is null
      and (auto_defense is null or (auto_defense->>'sent' = 'false' and auto_defense ? 'error') or (auto_defense ? 'pending' and (auto_defense->>'at')::timestamptz < now() - interval '10 minutes'))
    returning *`
  if (!d) return null
  const [a] = d.provider_account_id ? await sql<AccountRow[]>`select * from provider_accounts where id = ${d.provider_account_id}` : []
  const adapter = a ? getProvider(a.provider) : null
  const rules = adapter?.submitDisputeEvidence ? (adapter.capabilities?.disputeEvidence ?? { links: 'optional' as const }) : null
  const max = Math.min(rules?.maxText ?? 3000, 3000)
  const min = Math.max(rules?.minText ?? 0, 10)
  const save = async (v: Record<string, unknown>) => {
    const [row] = await sql`update disputes set auto_defense = ${sql.json({ ...v, at: new Date().toISOString() })}, updated_at = now() where id = ${d.id} returning *`
    return row
  }
  try {
    const [org] = await sql`select name from organizations where id = ${d.org_id}`
    const [p] = d.payment_id ? await sql`select * from payments where id = ${d.payment_id}` : []
    const [c] = p?.customer_id ? await sql`select * from customers where id = ${p.customer_id}` : []
    const [history] = c ? await sql`select count(*) filter (where status = 'succeeded' and id <> ${p.id})::int as paid,
        min(paid_at) filter (where status = 'succeeded' and id <> ${p.id}) as first_paid from payments where customer_id = ${c.id}` : []
    const [others] = c ? await sql`select count(*)::int as n from disputes dd join payments pp on pp.id = dd.payment_id where pp.customer_id = ${c.id} and dd.id <> ${d.id}` : []
    const facts = {
      vendedor: org?.name,
      med: { motivo: d.reason, valor: brl(d.amount), prazo: when(d.due_at), aberto_em: when(d.created_at) },
      pagamento: p ? {
        valor: brl(p.amount), metodo: p.method, descricao: p.description, pago_em: when(p.paid_at),
        id_pix_end_to_end: p.end_to_end_id, reembolsado: brl(p.amount_refunded), assinatura: !!p.subscription_id,
        pago_na_pagina_do_vendedor: !!p.client?.user_agent, origem: p.tracking?.utm_source ?? p.tracking?.src ?? null,
        risco: p.risk?.level ?? null, dados_extras: JSON.stringify(p.metadata ?? {}).slice(0, 1200),
      } : 'pagamento não encontrado na SuyPay',
      comprador: c ? {
        nome: c.name, documento: mask(c.document), informou_email: !!c.email, informou_telefone: !!c.phone, informou_endereco: !!c.address,
        compras_anteriores_pagas: history?.paid ?? 0, primeira_compra_paga: when(history?.first_paid), outras_contestacoes: others?.n ?? 0,
      } : null,
    }
    const limits = `Tamanho: entre ${min} e ${Math.min(max - 50, 1500)} caracteres, terminando com o pedido de improcedência.${rules?.links === 'none' ? ' Não escreva links nem endereços de site.' : ''}`
    const { text: raw, model } = await complete(SYSTEM, `${limits}\n\nDados:\n${JSON.stringify(facts, (_, v) => (typeof v === 'bigint' ? Number(v) : v), 1)}`)
    let text = raw.replace(/\*\*|__|^#+\s*/gm, '').trim()
    // too long, or cut by the model's own limit: up to the last whole sentence
    if (text.length > max || !/[.!?]$/.test(text)) text = text.slice(0, max).replace(/[^.!?]*$/, '').trim() || text.slice(0, max)
    if (rules?.links === 'none') text = text.replace(/https?:\/\/\S+|www\.\S+/gi, '').trim()
    if (text.length < min) throw new Error(`a IA escreveu ${text.length} caracteres; a conta pede ${min}`)
    // the sale's own page (shows it paid) is the proof link, for the accounts that take or require one
    const urls = p && rules && rules.links !== 'none' ? [paymentUrl(p.id)] : []
    if (!rules) return await save({ text, urls, model, sent: false, reason: 'Esta conta não recebe defesa pela API: envie este texto pelo painel dela.' })
    try {
      await submitEvidence(d.org_id, d.id, { text, urls })
    } catch (e) {
      return await save({ text, urls, model, sent: false, error: (e as Error).message })
    }
    return await save({ text, urls, model, sent: true })
  } catch (e) {
    console.error(`[med ai ${d.id}]`, (e as Error).message)
    return await save({ sent: false, error: (e as Error).message })
  }
}

/** The MEDs still without a defense (opened before the AI was set up, or a failed try): the daily cron asks again */
export async function defendOpenMeds() {
  if (!aiReady()) return { defended: 0 }
  const rows = await sql`select id from disputes where kind = 'med' and status in ${sql(OPEN)} and evidence_sent_at is null
    and (auto_defense is null or auto_defense ? 'error' or auto_defense ? 'pending') order by due_at nulls last limit 50`
  let defended = 0
  for (const r of rows) if ((await autoDefend(r.id))?.auto_defense?.sent) defended++
  return { tried: rows.length, defended }
}
