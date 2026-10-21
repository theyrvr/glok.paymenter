import { z } from 'zod'
import { complete, aiReady } from '../lib/ai.js'
import type { DisputeDetails } from '../providers/types.js'
import { sql } from '../lib/db.js'
import { keyset, listOf, pageOf } from '../lib/page.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { describeError, getProvider, ProviderError, type ProviderEvent } from '../providers/index.js'
import { emit } from './events.js'
import { contextFor, paymentWithCustomer } from './payments.js'
import type { AccountRow } from './routing.js'
import { serializeDispute } from './serialize.js'
import { dossierUrl, gatherEvidence, GROUND_LABEL, MED_RULE, templateDefense, type Evidence, type Fulfillment } from './evidence.js'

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
  // every dispute gets its defense written (and sent, where the account takes it by API) as soon as it arrives
  if (!cur && OPEN.includes(saved.status)) return (await autoDefend(saved.id)) ?? saved
  // a lost MED can still be contested for 80 days: its text is ready as soon as it is lost
  if (saved.kind === 'med' && saved.status === 'lost') return (await writeContest(saved.id).catch(() => null)) ?? saved
  return saved
}

export async function listDisputes(orgId: string, mode: string, q: Record<string, string>) {
  const pg = pageOf(q, { def: 50 })
  const rows = await sql`
    select d.*, p.amount as payment_amount, p.method as payment_method, cu.name as customer_name
    from disputes d left join payments p on p.id = d.payment_id left join customers cu on cu.id = p.customer_id
    where d.org_id = ${orgId} and (p.mode = ${mode} or d.payment_id is null)
      ${q.status === 'open' ? sql`and d.status in ('open','under_review')` : q.status ? sql`and d.status = ${q.status}` : sql``}
      ${q.payment_id ? sql`and d.payment_id = ${q.payment_id}` : sql``}
    order by (d.status in ('open','under_review')) desc, d.due_at nulls last, d.created_at desc, d.id desc limit ${pg.limit + 1} offset ${pg.offset}`
  return listOf(rows, pg, (r) => ({
    ...serializeDispute(r),
    payment: r.payment_id ? { id: r.payment_id, amount: Number(r.payment_amount), method: r.payment_method, customer_name: r.customer_name } : null,
  }))
}

export const evidenceSchema = z.object({
  text: z.string().trim().min(10, 'Explique em poucas linhas por que a venda é legítima.').max(5000),
  urls: z.array(z.string().url('Use links públicos, começando com https://')).max(10).default([]),
})

