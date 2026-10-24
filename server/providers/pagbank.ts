import { digits, findPixCode, http, ProviderError, type Customer, type PaymentStatus, type ProviderAdapter, type ProviderContext, type ProviderPayment } from './types.js'

// PagBank (PagSeguro) API de Pedidos. SuyPay creates one order per payment and keeps the order id (ORDE_), which is
// what the webhooks and GET /orders point to; refunds and cancels go to the order's charge (CHAR_). Pix is the
// order's QR code: it has no charge until someone pays it. Card takes the card data in the body, so only cards from
// SuyPay's vault go there, through the vault proxy, stored at PagBank on the first approval (card.id) for the cycles.
const BASE = (env: string) => (env === 'production' ? 'https://api.pagseguro.com' : 'https://sandbox.api.pagseguro.com')

const STATUS: Record<string, PaymentStatus> = {
  WAITING: 'pending', IN_ANALYSIS: 'processing', AUTHORIZED: 'processing', PAID: 'succeeded', DECLINED: 'failed', CANCELED: 'canceled',
}

function api(ctx: ProviderContext, path: string, init: { method?: string; body?: unknown; idem?: string; vault?: boolean } = {}) {
  return http('pagbank', `${BASE(ctx.environment)}${path}`, {
    vault: init.vault ? ctx : undefined,
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: {
      Authorization: `Bearer ${ctx.credentials.token}`, 'Content-Type': 'application/json', Accept: 'application/json',
      ...(init.idem ? { 'x-idempotency-key': init.idem } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
}

function phones(p?: string | null) {
  const d = digits(p).replace(/^55(?=\d{10,11}$)/, '')
  return d.length >= 10 ? [{ country: '55', area: d.slice(0, 2), number: d.slice(2), type: 'MOBILE' }] : undefined
}

function address(a: Customer['address']) {
  if (!a?.zip) return undefined
  return {
    street: a.street, number: a.number || 'S/N', complement: a.complement || undefined, locality: a.neighborhood, city: a.city,
    region_code: a.state, region: a.state, country: 'BRA', postal_code: digits(a.zip),
  }
}

const link = (links: any[] | undefined, rel: string) => (links ?? []).find((l) => l?.rel === rel)?.href ?? null

/** The order as SuyPay sees it: the latest charge decides; with no charge yet, a Pix QR is still waiting */
function normalize(o: any): ProviderPayment {
  const ch = [...(o.charges ?? [])].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).pop()
  const qr = o.qr_codes?.[0]
  const out: ProviderPayment = { providerPaymentId: o.id, status: 'pending', fee: null, nextAction: { type: 'none' }, raw: o }
  if (!ch) {
    const code = qr?.text ?? findPixCode(o)
    if (code) out.nextAction = { type: 'pix_qr', qr_code: code, qr_code_base64: null, expires_at: qr?.expiration_date ?? null }
    return out
  }
  const paid = Number(ch.amount?.summary?.paid ?? 0)
  const refunded = Number(ch.amount?.summary?.refunded ?? 0)
  let status = STATUS[ch.status] ?? 'pending'
  // a paid charge canceled later was refunded; summary.refunded says how much
  if ((status === 'canceled' || status === 'succeeded') && paid > 0 && refunded > 0) status = refunded >= paid ? 'refunded' : 'partially_refunded'
  out.status = status
  out.paidAt = ch.paid_at ?? null
  out.amountRefunded = refunded
  if (ch.payment_method?.type === 'CREDIT_CARD' && ch.payment_method.card?.id) out.savedCard = ch.payment_method.card.id
  if (status === 'pending' && ch.payment_method?.type === 'BOLETO') {
    const b = ch.payment_method.boleto ?? {}
    out.nextAction = { type: 'boleto', barcode: b.barcode ?? null, digitable_line: b.formatted_barcode ?? b.barcode ?? null, url: link(ch.links, 'BOLETO.PDF') ?? link(ch.links, 'BOLETO.IMAGE'), pdf: link(ch.links, 'BOLETO.PDF'), due_date: b.due_date ?? null }
  }
  return out
}

/** The charge refunds and cancels point to: the paid one, else the latest */
async function chargeOf(ctx: ProviderContext, orderId: string) {
  const o = await api(ctx, `/orders/${encodeURIComponent(orderId)}`)
  const charges: any[] = o.charges ?? []
  return charges.find((c) => c.status === 'PAID') ?? charges[charges.length - 1] ?? null
}

export const pagbank: ProviderAdapter = {
  id: 'pagbank',
  name: 'PagBank',
  methods: ['pix', 'card', 'boleto'],
  credentialFields: [
    { key: 'token', label: 'Token', secret: true, help: 'No PagBank: Minha conta › Integrações › Gerar token. Para o modo de teste, gere o token na conta de sandbox (portaldev.pagbank.com.br).' },
  ],
  defaultFees: { pix: { pct: 0, fixed: 0 }, card: { pct: 0, fixed: 0 }, boleto: { pct: 0, fixed: 0 } },
  capabilities: {
    // the first charge sends the card with its CVC and asks PagBank to store it; the cycles use the stored card id
    vaultCard: { cvcRequired: true, requires: ['document', 'email', 'phone'] },
    // Orders API: boleto from R$ 0,20; card from R$ 1,00 on Visa (R$ 0,20 on other brands, unknown when routing),
    // each installment from R$ 5,00
    minimumAmount: { boleto: 20, card: 100 }, minimumInstallment: 500,
    maxInstallments: 12, partialRefund: true, refundBoleto: false,
    requires: { pix: ['document', 'email'], boleto: ['document', 'email', 'address'], card: ['document', 'email', 'phone'] },
    disputesNote: 'O PagBank não avisa MED nem chargeback pela API. Responda no painel do PagBank; se o dinheiro voltar ao cliente, a SuyPay marca o pagamento como devolvido.',
  },

  // An order that doesn't exist answers 404 with a valid token and 401 with a wrong one
  async verify(ctx) {
    try {
      await api(ctx, '/orders/ORDE_00000000-0000-0000-0000-000000000000')
    } catch (e) {
      if (e instanceof ProviderError && (e.status === 404 || e.status === 400)) return
      throw e
    }
  },

  async create(ctx, input) {
    const c = input.customer
    const order: Record<string, unknown> = {
      reference_id: input.reference.slice(0, 64),
      customer: { name: c.name.slice(0, 120), email: c.email ?? undefined, tax_id: digits(c.document) || undefined, phones: phones(c.phone) },
      items: [{ reference_id: 'suypay', name: (input.description || 'Pagamento').slice(0, 100), quantity: 1, unit_amount: input.amount }],
      notification_urls: [input.notificationUrl],
    }
    const charge = (payment_method: Record<string, unknown>) => ({
      reference_id: input.reference.slice(0, 64), description: (input.description || 'Pagamento').slice(0, 64),
      amount: { value: input.amount, currency: 'BRL' }, payment_method,
      metadata: Object.fromEntries(Object.entries({ ...input.metadata, suypay_payment_id: input.reference }).slice(0, 20)),
    })
    let vault = false
    if (input.method === 'pix') {
      order.qr_codes = [{ amount: { value: input.amount }, expiration_date: new Date(Date.now() + (input.expires_in_minutes ?? 60 * 24) * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z') }]
    } else if (input.method === 'boleto') {
      const a = address(c.address)
      if (!a) throw new ProviderError('pagbank', 'O boleto do PagBank pede o endereço do cliente.', false, 400, undefined, 'invalid_data')
      order.charges = [charge({
        type: 'BOLETO',
        boleto: {
          due_date: new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10),
          instruction_lines: { line_1: 'Pagamento processado pela SuyPay', line_2: (input.description || 'Não receber após o vencimento').slice(0, 75) },
          holder: { name: c.name.slice(0, 120), tax_id: digits(c.document), email: c.email, address: a },
        },
      })]
    } else {
      const card = input.card
      const v = card?.vault
      const holder = { name: (v?.holderName ?? card?.holder_name ?? c.name).slice(0, 30), tax_id: digits(c.document) || undefined }
      let data: Record<string, unknown>
      if (card?.saved) data = { id: card.saved, ...(v?.cvc ? { security_code: v.cvc } : {}), holder }
      else if (v) {
        if (!v.cvc) throw new ProviderError('pagbank', 'O primeiro pagamento com este cartão no PagBank precisa do CVV. Peça o cartão de novo ao cliente.', false, 400, undefined, 'invalid_card')
        data = { number: v.number, exp_month: v.expMonth, exp_year: v.expYear, security_code: v.cvc, holder, store: true }
      } else if (card?.token) data = { encrypted: card.token, holder, store: !!card.recurring }
      else throw new ProviderError('pagbank', 'Falta o cartão: use um cartão salvo no cofre da SuyPay (card_...) ou o cartão criptografado pelo SDK do PagBank.', false, 400, undefined, 'invalid_card')
      vault = !!v && (!card?.saved || !!v.cvc)
      order.charges = [charge({
        type: 'CREDIT_CARD', installments: card?.recurring ? 1 : card?.installments ?? 1, capture: true,
        card: data,
        ...(card?.recurring ? { recurring: { type: card.initiator === 'merchant' ? 'SUBSEQUENT' : 'INITIAL' } } : {}),
      })]
    }
    const o = await api(ctx, '/orders', { body: order, idem: input.idempotencyKey, vault })
    const out = normalize(o)
    if (input.method === 'card' && out.status === 'failed') {
      const r = o.charges?.[0]?.payment_response ?? {}
      const err = new ProviderError('pagbank', r.message || 'Cartão recusado', false, 402)
      if (err.code === 'unknown' || err.code === 'invalid_data') err.code = 'card_declined'
      throw err
    }
    return out
  },

  async retrieve(ctx, id) { return normalize(await api(ctx, `/orders/${encodeURIComponent(id)}`)) },

  async refund(ctx, id, amount, method) {
    if (method === 'boleto') throw new ProviderError('pagbank', 'Boleto pago não volta pela API do PagBank. Devolva pelo painel dele.', false, 400, undefined, 'not_refundable')
    const ch = await chargeOf(ctx, id)
    if (!ch || ch.status !== 'PAID') throw new ProviderError('pagbank', 'O PagBank não tem pagamento aprovado neste pedido.', false, 400, undefined, 'not_refundable')
    const r = await api(ctx, `/charges/${encodeURIComponent(ch.id)}/cancel`, { body: { amount: { value: amount } }, idem: `rf-${ch.id}-${amount}-${Date.now()}` })
    return { providerRefundId: `${ch.id}:refund:${amount}:${Number(r.amount?.summary?.refunded ?? 0)}`, status: r.status === 'CANCELED' || Number(r.amount?.summary?.refunded ?? 0) > 0 ? 'succeeded' : 'pending' }
  },

  // Only a boleto or card waiting can be canceled; a Pix QR has no charge to cancel and expires by itself
  async cancel(ctx, id, method) {
    const ch = await chargeOf(ctx, id)
    if (!ch) throw new ProviderError('pagbank', method === 'pix' ? 'O Pix do PagBank não se cancela pela API: ele vence sozinho.' : 'O PagBank não encontrou a cobrança.', false, 400, undefined, 'not_cancelable')
    await api(ctx, `/charges/${encodeURIComponent(ch.id)}/cancel`, { body: { amount: { value: Number(ch.amount?.value ?? 0) } } })
  },

  // The notification URL carries SuyPay's token (checked before this runs); the order is always read back from the API
  async parseWebhook(ctx, wh) {
    let body: any
    try { body = JSON.parse(wh.body || '{}') } catch { throw new ProviderError('pagbank', 'Aviso inválido.', false, 400, undefined, 'invalid_data') }
    const id = String(body?.id ?? '')
    if (!/^ORDE_[0-9A-Fa-f-]{8,64}$/.test(id)) return null
    const p = await this.retrieve(ctx, id)
    return { providerPaymentId: p.providerPaymentId, status: p.status, paidAt: p.paidAt, amountRefunded: p.amountRefunded, raw: body }
  },
}
