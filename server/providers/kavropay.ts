import { bareBase64, digits, http, ProviderError, toCents, verifyTimestampedHmac, type PaymentStatus, type PayoutStatus, type PixKeyType, type ProviderAdapter, type ProviderContext, type ProviderPayment, type ProviderPayout } from './types.js'

// KavroPay (docs.kavropay.online): dynamic Pix charges, Pix withdrawals and balance. One base URL for both
// environments: the key decides (kvk_test_ sandbox, kvk_live_ production), and every answer says which one it was.
// Amounts go in cents (amountCents) and come back in reais.
const BASE = 'https://api.kavropay.online/v1'

const STATUS: Record<string, PaymentStatus> = { waiting_payment: 'pending', paid: 'succeeded', expired: 'canceled', cancelled: 'canceled', canceled: 'canceled', refunded: 'refunded', chargeback: 'succeeded' }
const PAYOUT: Record<string, PayoutStatus> = { pending: 'pending', processing: 'processing', paid_out: 'paid', completed: 'paid', failed: 'failed' }
const KEY_TYPE: Record<PixKeyType, string> = { cpf: 'CPF', cnpj: 'CNPJ', email: 'EMAIL', phone: 'PHONE', random: 'EVP' }

const isTestKey = (key: string) => /^(kvk|sk)_test_/.test(key)

