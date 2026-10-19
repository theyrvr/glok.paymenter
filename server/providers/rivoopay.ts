import { bareBase64, digits, http, ProviderError, type PaymentStatus, type ProviderAdapter, type ProviderContext, type ProviderPayment } from './types.js'

// RivooPay: dynamic Pix charges. The same key works in both environments: test charges go with devMode: true
// and can be confirmed through the documented simulate-payment endpoint.
const BASE = 'https://api.rivoopay.com'

const STATUS: Record<string, PaymentStatus> = { PENDING: 'pending', PROCESSING: 'pending', PAID: 'succeeded', RECEIVED: 'succeeded', COMPLETED: 'succeeded', EXPIRED: 'canceled' }

function api(ctx: ProviderContext, path: string, init: { body?: unknown; idempotencyKey?: string; method?: string } = {}) {
  return http('rivoopay', `${BASE}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: {
      'X-API-KEY': ctx.credentials.api_key, 'Content-Type': 'application/json',
      ...(init.idempotencyKey ? { 'Idempotency-Key': init.idempotencyKey } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
}

function charge(ctx: ProviderContext, r: any): ProviderPayment {
  const c = r?.data ?? r
  if (!c?.id) throw new ProviderError('rivoopay', 'Resposta incompleta da RivooPay.', true, 502, undefined, 'provider_unavailable')
  // A test charge answering in production (or the reverse) means the key or the account is mixed up
  if (typeof c.devMode === 'boolean' && c.devMode !== (ctx.environment !== 'production')) {
    throw new ProviderError('rivoopay', 'Essa cobrança é de outro ambiente da RivooPay.', false, 409, undefined, 'not_found')
  }
  const status = STATUS[c.paymentStatus ?? c.status] ?? 'pending'
  return {
    providerPaymentId: c.id,
    status,
    paidAt: c.paymentDate ?? null,
    nextAction: status === 'pending' && c.brCode ? { type: 'pix_qr', qr_code: c.brCode, qr_code_base64: bareBase64(c.brCodeBase64), expires_at: c.expiresAt ?? null } : { type: 'none' },
    checkoutUrl: c.url ?? null,
    raw: c,
  }
}

export const rivoopay: ProviderAdapter = {
  id: 'rivoopay',
  name: 'RivooPay',
  methods: ['pix'],
  credentialFields: [
    { key: 'api_key', label: 'Chave de API', secret: true, help: 'No painel da RivooPay. No modo de teste a SuyPay cria as cobranças com devMode, sem dinheiro de verdade.' },
  ],
  defaultFees: { pix: { pct: 0, fixed: 0 } },
  capabilities: {
    disputesNote: 'A RivooPay não avisa MED pela API: as contestações são tratadas no painel dela.',
    hostedCheckout: true, partialRefund: false, requires: { pix: ['document', 'email', 'phone'] },
  },

  async verify(ctx) { await api(ctx, '/webhook') },

  async create(ctx, input) {
    if (input.method !== 'pix') throw new ProviderError('rivoopay', 'A RivooPay aceita apenas Pix.', false, 400, undefined, 'invalid_data')
    if (input.amount < 500) throw new ProviderError('rivoopay', 'O valor mínimo da RivooPay é R$ 5,00.', false, 400, undefined, 'invalid_data')
    const c = input.customer
    const a = c.address
    const r = await api(ctx, '/charge/pix', {
      idempotencyKey: input.idempotencyKey,
      body: {
        amount: input.amount,
        customer: {
          taxId: digits(c.document), name: c.name, email: c.email, phone: digits(c.phone).replace(/^55(?=\d{10,11}$)/, ''),
          ...(a ? { postalCode: digits(a.zip) || undefined, address: a.street, district: a.neighborhood, number: a.number, line1: a.complement } : {}),
        },
        expiresIn: Math.max(300, (input.expires_in_minutes ?? 30) * 60),
        externalId: input.reference,
        devMode: ctx.environment !== 'production',
      },
    })
    return charge(ctx, r)
  },

  async retrieve(ctx, id) { return charge(ctx, await api(ctx, `/charge/${encodeURIComponent(id)}`)) },

  async simulatePayment(ctx, id) {
    if (ctx.environment === 'production') throw new ProviderError('rivoopay', 'Simulação disponível apenas no modo de teste.', false, 400)
    await api(ctx, `/charge/${encodeURIComponent(id)}/simulate-payment`, { method: 'POST' })
  },

  async refund() {
    throw new ProviderError('rivoopay', 'A RivooPay não oferece devolução pela API. Devolva pelo painel da RivooPay.', false, 400, undefined, 'not_refundable')
  },

  async parseWebhook(ctx, wh) {
    // Deliveries are not signed: the token in the URL identifies the account and the charge is read back with its key
    let body: any
    try { body = JSON.parse(wh.body) } catch { throw new ProviderError('rivoopay', 'Aviso inválido.', false, 400, undefined, 'invalid_data') }
    const id = body?.charge?.id
    if (!id || !/^[A-Za-z0-9_-]{4,64}$/.test(String(id))) return null
    const p = await this.retrieve(ctx, String(id))
    return { providerPaymentId: p.providerPaymentId, status: p.status, paidAt: p.paidAt, raw: body }
  },
}