/** Send the merchant's defense to the provider (Stripe, Woovi). Others are answered in their own panel. */
export async function submitEvidence(orgId: string, disputeId: string, input: z.infer<typeof evidenceSchema>, ev?: Evidence) {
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
    // the accounts with structured evidence (Stripe) also get each proof in its own field
    const known = ev ?? await gatherEvidence(d).catch(() => null)
    await adapter.submitDisputeEvidence(contextFor(a), d.provider_dispute_id, { ...input, details: known ? detailsOf(known) : undefined })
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

const SYSTEM_MED = `Você escreve a defesa de um vendedor brasileiro num MED (Mecanismo Especial de Devolução do Pix), que o banco do
pagador abriu pedindo o dinheiro de volta. A defesa vai para a instituição que recebeu o Pix, que analisa o mérito e decide.

O que decide um MED (Guia do MED do Banco Central):
- O MED só cabe com fundada suspeita de fraude cometida pelo RECEBEDOR, ou falha operacional de um banco. Não basta o
  pagador não reconhecer a compra: é preciso indicar que o vendedor foi o agente da fraude.
- Desacordo comercial (atraso, não gostou, não era o esperado, modelo diferente) não é MED: vai para o Judiciário.
- Dinheiro de golpe usado para comprar de um terceiro de boa-fé não é devolvido.
- Erro do pagador (destinatário errado, Pix repetido, arrependimento) não é MED. Pix iniciado pelo pagador e creditado
  no valor certo não é falha operacional.
- Entra no MED a compra em que o vendedor não envia o produto ou envia algo totalmente diferente: por isso a entrega
  comprovada é a prova que mais pesa.

Regras:
- Use só os fatos dados. Nunca invente pedido, nota fiscal, rastreio, conversa, entrega ou acesso que não esteja nos dados.
- Português, primeira pessoa do plural ("recebemos", "vendemos"), tom formal e objetivo, sem markdown nem listas.
- Ordem: 1) a venda (o que, valor, data e hora, identificador do Pix); 2) quem comprou e como pagou (identificado,
  gerou o pagamento na página do vendedor, aparelho); 3) entrega e uso, se houver; 4) por que não há fraude do
  vendedor, usando a regra do Banco Central que responde ao motivo informado (campo regra_do_banco_central);
  5) pedido de que a contestação seja considerada improcedente e o valor mantido.
- Se faltar uma prova, não diga que ela existe e não chame atenção para a falta. Se houver sinal de risco, não o esconda.
- Responda só com o texto da defesa.`

const SYSTEM_CHARGEBACK = `Você escreve a defesa de um vendedor brasileiro num chargeback de cartão de crédito. A defesa vai para o
banco emissor pela conta que processou o cartão.

O que ganha um chargeback: quem comprou (nome, documento, e-mail), que o próprio titular comprou (IP e aparelho da
compra, compras anteriores do mesmo cliente sem contestação), o que foi vendido e que foi entregue ou usado (rastreio,
data de entrega, acessos), e a política aceita pelo cliente.

Regras:
- Use só os fatos dados. Nunca invente pedido, nota fiscal, rastreio, conversa, entrega ou acesso que não esteja nos dados.
- Português, primeira pessoa do plural, tom formal e objetivo, sem markdown nem listas.
- Responda ao motivo do chargeback. Termine pedindo que a contestação seja revertida a favor do vendedor.
- Responda só com o texto da defesa.`

const SYSTEM_CONTEST = `Você escreve, para um vendedor brasileiro, o pedido de contestação de uma devolução feita pelo MED do Pix, a
ser enviado à instituição em que ele recebe (o PSP). Desde 01/09/2026 (IN BCB 766/2026), quem recebeu de forma legítima e
teve o valor devolvido por um MED pode contestar em até 80 dias contados da devolução. O próprio Guia do MED prevê o MED
contra a abertura fraudulenta de MED pelo pagador.

Regras: só os fatos dados, nada inventado; português formal, primeira pessoa do plural, sem markdown; explique por que a
venda foi legítima (mesma ordem de provas: venda, comprador, sessão de pagamento, entrega) e por que a devolução não se
enquadrava no MED; peça que a instituição abra a contestação junto ao banco do pagador. Responda só com o texto.`

/**
 * Write the defense of a MED or chargeback from what SuyPay can prove about the sale (services/evidence.ts), and send
 * it when the account takes defenses by API (the same path as the merchant's own answer: submitEvidence). The AI
 * writes it; without the AI, or if it fails, a defense is written from the same facts by template, so every
 * dispute gets one. When the account doesn't take it by API, or sending fails, it stays as a draft in auto_defense for
 * the merchant to send from the account's panel. One at a time (a repeated webhook finds it taken).
 */
export async function autoDefend(disputeId: string) {
  const [d] = await sql`update disputes set auto_defense = ${sql.json({ pending: true, at: new Date().toISOString() })}
    where id = ${disputeId} and status in ${sql(OPEN)} and evidence_sent_at is null
      and (auto_defense is null or (auto_defense->>'sent' = 'false' and auto_defense ? 'error') or (auto_defense ? 'pending' and (auto_defense->>'at')::timestamptz < now() - interval '10 minutes'))
    returning *`
  if (!d) return null
  const [a] = d.provider_account_id ? await sql<AccountRow[]>`select * from provider_accounts where id = ${d.provider_account_id}` : []
  const adapter = a ? getProvider(a.provider) : null
  const rules = adapter?.submitDisputeEvidence ? (adapter.capabilities?.disputeEvidence ?? { links: 'optional' as const }) : null
  const max = Math.min(rules?.maxText ?? 3000, 3000)
  const min = Math.max(rules?.minText ?? 0, 10)
  const links = rules?.links !== 'none'
  const save = async (v: Record<string, unknown>) => {
    const [row] = await sql`update disputes set auto_defense = ${sql.json({ ...v, at: new Date().toISOString() })}, updated_at = now() where id = ${d.id} returning *`
    return row
  }
  try {
    const ev = await gatherEvidence(d)
    let text = '', model = 'template'
    if (aiReady()) {
      try {
        const limits = `Tamanho: entre ${Math.max(min, 300)} e ${Math.min(max - 50, 1500)} caracteres.${links ? '' : ' Não escreva links nem endereços de site.'}`
        const out = await complete(d.kind === 'med' ? SYSTEM_MED : SYSTEM_CHARGEBACK, `${limits}\n\nDados:\n${JSON.stringify(ev.facts, (_, v) => (typeof v === 'bigint' ? Number(v) : v), 1)}`)
        text = tidy(out.text, max, links); model = out.model
        if (text.length < min) throw new Error(`a IA escreveu ${text.length} caracteres; a conta pede ${min}`)
      } catch (e) {
        console.error(`[med ai ${d.id}] falling back to the template:`, (e as Error).message)
        text = ''; model = 'template'
      }
    }
    if (!text) text = templateDefense(d, ev, max, links)
    const urls = rules && links ? ev.urls : []
    const base = { text, urls, model, ground: ev.ground }
    if (!rules) return await save({ ...base, sent: false, reason: adapter ? `${adapter.name} não recebe defesa pela API: envie este texto pelo painel dela.` : 'A conta que recebeu este pagamento foi desconectada: envie este texto pelo painel dela.' })
    try {
      await submitEvidence(d.org_id, d.id, { text, urls }, ev)
    } catch (e) {
      return await save({ ...base, sent: false, error: (e as Error).message })
    }
    return await save({ ...base, sent: true })
  } catch (e) {
    console.error(`[auto defense ${d.id}]`, (e as Error).message)
    return await save({ sent: false, error: (e as Error).message })
  }
}

/** The model's text, cleaned: no markdown, within the account's size, ending on a whole sentence */
function tidy(raw: string, max: number, links: boolean) {
  let text = raw.replace(/\*\*|__|^#+\s*|^[-•]\s+/gm, '').trim()
  if (text.length > max || !/[.!?]$/.test(text)) text = text.slice(0, max).replace(/[^.!?]*$/, '').trim() || text.slice(0, max)
  if (!links) text = text.replace(/https?:\/\/\S+|www\.\S+/gi, '').trim()
  return text
}

/**
 * A MED lost: the money went back to the payer. Since 01/09/2026 the merchant has 80 days from the return to contest
 * it with the account (IN BCB 766/2026), so the contest is written right away, with its deadline.
 */
export async function writeContest(disputeId: string) {
  const [d] = await sql`select * from disputes where id = ${disputeId} and kind = 'med' and status = 'lost'`
  if (!d || d.auto_defense?.contest) return null
  const ev = await gatherEvidence(d)
  const until = new Date(Date.now() + 80 * 86400_000).toISOString()
  let text = ''
  if (aiReady()) {
    try { text = tidy((await complete(SYSTEM_CONTEST, `Tamanho: até 1500 caracteres.\n\nDados:\n${JSON.stringify(ev.facts, null, 1)}`)).text, 3000, true) }
    catch (e) { console.error(`[med contest ${d.id}]`, (e as Error).message) }
  }
  if (!text) text = templateDefense(d, ev, 3000).replace(/^(.*?) contesta a solicitação de devolução \(MED\)/, '$1 contesta a devolução feita pelo MED')
    + ' Pedimos a abertura da contestação junto à instituição do pagador, no prazo de 80 dias da devolução (IN BCB 766/2026).'
  const [row] = await sql`update disputes set auto_defense = coalesce(auto_defense, '{}'::jsonb) || ${sql.json({ contest: { text, urls: ev.urls, until } })}, updated_at = now() where id = ${d.id} returning *`
  return row
}

/** The disputes still without a defense (opened before this existed, or a failed try): the daily cron asks again */
export async function defendOpenMeds() {
  const rows = await sql`select id from disputes where status in ${sql(OPEN)} and evidence_sent_at is null
    and (auto_defense is null or auto_defense ? 'error' or auto_defense ? 'pending') order by due_at nulls last limit 50`
  let defended = 0
  for (const r of rows) if ((await autoDefend(r.id))?.auto_defense?.sent) defended++
  // lost MEDs from before the contest existed
  const lost = await sql`select id from disputes where kind = 'med' and status = 'lost' and updated_at > now() - interval '80 days' and not coalesce(auto_defense ? 'contest', false) limit 20`
  for (const r of lost) await writeContest(r.id).catch((e) => console.error(`[med contest ${r.id}]`, (e as Error).message))
  return { tried: rows.length, defended, contests: lost.length }
}

/** What the sale proves and what is missing, for the checklist in Contestações */
export async function disputeProofs(orgId: string, disputeId: string) {
  const [d] = await sql`select * from disputes where id = ${disputeId} and org_id = ${orgId}`
  if (!d) throw notFound('Contestação')
  const ev = await gatherEvidence(d)
  return { ground: ev.ground, ground_label: GROUND_LABEL[ev.ground], rule: d.kind === 'med' ? MED_RULE[ev.ground] : null, proofs: ev.proofs, dossier_url: dossierUrl(d.id), receipt_code: ev.receipt }
}

/** The proofs one by one, for the accounts that keep them in their own fields (Stripe) */
function detailsOf(ev: Evidence): DisputeDetails {
  const f = ev.fulfillment, c = ev.customer, p = ev.payment
  return {
    customerName: c?.name ?? undefined, customerEmail: c?.email ?? undefined, customerIp: ev.client?.ip ?? undefined,
    productDescription: p?.description ?? undefined, trackingNumber: f?.tracking_code ?? undefined, carrier: f?.carrier ?? undefined,
    deliveredAt: f?.delivered_at ?? undefined, serviceDate: f?.access_granted_at ?? f?.delivered_at ?? undefined,
    accessLog: f?.access_log?.map((a) => `${a.at} ${a.what}${a.ip ? ` (${a.ip})` : ''}`).join('\n') || undefined,
    customerCommunication: f?.customer_contact ?? undefined, receiptCode: ev.receipt ?? undefined,
  }
}

/**
 * The delivery of a sale (rastreio, entrega, acessos, nota): the proof that weighs most when it is contested. A new
 * report replaces the fields it sends and keeps the others; the access log grows, newest last. An open dispute whose
 * defense wasn't sent yet gets it written again with the new proof.
 */
export async function recordFulfillment(p: any, input: Fulfillment) {
  const cur = (p.fulfillment ?? {}) as Fulfillment
  const merged = { ...cur, ...input, ...(input.access_log ? { access_log: [...(cur.access_log ?? []), ...input.access_log].slice(-30) } : {}), updated_at: new Date().toISOString() }
  const [saved] = await sql`update payments set fulfillment = ${sql.json(merged)}, updated_at = now() where id = ${p.id} returning *`
  const open = await sql`select id from disputes where payment_id = ${p.id} and status in ${sql(OPEN)} and evidence_sent_at is null and not coalesce((auto_defense->>'sent')::boolean, false)`
  for (const d of open) {
    await sql`update disputes set auto_defense = null where id = ${d.id}`
    await autoDefend(d.id).catch((e) => console.error(`[auto defense ${d.id}]`, (e as Error).message))
  }
  return saved
}