function api(ctx: ProviderContext, path: string, init: { body?: unknown; idempotencyKey?: string; method?: string } = {}) {
  const key = ctx.credentials.api_key ?? ''
  // a sandbox key in a real account (or the reverse) would create charges in the wrong place
  if (isTestKey(key) !== (ctx.environment !== 'production')) {
    throw new ProviderError('kavropay', ctx.environment === 'production' ? 'Essa é uma chave de teste da KavroPay (kvk_test_). No modo real, use a chave kvk_live_.' : 'Essa é uma chave real da KavroPay (kvk_live_). No modo de teste, use a chave kvk_test_.', false, 400, undefined, 'invalid_data')
  }
  return http('kavropay', `${BASE}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: {
      Authorization: `Bearer ${key}`, 'Content-Type': 'application/json',
      ...(init.idempotencyKey ? { 'Idempotency-Key': init.idempotencyKey.slice(0, 100) } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
}

const cents = (v: unknown) => (v == null || v === '' ? null : toCents(v as number))

function charge(ctx: ProviderContext, r: any): ProviderPayment {
  if (!r?.id || !r.status) throw new ProviderError('kavropay', 'Resposta incompleta da KavroPay.', true, 502, undefined, 'provider_unavailable')
  if (typeof r.livemode === 'boolean' && r.livemode !== (ctx.environment === 'production')) {
    throw new ProviderError('kavropay', 'Essa cobrança é de outro ambiente da KavroPay.', false, 409, undefined, 'not_found')
  }
  const status = STATUS[r.status] ?? 'pending'
  return {
    providerPaymentId: r.id,
    status,
    fee: cents(r.fee),
    paidAt: r.paid_at ?? null,
    endToEndId: r.end_to_end_id ?? null,
    nextAction: status === 'pending' && r.pix_copy_paste ? { type: 'pix_qr', qr_code: r.pix_copy_paste, qr_code_base64: bareBase64(r.qr_code_base64), expires_at: r.expires_at ?? null } : { type: 'none' },
    amountRefunded: r.status === 'refunded' ? cents(r.amount) : undefined,
    checkoutUrl: typeof r.payment_link === 'string' ? r.payment_link : null,
    raw: r,
  }
}

function withdrawal(r: any): ProviderPayout {
  if (!r?.id || !r.status) throw new ProviderError('kavropay', 'Resposta incompleta da KavroPay.', true, 502, undefined, 'provider_unavailable')
  const status = PAYOUT[r.status] ?? 'processing'
  return {
    providerPayoutId: r.id,
    status,
    fee: cents(r.fee),
    failureReason: status === 'failed' ? r.failure_reason ?? r.message ?? null : null,
    paidAt: status === 'paid' ? r.completed_at ?? r.paid_at ?? r.updated_at ?? null : null,
    endToEndId: r.end_to_end_id ?? null,
    raw: r,
  }
}

export const kavropay: ProviderAdapter = {
  id: 'kavropay',
  name: 'KavroPay',
  methods: ['pix'],
  credentialFields: [
    { key: 'api_key', label: 'Chave de API (kvk_…)', secret: true, help: 'No painel da KavroPay: Configurações › Chaves de API. kvk_test_ no modo de teste, kvk_live_ no real. Para saques, a chave precisa do escopo withdrawals:write.' },
    { key: 'webhook_secret', label: 'Segredo do webhook', secret: true, optional: true, help: 'O whsec_ mostrado ao criar o webhook na KavroPay. Com ele conferimos a assinatura de cada aviso; sem ele, a SuyPay confirma cada aviso consultando a cobrança.' },
  ],
  // the public table: 0,99% + R$ 0,50 up to R$ 100 (2,99% + R$ 0,50 above); the merchant adjusts to the contract
  defaultFees: { pix: { pct: 0.99, fixed: 50 } },
  capabilities: {
    disputesNote: 'A KavroPay não avisa MED pela API: a cobrança contestada fica retida no painel dela. Se o dinheiro voltar ao cliente, a SuyPay marca o pagamento como devolvido.',
    partialRefund: false, requires: { pix: ['document'] },
  },

  async verify(ctx) { await api(ctx, '/balance') },

  async balance(ctx) {
    const r = await api(ctx, '/balance')
    return { available: toCents(r.available ?? 0), blocked: cents(r.blocked) || null }
  },

  async create(ctx, input) {
    if (input.method !== 'pix') throw new ProviderError('kavropay', 'A KavroPay aceita apenas Pix.', false, 400, undefined, 'invalid_data')
    if (input.amount < 5) throw new ProviderError('kavropay', 'O valor mínimo da KavroPay é R$ 0,05.', false, 400, undefined, 'invalid_data')
    const c = input.customer
    const r = await api(ctx, '/charges', {
      idempotencyKey: input.idempotencyKey,
      body: {
        amountCents: input.amount,
        description: (input.description || 'Pagamento').slice(0, 140),
        externalId: input.reference,
        expiresInMinutes: input.expires_in_minutes ?? 30,
        notification_url: input.notificationUrl,
        customer: { name: c.name, document: digits(c.document) || undefined, email: c.email || undefined, phone: digits(c.phone).replace(/^55(?=\d{10,11}$)/, '') || undefined },
        metadata: { suypay_payment: input.reference },
      },
    })
    return charge(ctx, r)
  },

  async retrieve(ctx, id) { return charge(ctx, await api(ctx, `/charges/${encodeURIComponent(id)}`)) },

  async simulatePayment(ctx, id) {
    if (ctx.environment === 'production') throw new ProviderError('kavropay', 'Simulação disponível apenas no modo de teste.', false, 400)
    await api(ctx, `/sandbox/charges/${encodeURIComponent(id)}/pay`, { method: 'POST' })
  },

  async refund() {
    throw new ProviderError('kavropay', 'A KavroPay não oferece devolução pela API. Devolva pelo painel da KavroPay.', false, 400, undefined, 'not_refundable')
  },

  async parseWebhook(ctx, wh) {
    // "t=<unix>,v1=<hex>" over "<t>.<raw body>"; the older lowercase header carries the same value
    const header = wh.headers['x-kavro-signature'] ?? wh.headers['x-kavropay-signature']
    if (ctx.credentials.webhook_secret) {
      const parts = Object.fromEntries(String(header ?? '').split(',').map((p) => p.trim().split('=', 2) as [string, string]))
      verifyTimestampedHmac('kavropay', ctx.credentials.webhook_secret, parts.t ?? wh.headers['x-kavro-timestamp'], parts.v1, wh.body)
    }
    let body: any
    try { body = JSON.parse(wh.body) } catch { throw new ProviderError('kavropay', 'Aviso inválido.', false, 400, undefined, 'invalid_data') }
    const event = String(body?.event ?? wh.headers['x-kavro-event'] ?? '')
    const id = body?.id
    if (!id || event === 'ping' || !/^[A-Za-z0-9_-]{4,80}$/.test(String(id))) return null
    // every state is read back with this account's key: an unsigned or forged notice changes nothing
    if (event.startsWith('withdrawal.')) return { providerPaymentId: '', payout: withdrawal(await api(ctx, `/withdrawals/${encodeURIComponent(id)}`)), raw: body }
    if (!event.startsWith('payment.') && !event.startsWith('charge.')) return null
    const p = await this.retrieve(ctx, String(id))
    const r = p.raw as any
    return {
      providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, endToEndId: p.endToEndId, amountRefunded: p.amountRefunded, raw: body,
      // retained by a MED infraction notice: the sale stays paid while the bank decides
      ...(r.status === 'chargeback' ? { dispute: { providerDisputeId: `med:${r.id}`, kind: 'med' as const, status: 'open' as const, amount: cents(r.amount), reason: null, dueAt: null, endToEndId: r.end_to_end_id ?? null } } : {}),
    }
  },

  payouts: {
    destinations: ['pix_key'],
    feeMode: 'added',
    idempotent: true,
    async create(ctx, input) {
      const d = input.destination
      if (d.type !== 'pix_key') throw new ProviderError('kavropay', 'A KavroPay envia saques só para uma chave Pix.', false, 400, undefined, 'invalid_data')
      return withdrawal(await api(ctx, '/withdrawals', {
        idempotencyKey: input.idempotencyKey,
        body: {
          amountCents: input.amount, externalId: input.reference, description: input.description?.slice(0, 140) || undefined,
          pix_key: d.keyType === 'phone' ? digits(d.key).replace(/^55(?=\d{10,11}$)/, '') : d.keyType === 'cpf' || d.keyType === 'cnpj' ? digits(d.key) : d.key,
          pix_key_type: KEY_TYPE[d.keyType],
        },
      }))
    },
    async retrieve(ctx, id) { return withdrawal(await api(ctx, `/withdrawals/${encodeURIComponent(id)}`)) },
  },
}
