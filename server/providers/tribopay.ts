import { bareBase64, digits, http, ProviderError, type PaymentStatus, type PayoutStatus, type ProviderAdapter, type ProviderContext, type ProviderPayment, type ProviderPayout } from './types.js'

// TriboPay (API pública v1): Pix and boleto sold through an offer the merchant creates in TriboPay, and saques
// to the bank account or Pix key registered there. Card takes the raw card number: only cards from SuyPay's vault,
// sent through the vault proxy. The token goes in the query string (?api_token=), as the API asks. Production only.
const BASE = 'https://api.tribopay.com.br/api/public/v1'

const STATUS: Record<string, PaymentStatus> = {
  pending: 'pending', waiting_payment: 'pending', processing: 'processing', paid: 'succeeded', approved: 'succeeded',
  refused: 'failed', failed: 'failed', canceled: 'canceled', cancelled: 'canceled', expired: 'canceled', refunded: 'refunded', chargeback: 'refunded',
}
const PAYOUT: Record<string, PayoutStatus> = { pending: 'pending', processing: 'processing', completed: 'paid', paid: 'paid', failed: 'failed', refused: 'failed', canceled: 'canceled', cancelled: 'canceled' }

function api(ctx: ProviderContext, path: string, body?: unknown, opts: { vault?: boolean } = {}) {
  if (ctx.environment !== 'production') throw new ProviderError('tribopay', 'A TriboPay não publica ambiente de testes. Conecte no modo real.', false, 400, undefined, 'account_not_enabled')
  const sep = path.includes('?') ? '&' : '?'
  return http('tribopay', `${BASE}${path}${sep}api_token=${encodeURIComponent(ctx.credentials.api_token)}`, {
    method: body ? 'POST' : 'GET', vault: opts.vault ? ctx : undefined,
    // the token rides in the URL: named here too so an echo of it in an error is redacted
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Api-Token': ctx.credentials.api_token },
    body: body ? JSON.stringify(body) : undefined,
  }).then((r: any) => {
    if (r?.success === false) throw new ProviderError('tribopay', String(r.message ?? r.error ?? 'Pedido recusado pela TriboPay.').slice(0, 300), false, 422)
    return r?.data ?? r
  })
}

function transaction(t: any): ProviderPayment {
  if (!t?.hash || !t.status) throw new ProviderError('tribopay', 'Resposta incompleta da TriboPay.', true, 502, undefined, 'provider_unavailable')
  const status = STATUS[t.status] ?? 'pending'
  return {
    providerPaymentId: t.hash,
    status,
    fee: t.fee ?? null,
    paidAt: t.paid_at ?? null,
    nextAction: status !== 'pending' ? { type: 'none' }
      : t.pix_code ? { type: 'pix_qr', qr_code: t.pix_code, qr_code_base64: bareBase64(t.qr_code), expires_at: t.expires_at ?? null }
        : t.billet_barcode || t.billet_url ? { type: 'boleto', digitable_line: t.billet_barcode ?? null, barcode: null, url: t.billet_url ?? null, due_date: t.expires_at ? String(t.expires_at).slice(0, 10) : null }
          : { type: 'none' },
    amountRefunded: t.status === 'refunded' && t.amount != null ? Number(t.amount) : undefined,
    raw: t,
  }
}

function transfer(r: any): ProviderPayout {
  if (!r?.hash || !r.status) throw new ProviderError('tribopay', 'Resposta incompleta da TriboPay.', true, 502, undefined, 'provider_unavailable')
  return {
    providerPayoutId: r.hash, status: PAYOUT[r.status] ?? 'processing', fee: r.fee ?? null,
    failureReason: PAYOUT[r.status] === 'failed' ? r.message ?? r.reason ?? null : null,
    paidAt: r.completed_at ?? null, raw: r,
  }
}

