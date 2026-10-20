import { digits, http, ProviderError, toCents, type DisputeStatus, type PaymentStatus, type ProviderAdapter, type ProviderContext, type ProviderEvent, type ProviderPayment } from './types.js'

// Appmax works with orders: customer → order → payment of the order. The order id is our provider payment id.
// OAuth2 client_credentials, token valid for 1h, no refresh token. Amounts in cents on the API, in reais on webhooks.
const AUTH = (env: string) => (env === 'production' ? 'https://auth.appmax.com.br' : 'https://auth.sandboxappmax.com.br')
const API = (env: string) => (env === 'production' ? 'https://api.appmax.com.br' : 'https://api.sandboxappmax.com.br')

const STATUS: Record<string, PaymentStatus> = {
  pendente: 'pending', aguardando_pagamento: 'pending', autorizado: 'processing', aprovado: 'succeeded', integrado: 'succeeded',
  pendente_integracao: 'succeeded', pendente_integracao_em_analise: 'succeeded', cancelado: 'canceled', estornado: 'refunded',
  recusado_por_risco: 'failed', chargeback_em_tratativa: 'succeeded', chargeback_em_disputa: 'succeeded',
  chargeback_perdido: 'refunded', chargeback_vencido: 'succeeded',
}
const DISPUTE: Record<string, DisputeStatus> = {
  chargeback_em_tratativa: 'open', chargeback_em_disputa: 'under_review', chargeback_perdido: 'lost', chargeback_vencido: 'won',
}

const tokens = new Map<string, { token: string; exp: number }>()

