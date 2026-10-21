import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { env } from '../env.js'
import { sql } from '../lib/db.js'
import { paymentUrl } from './serialize.js'

/*
 * What SuyPay can prove about a sale when its money is contested (MED in Pix, chargeback in card), gathered in one
 * place: the defense the AI writes (services/disputes.ts), the dossier page sent as the proof link and the checklist
 * in Contestações all read from here, so they never disagree.
 *
 * The rules come from the Banco Central's guide to the MED (Guia de implementação dos procedimentos de devolução no
 * Pix, v4.3, items 4.2.3 and the FAQ; v4.4 in force from 26/10/2026 keeps them):
 * - MED only covers a "fundada suspeita de fraude" committed by the RECEIVER, or an operational failure of a bank.
 *   Not recognizing a purchase isn't enough: the payer's bank must show the seller was the one who committed the fraud.
 * - Commercial disagreements (late, not liked, not as expected, a different model) are not MED: they go to court.
 * - Money from a scam that paid for a product or service of a good-faith third party is not returned.
 * - The payer's own mistakes (wrong receiver, repeated Pix, regret) and false reports of account takeover are not MED.
 * - A Pix started by the payer and credited with the right amount is not an operational failure.
 * - A refund the receiver already made before the request makes the request improper.
 * - Since 01/09/2026 (IN BCB 766/2026) a receiver whose money went back on a fraudulent MED has 80 days from the
 *   return to contest it.
 * So the proofs that win are the ones that show who bought, that they bought it themselves, that it was delivered,
 * and that the seller acted in good faith.
 */

/** What the merchant tells SuyPay about the delivery: the strongest proof against "não recebi" */
export const fulfillmentSchema = z.object({
  type: z.enum(['physical', 'digital', 'service'], { message: 'Use physical (produto enviado), digital (acesso ou arquivo) ou service (serviço prestado).' }),
  carrier: z.string().trim().max(80).optional(),
  tracking_code: z.string().trim().max(80).optional(),
  tracking_url: z.string().url('Use um link público, começando com https://').max(500).optional(),
  delivered_at: z.string().datetime({ offset: true, message: 'Use data e hora ISO 8601, como 2026-10-21T14:30:00-03:00.' }).optional(),
  delivered_to: z.string().trim().max(200).optional(),
  access_granted_at: z.string().datetime({ offset: true, message: 'Use data e hora ISO 8601, como 2026-10-21T14:30:00-03:00.' }).optional(),
  access_log: z.array(z.object({
    at: z.string().datetime({ offset: true, message: 'Use data e hora ISO 8601.' }),
    what: z.string().trim().min(2).max(160),
    ip: z.string().trim().max(64).optional(),
  }).strict()).max(30, 'Mande até 30 acessos (os mais importantes).').optional(),
  invoice_number: z.string().trim().max(60).optional(),
  invoice_url: z.string().url('Use um link público, começando com https://').max(500).optional(),
  customer_contact: z.string().trim().max(600).optional(),
  notes: z.string().trim().max(1000).optional(),
  urls: z.array(z.string().url('Use links públicos, começando com https://').max(500)).max(10).optional(),
}).strict('Em fulfillment, use os campos da documentação (type, tracking_code, delivered_at, access_log...).')
export type Fulfillment = z.infer<typeof fulfillmentSchema>

/** What the MED (or chargeback) is about, from the account's reason text. Each one is answered differently. */
export type Ground = 'fraud' | 'not_received' | 'commercial' | 'mistake' | 'operational' | 'unknown'