export const tribopay: ProviderAdapter = {
  id: 'tribopay',
  name: 'TriboPay',
  methods: ['pix', 'card', 'boleto'],
  environments: ['production'],
  credentialFields: [
    { key: 'api_token', label: 'Token da API', secret: true, help: 'Na TriboPay: Configurações › API. O token vale para a conta inteira; guarde-o só aqui.' },
    { key: 'offer_hash', label: 'Hash da oferta', help: 'A TriboPay só vende por uma oferta. Crie um produto e uma oferta no painel (ou pela API) e cole o hash dela.' },
    { key: 'product_hash', label: 'Hash do produto', help: 'O produto dono da oferta acima. O valor de cada cobrança vem da SuyPay, não do preço cadastrado.' },
  ],
  defaultFees: { pix: { pct: 0, fixed: 0 }, card: { pct: 0, fixed: 0 }, boleto: { pct: 0, fixed: 0 } },
  capabilities: {
    // no saved card: every charge sends the card again, so the CVC is needed (only while the buyer is paying)
    vaultCard: { cvcRequired: true, requires: ['document', 'email', 'phone'] }, maxInstallments: 12,
    disputesNote: 'A TriboPay não avisa MED pela API e trata as contestações no painel dela. Se o dinheiro voltar ao cliente, a SuyPay marca o pagamento como devolvido.',
    partialRefund: true, refundBoleto: false, requires: { pix: ['document', 'email', 'phone'], boleto: ['document', 'email', 'phone', 'address'] },
  },

  async verify(ctx) { await api(ctx, '/balance') },

  async balance(ctx) {
    const r = await api(ctx, '/balance')
    return { available: Number(r.available ?? 0), blocked: r.blocked ?? null }
  },

  async create(ctx, input) {
    const v = input.method === 'card' ? input.card?.vault : undefined
    if (input.method === 'card' && !v) throw new ProviderError('tribopay', 'A TriboPay só recebe cartão salvo no cofre da SuyPay (card_...). O token de outra conta não serve aqui.', false, 400, undefined, 'account_not_enabled')
    const c = input.customer
    const a = c.address ?? {}
    const t = await api(ctx, '/transactions', {
      amount: input.amount,
      offer_hash: ctx.credentials.offer_hash,
      payment_method: { pix: 'pix', boleto: 'billet', card: 'credit_card' }[input.method],
      ...(v ? { card: { number: v.number, holder_name: v.holderName, exp_month: v.expMonth, exp_year: v.expYear, cvv: v.cvc }, installments: input.card?.recurring ? 1 : input.card?.installments ?? 1 } : {}),
      customer: {
        name: c.name, email: c.email, phone_number: digits(c.phone).replace(/^55(?=\d{10,11}$)/, ''), document: digits(c.document),
        street_name: a.street, number: a.number, complement: a.complement, neighborhood: a.neighborhood, city: a.city, state: a.state, zip_code: digits(a.zip) || undefined,
      },
      cart: [{
        product_hash: ctx.credentials.product_hash, title: (input.description || 'Pedido').slice(0, 120), cover: null,
        price: input.amount, quantity: 1, operation_type: 1, tangible: false,
      }],
      expire_in_days: input.method === 'boleto' ? 3 : 1,
      transaction_origin: 'api',
      // src keeps SuyPay's reference; the UTMs go as the buyer brought them
      tracking: { src: input.reference, utm_source: input.tracking?.utm_source, utm_medium: input.tracking?.utm_medium, utm_campaign: input.tracking?.utm_campaign, utm_term: input.tracking?.utm_term, utm_content: input.tracking?.utm_content },
      postback_url: input.notificationUrl,
    }, { vault: !!v })
    const out = transaction(t)
    if (v && out.status === 'failed') throw new ProviderError('tribopay', t.message ?? t.refusal_reason ?? 'Cartão recusado', false, 402, undefined, 'card_declined')
    return out
  },

  async retrieve(ctx, id) { return transaction(await api(ctx, `/transactions/${encodeURIComponent(id)}`)) },

  async refund(ctx, id, amount, method) {
    if (method === 'boleto') throw new ProviderError('tribopay', 'Boleto pago não volta pela API da TriboPay. Devolva pelo painel dela.', false, 400, undefined, 'not_refundable')
    const r = await api(ctx, `/transactions/${encodeURIComponent(id)}/refund`, { amount })
    return { providerRefundId: r.refund_id ?? `${id}:refund:${amount}`, status: r.status === 'completed' || r.status === 'refunded' ? 'succeeded' : r.status === 'failed' ? 'failed' : 'pending' }
  },

  async parseWebhook(ctx, wh) {
    // Postbacks carry no signature. The per-account token in the URL is checked by the inbound route and the
    // transaction is read back with this account's token before anything changes.
    let body: any
    try { body = JSON.parse(wh.body) } catch { throw new ProviderError('tribopay', 'Aviso inválido.', false, 400, undefined, 'invalid_data') }
    const hash = body?.transaction_hash ?? body?.hash ?? body?.data?.hash
    if (!hash || !/^[0-9A-Za-z_-]{4,64}$/.test(String(hash))) return null
    const p = await this.retrieve(ctx, String(hash))
    return { providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, amountRefunded: p.amountRefunded, raw: body }
  },

  payouts: {
    // The destination is the bank account or Pix key the merchant validated inside TriboPay
    destinations: ['account'],
    minAmount: 1000,
    feeMode: 'included',
    async create(ctx, input) {
      if (input.destination.type !== 'account') throw new ProviderError('tribopay', 'A TriboPay saca só para a conta cadastrada no painel dela.', false, 400, undefined, 'invalid_data')
      return transfer(await api(ctx, '/transfers', { amount: input.amount }))
    },
    async retrieve(ctx, id) { return transfer(await api(ctx, `/transfers/${encodeURIComponent(id)}`)) },
  },
}