async function token(ctx: ProviderContext) {
  const k = `${ctx.credentials.client_id}:${ctx.environment}`
  const c = tokens.get(k)
  if (c && c.exp > Date.now()) return c.token
  const r = await http('appmax', `${AUTH(ctx.environment)}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: ctx.credentials.client_id, client_secret: ctx.credentials.client_secret }).toString(),
  })
  tokens.set(k, { token: r.access_token, exp: Date.now() + ((r.expires_in ?? 3600) - 60) * 1000 })
  return r.access_token as string
}

async function api(ctx: ProviderContext, path: string, body?: unknown, opts: { vault?: boolean } = {}) {
  const call = async () => http('appmax', `${API(ctx.environment)}${path}`, {
    method: body ? 'POST' : 'GET', vault: opts.vault ? ctx : undefined,
    headers: { Authorization: `Bearer ${await token(ctx)}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  try {
    return (await call()).data
  } catch (e) {
    // expired token: get a new one and try once more
    if (e instanceof ProviderError && e.status === 401) { tokens.delete(`${ctx.credentials.client_id}:${ctx.environment}`); return (await call()).data }
    throw e
  }
}

/** "Y-m-d H:i:s" in São Paulo → ISO */
const brTime = (s?: string | null) => (s ? new Date(`${s.replace(' ', 'T')}-03:00`).toISOString() : null)

function fromOrder(d: any): ProviderPayment {
  const o = d.order ?? d
  return {
    providerPaymentId: String(o.id),
    status: STATUS[o.status] ?? 'pending',
    paidAt: brTime(d.payment?.paid_at),
    // "estornado" is a refund (in SuyPay or in the Appmax dashboard); a lost chargeback has its own status
    amountRefunded: o.status === 'estornado' && o.total_paid ? Number(o.total_paid) : undefined,
    raw: d,
  }
}

export const appmax: ProviderAdapter = {
  id: 'appmax',
  name: 'Appmax',
  methods: ['pix', 'card', 'boleto'],
  credentialFields: [
    { key: 'client_id', label: 'Client ID', help: 'Na Appmax: menu API › Credenciais › Gerar credenciais.' },
    { key: 'client_secret', label: 'Client Secret', secret: true, help: 'Aparece uma vez só, quando você gera. Se perdeu, gere um novo.' },
  ],
  defaultFees: { pix: { pct: 0.99, fixed: 0 }, card: { pct: 4.99, fixed: 0 }, boleto: { pct: 0, fixed: 349 } },
  capabilities: {
    disputes: true, partialRefund: true, maxInstallments: 12, requires: { pix: ['email', 'phone'], card: ['document', 'email', 'phone'], boleto: ['document', 'email', 'phone'] },
    vaultCard: { cvcRequired: true, requires: ['document', 'email', 'phone'] },
  },

  async verify(ctx) {
    tokens.delete(`${ctx.credentials.client_id}:${ctx.environment}`)
    await token(ctx)
  },

  async create(ctx, input) {
    const c = input.customer
    const doc = digits(c.document)
    if (!c.email) throw new ProviderError('appmax', 'A Appmax precisa do e-mail do cliente.', false, 400, undefined, 'missing_email')
    const phone = digits(c.phone).replace(/^55(?=\d{10,11}$)/, '')
    if (phone.length < 10) throw new ProviderError('appmax', 'A Appmax precisa do celular do cliente com DDD.', false, 400, undefined, 'missing_phone')
    if (input.method !== 'pix' && !doc) throw new ProviderError('appmax', 'A Appmax precisa do CPF ou CNPJ para boleto e cartão.', false, 400, undefined, 'missing_document')
    const [first, ...rest] = c.name.trim().split(/\s+/)
    const a = c.address
    const customer = await api(ctx, '/v1/customers', {
      first_name: first, last_name: rest.join(' ') || first, email: c.email, phone, ip: input.remoteIp ?? '127.0.0.1',
      document_number: doc || undefined,
      address: a?.zip ? { postcode: digits(a.zip), street: a.street, number: a.number, complement: a.complement, district: a.neighborhood, city: a.city, state: a.state } : undefined,
    })
    const product = { sku: 'suypay', name: (input.description || `Pagamento ${input.reference}`).slice(0, 120), quantity: 1, unit_value: input.amount, type: 'digital' }
    const { order } = await api(ctx, '/v1/orders', { customer_id: customer.customer.id, products: [product], products_value: input.amount, discount_value: 0, shipping_value: 0 })
    const id = String(order.id)

    if (input.method === 'pix') {
      const exp = input.expires_in_minutes
        ? new Date(Date.now() + input.expires_in_minutes * 60_000 - 3 * 3600_000).toISOString().slice(0, 19).replace('T', ' ')
        : undefined
      const r = await api(ctx, '/v1/payments/pix', { order_id: order.id, payment_data: { pix: { document_number: doc || undefined, expiration_date: exp } } })
      return {
        providerPaymentId: id, status: 'pending', raw: r,
        nextAction: { type: 'pix_qr', qr_code: r.payment.pix_emv, qr_code_base64: r.payment.pix_qrcode ?? null, expires_at: brTime(r.payment.pix_expiration_date) },
      }
    }
    if (input.method === 'boleto') {
      const r = await api(ctx, '/v1/payments/boleto', { order_id: order.id, payment_data: { boleto: { document_number: doc } } })
      return {
        providerPaymentId: id, status: 'pending', raw: r,
        nextAction: { type: 'boleto', digitable_line: r.boleto.digitable_line, barcode: null, url: r.boleto.pdf_url, pdf: r.boleto.pdf_url, due_date: r.boleto.due_date },
      }
    }
    const card = input.card
    let cardToken = card?.token ?? card?.saved
    let savedCard: string | null = null
    if (!cardToken && card?.vault) {
      // a vault card the first time on this account: Appmax tokenizes it (with the CVC), and the token is reused for
      // the next charges of the same card (repurchase and recurrence)
      const v = card.vault
      const t = await api(ctx, '/v1/payments/tokenize', { payment_data: { credit_card: { number: v.number, cvv: v.cvc, expiration_month: v.expMonth, expiration_year: v.expYear2, holder_name: v.holderName } } }, { vault: true })
      cardToken = t?.token ?? t?.credit_card?.token ?? t?.payment_data?.credit_card?.token
      if (!cardToken) throw new ProviderError('appmax', 'A Appmax não devolveu o token do cartão.', false, 422, undefined, 'invalid_card')
      savedCard = cardToken
    }
    if (!cardToken) throw new ProviderError('appmax', 'Falta o token do cartão (gerado pelo Appmax JS).', false, 400, undefined, 'invalid_card')
    try {
      const r = await api(ctx, '/v1/payments/credit-card', {
        order_id: order.id, customer_id: customer.customer.id,
        payment_data: { credit_card: { token: cardToken, holder_document_number: doc, holder_name: card?.vault?.holderName ?? card?.holder_name ?? c.name, installments: card?.recurring ? 1 : card?.installments ?? 1 } },
      })
      const n = fromOrder(r)
      if (n.status === 'canceled' || n.status === 'failed') throw new ProviderError('appmax', r.order?.status ?? 'not authorized', false, 402, r, n.status === 'failed' ? 'fraud_suspected' : 'card_declined')
      return { ...n, providerPaymentId: id, savedCard }
    } catch (e) {
      // "Payment not authorized" comes back as 400: a decline, not a data problem
      if (e instanceof ProviderError && e.status === 400) { e.code = 'card_declined'; e.retriable = false }
      throw e
    }
  },

  async retrieve(ctx, id) {
    return fromOrder(await api(ctx, `/v1/orders/${id}`))
  },

  async refund(ctx, id, amount, method) {
    if (method === 'boleto') throw new ProviderError('appmax', 'Boleto pago só volta pelo painel da Appmax.', false, 400, undefined, 'not_refundable')
    const d = await api(ctx, `/v1/orders/${id}`)
    const total = Number(d.order?.total_paid ?? 0)
    const full = !total || amount >= total
    await api(ctx, '/v1/orders/refund-request', full ? { order_id: Number(id), type: 'total' } : { order_id: Number(id), type: 'partial', value: amount })
    return { providerRefundId: `${id}:refund:${amount}:${Date.now()}`, status: 'pending' }
  },

  // Appmax webhooks carry no signature. The URL has our per-account token, and we never trust the body:
  // the order is fetched again from the API before anything changes.
  async parseWebhook(ctx, wh) {
    const body = JSON.parse(wh.body || '{}')
    const orderId = body.data?.order_id
    if (!orderId || !['order', 'payment'].includes(body.event_type)) return null
    const p = await this.retrieve(ctx, String(orderId))
    const raw = p.raw as any
    const total = body.data?.total, net = body.data?.merchant_total
    const out: ProviderEvent = {
      providerPaymentId: p.providerPaymentId, status: p.status, paidAt: p.paidAt ?? brTime(body.data?.paid_at), amountRefunded: p.amountRefunded,
      fee: total != null && net != null ? toCents(total) - toCents(net) : null,
      endToEndId: body.data?.payment_info?.pix?.end_to_end_id ?? null,
      raw: body,
    }
    const ds = DISPUTE[raw.order?.status]
    if (ds) out.dispute = { providerDisputeId: `cb:${p.providerPaymentId}`, kind: 'chargeback', status: ds, amount: raw.order?.total_paid ?? null, reason: null, dueAt: null }
    return out
  },
}