export function groundOf(kind: string, reason?: string | null): Ground {
  const r = (reason ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  if (!r) return 'unknown'
  if (/n[ao]o? ?(recebi|recebido|entreg)|not.?received|undeliver|product_not|nao_recebid/.test(r)) return 'not_received'
  if (/desacordo|arrepend|expectativ|defeit|not_as_described|unacceptable|subscription_canceled|credit_not_processed|commercial/.test(r)) return 'commercial'
  if (/engano|errad|duplic|repetid|mistake|wrong|duplicate/.test(r)) return 'mistake'
  if (/falha|operaciona|operational|technical|processing_error|incorrect_account/.test(r)) return 'operational'
  if (/golpe|fraud|scam|invas|engenharia|coer|roub|furt|unrecognized|account_takeover|crime|stolen/.test(r)) return 'fraud'
  return kind === 'chargeback' ? 'fraud' : 'unknown'
}

export const GROUND_LABEL: Record<Ground, string> = {
  fraud: 'Diz que foi golpe ou não reconhece',
  not_received: 'Diz que não recebeu',
  commercial: 'Desacordo comercial',
  mistake: 'Pagamento por engano ou repetido',
  operational: 'Falha operacional',
  unknown: 'Motivo não informado',
}

/** The rule of the Banco Central that answers each ground (for the defense and the dossier, in plain words) */
export const MED_RULE: Record<Ground, string> = {
  fraud: 'Pelo Guia do MED do Banco Central, o MED só cabe com fundada suspeita de fraude cometida pelo recebedor: não basta o pagador não reconhecer a compra, é preciso indicar que o vendedor foi o agente da fraude. Recursos usados para comprar produto ou serviço de um terceiro de boa-fé não são devolvidos.',
  not_received: 'Pelo Guia do MED do Banco Central, a compra só se enquadra quando o vendedor não envia o produto ou envia algo totalmente diferente. Atraso, expectativa ou modelo diferente são desacordo comercial, que não é hipótese de MED.',
  commercial: 'Pelo Guia do MED do Banco Central, desacordos comerciais (entrega fora do prazo, produto que não agradou ou não correspondeu à expectativa) não são hipótese de MED e devem ser resolvidos no Poder Judiciário.',
  mistake: 'Pelo Guia do MED do Banco Central, erros do próprio pagador (Pix para o destinatário errado, Pix repetido, arrependimento) não são hipótese de MED.',
  operational: 'Pelo Guia do MED do Banco Central, não é falha operacional a transação iniciada pelo pagador cujo valor foi creditado corretamente na conta do recebedor.',
  unknown: 'Pelo Guia do MED do Banco Central, o MED só cabe com fundada suspeita de fraude cometida pelo recebedor ou falha operacional; desacordo comercial e erro do pagador não são hipóteses de devolução.',
}

export type Proof = { key: string; label: string; ok: boolean; detail: string | null; tip?: string }

const brl = (cents: unknown) => (cents == null ? null : (Number(cents) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
export const when = (at: unknown) => (at ? new Date(at as string).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' }) + ' (Brasília)' : null)
export const maskDoc = (doc?: string | null) => (doc ? doc.replace(/\D/g, '').replace(/^(\d{3})\d+(\d{2})$/, '$1•••••$2') : null)
/** The last part of an IP is hidden in what leaves SuyPay; the full one is kept for the account if it asks */
const maskIp = (ip?: string | null) => (ip ? ip.includes(':') ? ip.split(':').slice(0, 4).join(':') + ':…' : ip.replace(/\.\d+$/, '.•••') : null)
const browserOf = (ua?: string | null) => {
  if (!ua) return null
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'outro sistema'
  const br = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'navegador'
  return `${br} no ${os}`
}
const METHOD: Record<string, string> = { pix: 'Pix', card: 'cartão de crédito', boleto: 'boleto' }

/** Code printed on the receipt and the dossier: anyone holding the sale's link can check it's the same sale */
export const receiptCode = (paymentId: string) => {
  const h = createHmac('sha256', env.ENCRYPTION_KEY).update(`receipt:${paymentId}`).digest('hex').slice(0, 12).toUpperCase()
  return `SUY-${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}`
}
export const dossierToken = (disputeId: string) => createHmac('sha256', env.ENCRYPTION_KEY).update(`dossier:${disputeId}`).digest('base64url').slice(0, 22)
export const dossierUrl = (disputeId: string) => `${env.API_URL}/public/disputes/${disputeId}/dossier?t=${dossierToken(disputeId)}`

/** Everything known about the contested sale, the proofs it gives and the ones still missing */
export async function gatherEvidence(d: any) {
  const [org] = await sql`select name from organizations where id = ${d.org_id}`
  const [p] = d.payment_id ? await sql`select * from payments where id = ${d.payment_id}` : []
  const [c] = p?.customer_id ? await sql`select * from customers where id = ${p.customer_id}` : []
  const [card] = p?.card_id ? await sql`select brand, last4, holder_name from cards where id = ${p.card_id}` : []
  const [history] = c ? await sql`select count(*) filter (where status in ('succeeded','partially_refunded') and id <> ${p.id})::int as paid,
      min(paid_at) filter (where status in ('succeeded','partially_refunded') and id <> ${p.id}) as first_paid from payments where customer_id = ${c.id}` : []
  const [others] = c ? await sql`select count(*)::int as n from disputes dd join payments pp on pp.id = dd.payment_id where pp.customer_id = ${c.id} and dd.id <> ${d.id}` : []
  const ground = groundOf(d.kind, d.reason)
  const f: Fulfillment | null = p?.fulfillment ?? null
  const client = p?.client ?? {}
  const refunded = Number(p?.amount_refunded ?? 0)

  const proofs: Proof[] = []
  const add = (key: string, label: string, ok: boolean, detail: string | null, tip?: string) => proofs.push({ key, label, ok, detail, ...(ok ? {} : { tip }) })
  add('paid', 'Pagamento confirmado', !!p?.paid_at, p?.paid_at ? `${brl(p.amount)} por ${METHOD[p.method] ?? p.method} em ${when(p.paid_at)}${p.end_to_end_id ? ` · Pix ${p.end_to_end_id}` : ''}` : null,
    'O pagamento não aparece como pago na SuyPay.')
  add('buyer', 'Comprador identificado', !!(c?.name && c?.document), c ? [c.name, maskDoc(c.document) && `CPF/CNPJ ${maskDoc(c.document)}`, c.email && 'e-mail', c.phone && 'celular'].filter(Boolean).join(' · ') : null,
    'Cobre com nome e CPF do cliente: mostra que quem comprou foi identificado antes de pagar.')
  add('checkout', 'Pagou na sua página', !!(client.user_agent || client.ip), client.user_agent || client.ip ? [browserOf(client.user_agent), client.ip && `IP ${maskIp(client.ip)}`, client.chosen_at && `escolheu ${METHOD[p.method] ?? 'a forma'} em ${when(client.chosen_at)}`].filter(Boolean).join(' · ') : null,
    'Vendas pela página de pagamento da SuyPay guardam o aparelho e o IP de quem gerou o Pix ou digitou o cartão. Pela API, mande customer.ip.')
  add('delivery', 'Entrega comprovada', !!(f && (f.tracking_code || f.delivered_at || f.access_granted_at || f.access_log?.length || f.invoice_url)), f ? deliveryLine(f) : null,
    'Registre a entrega no pagamento (rastreio, data de entrega, acessos ou nota fiscal). É a prova que mais pesa contra "não recebi".')
  add('receipt', 'Comprovante aberto pelo comprador', !!client.receipt_viewed_at, client.receipt_viewed_at ? `em ${when(client.receipt_viewed_at)} · código ${receiptCode(p.id)}` : null,
    'Aparece quando o comprador abre o comprovante na página de pagamento.')
  add('history', 'Cliente com compras anteriores', (history?.paid ?? 0) > 0, (history?.paid ?? 0) > 0 ? `${history.paid} compra(s) paga(s) desde ${when(history.first_paid)}` : null,
    'Não há outras compras pagas deste cliente.')
  add('clean', 'Sem outras contestações do cliente', (others?.n ?? 0) === 0, (others?.n ?? 0) === 0 ? 'nenhuma outra contestação' : `${others.n} outra(s) contestação(ões)`)
  if (refunded > 0) add('refunded', 'Devolução já feita', true, `${brl(refunded)} devolvido(s) antes`)

  const facts = {
    vendedor: org?.name ?? null,
    contestacao: { tipo: d.kind === 'med' ? 'MED (Pix)' : 'chargeback (cartão)', motivo_informado: d.reason ?? null, enquadramento: GROUND_LABEL[ground], valor: brl(d.amount), prazo: when(d.due_at), aberta_em: when(d.created_at) },
    pagamento: p ? {
      valor: brl(p.amount), metodo: METHOD[p.method] ?? p.method, descricao: p.description, criado_em: when(p.created_at), pago_em: when(p.paid_at),
      id_pix_end_to_end: p.end_to_end_id, devolvido: refunded ? brl(refunded) : null, assinatura: !!p.subscription_id,
      cartao: card ? `${card.brand ?? 'cartão'} final ${card.last4}, titular ${card.holder_name}` : null,
      origem: p.tracking?.utm_source ?? p.tracking?.src ?? null, codigo_do_comprovante: receiptCode(p.id),
      dados_extras: Object.keys(p.metadata ?? {}).length ? JSON.stringify(p.metadata).slice(0, 1000) : null,
    } : 'pagamento não encontrado na SuyPay',
    sessao_de_pagamento: client.user_agent || client.ip ? {
      aparelho: browserOf(client.user_agent), ip: maskIp(client.ip), abriu_a_pagina_em: when(client.viewed_at), escolheu_a_forma_em: when(client.chosen_at), abriu_o_comprovante_em: when(client.receipt_viewed_at),
    } : null,
    comprador: c ? {
      nome: c.name, documento: maskDoc(c.document), informou_email: !!c.email, informou_telefone: !!c.phone, informou_endereco: !!c.address,
      compras_anteriores_pagas: history?.paid ?? 0, primeira_compra_paga: when(history?.first_paid), outras_contestacoes: others?.n ?? 0,
    } : null,
    entrega: f ? {
      tipo: { physical: 'produto enviado', digital: 'produto digital ou acesso', service: 'serviço prestado' }[f.type], transportadora: f.carrier ?? null, rastreio: f.tracking_code ?? null,
      entregue_em: when(f.delivered_at), recebido_por: f.delivered_to ?? null, acesso_liberado_em: when(f.access_granted_at),
      acessos: f.access_log?.slice(0, 15).map((a) => `${when(a.at)}: ${a.what}${a.ip ? ` (IP ${maskIp(a.ip)})` : ''}`) ?? [],
      nota_fiscal: f.invoice_number ?? (f.invoice_url ? 'link enviado' : null), contato_com_o_cliente: f.customer_contact ?? null, observacoes: f.notes ?? null,
    } : null,
    regra_do_banco_central: d.kind === 'med' ? MED_RULE[ground] : null,
  }
  // proof links that leave SuyPay: the dossier first (it holds everything), then the merchant's own documents
  const urls = [dossierUrl(d.id), ...(f?.tracking_url ? [f.tracking_url] : []), ...(f?.invoice_url ? [f.invoice_url] : []), ...(f?.urls ?? [])]
  return { org, payment: p ?? null, customer: c ?? null, card: card ?? null, ground, proofs, facts, urls: [...new Set(urls)].slice(0, 10), fulfillment: f, client, receipt: p ? receiptCode(p.id) : null, paymentLink: p ? paymentUrl(p.id) : null }
}
export type Evidence = Awaited<ReturnType<typeof gatherEvidence>>

function deliveryLine(f: Fulfillment) {
  return [
    { physical: 'Produto enviado', digital: 'Produto digital', service: 'Serviço prestado' }[f.type],
    f.carrier && f.tracking_code ? `${f.carrier} ${f.tracking_code}` : f.tracking_code && `rastreio ${f.tracking_code}`,
    f.delivered_at && `entregue em ${when(f.delivered_at)}`,
    f.access_granted_at && `acesso liberado em ${when(f.access_granted_at)}`,
    f.access_log?.length && `${f.access_log.length} acesso(s) registrado(s)`,
    f.invoice_number && `NF ${f.invoice_number}`,
  ].filter(Boolean).join(' · ')
}

/**
 * The defense written without the AI, from the same facts: every MED gets one even when the AI is off or failed.
 * Short, formal, first person plural, and only what is known.
 */
export function templateDefense(d: any, e: Evidence, max: number, links = true) {
  const p = e.payment, c = e.customer, f = e.fulfillment, s = e.client
  const parts: string[] = []
  const what = p?.description ? `"${p.description}"` : 'a venda'
  parts.push(`${e.org?.name ?? 'O vendedor'} contesta ${d.kind === 'med' ? 'a solicitação de devolução (MED)' : 'o chargeback'} referente a ${what}, no valor de ${brl(p?.amount ?? d.amount)}${p?.paid_at ? `, paga por ${METHOD[p.method] ?? p.method} em ${when(p.paid_at)}` : ''}${p?.end_to_end_id ? `, Pix ${p.end_to_end_id}` : ''}.`)
  if (c) parts.push(`O comprador foi identificado antes do pagamento: ${c.name}${c.document ? `, CPF/CNPJ ${maskDoc(c.document)}` : ''}${c.email ? ', com e-mail informado' : ''}${c.phone ? ' e celular informado' : ''}.`)
  if (s.user_agent || s.ip) parts.push(`O próprio comprador gerou o pagamento na nossa página de pagamento${s.chosen_at ? ` em ${when(s.chosen_at)}` : ''}${s.user_agent ? `, pelo ${browserOf(s.user_agent)}` : ''}${s.ip ? `, IP ${maskIp(s.ip)}` : ''}.`)
  if (f) parts.push(`Entrega: ${deliveryLine(f)}.${f.delivered_to ? ` Recebido por ${f.delivered_to}.` : ''}`)
  if (s.receipt_viewed_at) parts.push(`O comprador abriu o comprovante da compra em ${when(s.receipt_viewed_at)} (código ${e.receipt}).`)
  const prev = (e.facts.comprador as any)?.compras_anteriores_pagas ?? 0
  if (prev > 0) parts.push(`É cliente recorrente, com ${prev} compra(s) anterior(es) paga(s).`)
  if (d.kind === 'med') parts.push(MED_RULE[e.ground])
  parts.push(`Não há indício de fraude cometida pelo vendedor. Pedimos que a contestação seja considerada improcedente e o valor mantido.${links ? ` Dossiê completo da venda: ${dossierUrl(d.id)}` : ''}`)
  let text = parts.join(' ')
  if (text.length > max) text = text.slice(0, max).replace(/[^.!?]*$/, '').trim()
  return text
}
