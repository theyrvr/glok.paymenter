import { safeEqual } from '../lib/crypto.js'
import { bareBase64, digits, http, ProviderError, type PaymentStatus, type ProviderAdapter, type ProviderContext, type ProviderPayment } from './types.js'

// AbacatePay: Pix by API key, self sign-up, popular with small sellers and bots. API v2 "checkout transparente"
// (docs.abacatepay.com/pages/pix-qrcode/create). Sandbox and production are different keys; test charges can be
// confirmed with simulate-payment. Refunds are always of the whole amount.
const BASE = 'https://api.abacatepay.com/v2'

const STATUS: Record<string, PaymentStatus> = {
  PENDING: 'pending', PAID: 'succeeded', APPROVED: 'succeeded', REDEEMED: 'succeeded', UNDER_DISPUTE: 'succeeded',
  EXPIRED: 'canceled', CANCELLED: 'canceled', REFUNDED: 'refunded', FAILED: 'failed',
}

async function api(ctx: ProviderContext, path: string, init: { body?: unknown; method?: string } = {}) {
  const r = await http('abacatepay', `${BASE}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { Authorization: `Bearer ${ctx.credentials.api_key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
  // every answer is { data, error, success }: an error can come with HTTP 200
  if (r && r.success === false) throw new ProviderError('abacatepay', String(r.error ?? 'A AbacatePay recusou o pedido.'), false, 422)
  return r?.data ?? r
}

function charge(ctx: ProviderContext, c: any): ProviderPayment {
  if (!c?.id) throw new ProviderError('abacatepay', 'Resposta incompleta da AbacatePay.', true, 502, undefined, 'provider_unavailable')
  if (typeof c.devMode === 'boolean' && c.devMode !== (ctx.environment !== 'production')) {
    throw new ProviderError('abacatepay', 'Essa chave é do outro ambiente da AbacatePay (teste × real). Confira a chave em Contas conectadas.', false, 409, undefined, 'invalid_credentials')
  }
  const status = STATUS[c.status] ?? 'pending'
  return {
    providerPaymentId: c.id,
    status,
    fee: typeof c.platformFee === 'number' ? c.platformFee : null,
    paidAt: status === 'succeeded' ? c.updatedAt ?? null : null,
    nextAction: status === 'pending' && c.brCode ? { type: 'pix_qr', qr_code: c.brCode, qr_code_base64: bareBase64(c.brCodeBase64), expires_at: c.expiresAt ?? null } : { type: 'none' },
    amountRefunded: status === 'refunded' && typeof c.amount === 'number' ? c.amount : null,
    raw: c,
  }
}

/** The Pix id (pix_char_...) anywhere in a webhook body: the payload is only a hint, the state is read back */
function pixId(o: unknown, depth = 0): string | null {
  if (typeof o === 'string') return /^pix_char_[A-Za-z0-9]{4,64}$/.test(o) ? o : null
  if (!o || typeof o !== 'object' || depth > 4) return null
  for (const v of Object.values(o)) { const f = pixId(v, depth + 1); if (f) return f }
  return null
}

export const abacatepay: ProviderAdapter = {
  id: 'abacatepay',
  name: 'AbacatePay',
  methods: ['pix'],
  credentialFields: [
    { key: 'api_key', label: 'Chave de API', secret: true, help: 'Na AbacatePay: Integrações › Chaves de API, com as permissões TRANSPARENT:CREATE e TRANSPARENT:READ. Use a chave do modo dev no ambiente de teste.' },
    { key: 'webhook_secret', label: 'Secret do webhook', secret: true, optional: true, help: 'O mesmo "secret" que você escolher ao criar o webhook na AbacatePay. Com ele, a Sarah confere cada aviso.' },
  ],
  defaultFees: { pix: { pct: 0, fixed: 80 } },
  capabilities: {
    // abacatepay.com/pricing: a Pix charge starts at R$ 1,00
    minimumAmount: { pix: 100 },
    disputesNote: 'A AbacatePay avisa disputas no painel dela; a Sarah mostra a cobrança como paga até o resultado.',
    partialRefund: false,
  },

  async verify(ctx) {
    // a read of a charge that doesn't exist: 401 means a bad key, anything else means the key works
    try { await api(ctx, '/transparents/check?id=pix_char_suypayverify') }
    catch (e) { if (e instanceof ProviderError && e.code === 'invalid_credentials') throw e }
  },

  async create(ctx, input) {
    if (input.method !== 'pix') throw new ProviderError('abacatepay', 'A AbacatePay aceita apenas Pix por aqui.', false, 400, undefined, 'invalid_data')
    if (input.amount < 100) throw new ProviderError('abacatepay', 'O valor mínimo da AbacatePay é R$ 1,00.', false, 400, undefined, 'invalid_data')
    const c = input.customer
    // the customer goes only when complete: AbacatePay asks for all four fields or none
    const full = c.document && c.email && c.phone
    const t = input.tracking
    const r = await api(ctx, '/transparents/create', {
      body: {
        method: 'PIX',
        data: {
          amount: input.amount,
          expiresIn: Math.max(300, (input.expires_in_minutes ?? 60) * 60),
          description: (input.description ?? `Pagamento ${input.reference}`).slice(0, 500),
          ...(full ? { customer: { name: c.name, taxId: digits(c.document), email: c.email, cellphone: digits(c.phone).replace(/^55(?=\d{10,11}$)/, '') } } : {}),
          metadata: { ...input.metadata, suypay_payment_id: input.reference },
          ...(t?.utm_source || t?.utm_campaign ? { utm: { source: t.utm_source, medium: t.utm_medium, campaign: t.utm_campaign, term: t.utm_term, content: t.utm_content } } : {}),
        },
      },
    })
    return charge(ctx, r)
  },

  async retrieve(ctx, id) {
    // "check" answers only id, status and expiresAt: what is already known is kept by the caller
    return charge(ctx, await api(ctx, `/transparents/check?id=${encodeURIComponent(id)}`))
  },

  async simulatePayment(ctx, id) {
    if (ctx.environment === 'production') throw new ProviderError('abacatepay', 'Simulação disponível apenas no modo de teste.', false, 400)
    await api(ctx, `/transparents/simulate-payment?id=${encodeURIComponent(id)}`, { method: 'POST' })
  },

  // only the whole amount (partialRefund: false, checked before this is called)
  async refund(ctx, id) {
    const r = await api(ctx, '/transparents/refund', { body: { id, reason: 'Devolução solicitada pela Sarah' } })
    return { providerRefundId: r?.id ?? `${id}:refund`, status: r?.status === 'COMPLETE' ? 'succeeded' : 'pending' }
  },

  async parseWebhook(ctx, wh) {
    // The address already carries this account's own token (checked by the route). AbacatePay adds its webhook's
    // secret to it (?webhookSecret=): when the merchant gave it to Sarah, it must match too.
    const secret = ctx.credentials.webhook_secret
    if (secret && !safeEqual(wh.query.webhookSecret ?? '', secret)) throw new ProviderError('abacatepay', 'invalid webhookSecret', false, 401)
    let body: any
    try { body = JSON.parse(wh.body) } catch { throw new ProviderError('abacatepay', 'Aviso inválido.', false, 400, undefined, 'invalid_data') }
    const id = pixId(body?.data) ?? pixId(body)
    if (!id) return null
    const p = await this.retrieve(ctx, id)
    return { providerPaymentId: p.providerPaymentId, status: p.status, paidAt: p.paidAt, raw: body }
  },
}
