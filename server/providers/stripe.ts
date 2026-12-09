import { hmacHex, safeEqual } from '../lib/crypto.js'
import { digits, http, ProviderError, type DisputeStatus, type FailureCode, type PaymentStatus, type PayoutStatus, type ProviderAdapter, type ProviderContext, type ProviderPayment, type ProviderPayout, type RefundStatus } from './types.js'

const BASE = 'https://api.stripe.com/v1'

const STATUS: Record<string, PaymentStatus> = {
  requires_payment_method: 'failed', requires_confirmation: 'pending', requires_action: 'pending',
  processing: 'processing', requires_capture: 'processing', succeeded: 'succeeded', canceled: 'canceled',
}

const REFUND: Record<string, RefundStatus> = { succeeded: 'succeeded', failed: 'failed', canceled: 'failed', pending: 'pending', requires_action: 'pending' }

const DISPUTE: Record<string, DisputeStatus> = {
  warning_needs_response: 'open', needs_response: 'open', warning_under_review: 'under_review', under_review: 'under_review',
  won: 'won', warning_closed: 'canceled', lost: 'lost',
}
const DECLINE: Record<string, FailureCode> = {
  insufficient_funds: 'insufficient_funds', expired_card: 'card_expired', incorrect_number: 'invalid_card', invalid_number: 'invalid_card',
  incorrect_cvc: 'invalid_card', invalid_cvc: 'invalid_card', invalid_expiry_month: 'invalid_card', invalid_expiry_year: 'invalid_card',
  fraudulent: 'fraud_suspected', stolen_card: 'fraud_suspected', lost_card: 'fraud_suspected', merchant_blacklist: 'fraud_suspected',
  generic_decline: 'card_declined', do_not_honor: 'card_declined', card_not_supported: 'card_declined', card_velocity_exceeded: 'card_declined',
}

const PAYOUT: Record<string, PayoutStatus> = { pending: 'pending', in_transit: 'processing', paid: 'paid', failed: 'failed', canceled: 'canceled' }

function payout(p: any): ProviderPayout {
  return {
    providerPayoutId: p.id, status: PAYOUT[p.status] ?? 'processing', fee: null,
    failureReason: p.failure_message ?? p.failure_code ?? null,
    paidAt: p.status === 'paid' && p.arrival_date ? new Date(p.arrival_date * 1000).toISOString() : null, raw: p,
  }
}

const brl = (list: any[] | undefined) => (list ?? []).filter((b) => b.currency === 'brl').reduce((s, b) => s + Number(b.amount ?? 0), 0)

/** Stripe wants application/x-www-form-urlencoded with bracket notation: a[b][0]=c */
function form(obj: Record<string, unknown>, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue
    const key = prefix ? `${prefix}[${k}]` : k
    if (Array.isArray(v)) v.forEach((item, i) => (typeof item === 'object' ? form(item, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(item))))
    else if (typeof v === 'object') form(v as Record<string, unknown>, key, out)
    else out.append(key, String(v))
  }
  return out
}

function api(ctx: ProviderContext, path: string, body?: Record<string, unknown>, idem?: string) {
  return http('stripe', `${BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${ctx.credentials.secret_key}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': '2024-06-20',
      ...(idem ? { 'Idempotency-Key': idem } : {}),
    },
    body: body ? form(body).toString() : undefined,
  })
}

function normalize(pi: any): ProviderPayment {
  const na = pi.next_action
  const pix = na?.pix_display_qr_code
  const charge = typeof pi.latest_charge === 'object' ? pi.latest_charge : null
  let status = STATUS[pi.status] ?? 'pending'
  if (charge?.refunded) status = 'refunded'
  else if (charge?.amount_refunded > 0) status = 'partially_refunded'
  if (status === 'pending' && pix && !pix.data && !pix.hosted_instructions_url)
    throw new ProviderError('stripe', 'A Stripe não devolveu as instruções do Pix. Tente novamente.', true, 502, undefined, 'provider_unavailable')
  const refunds = charge?.refunds?.data
  return {
    providerPaymentId: pi.id,
    status,
    fee: charge?.balance_transaction?.fee ?? null,
    paidAt: status === 'succeeded' && charge?.created ? new Date(charge.created * 1000).toISOString() : null,
    nextAction: typeof pix?.data === 'string' && pix.data
      ? { type: 'pix_qr', qr_code: pix.data, qr_code_base64: null, expires_at: typeof pix.expires_at === 'number' ? new Date(pix.expires_at * 1000).toISOString() : null }
      : pix?.hosted_instructions_url
        ? { type: 'redirect', url: pix.hosted_instructions_url }
      : na?.boleto_display_details
        ? { type: 'boleto', digitable_line: na.boleto_display_details.number, barcode: na.boleto_display_details.number, url: na.boleto_display_details.hosted_voucher_url, pdf: na.boleto_display_details.pdf, due_date: typeof na.boleto_display_details.expires_at === 'number' ? new Date(na.boleto_display_details.expires_at * 1000).toISOString() : null }
        : na?.redirect_to_url
          ? { type: 'redirect', url: na.redirect_to_url.url }
          : { type: 'none' },
    refunds: Array.isArray(refunds) ? refunds.map((r: any) => ({ providerRefundId: r.id, amount: r.amount, status: REFUND[r.status] ?? 'pending' })) : undefined,
    amountRefunded: charge ? charge.amount_refunded ?? 0 : undefined,
    checkoutUrl: na?.pix_display_qr_code?.hosted_instructions_url ?? na?.boleto_display_details?.hosted_voucher_url ?? null,
    raw: pi,
  }
}

async function checkoutPayment(ctx: ProviderContext, session: any): Promise<ProviderPayment> {
  let intent = session.payment_intent
  if (typeof intent === 'string') intent = await api(ctx, `/payment_intents/${encodeURIComponent(intent)}?expand[]=latest_charge.balance_transaction&expand[]=latest_charge.refunds`)
  const base = intent && typeof intent === 'object' ? normalize(intent) : null
  const status: PaymentStatus = session.payment_status === 'paid' ? 'succeeded' : session.status === 'expired' ? 'canceled' : session.status === 'complete' ? 'processing' : 'pending'
  return {
    providerPaymentId: session.id, status: base?.status === 'refunded' || base?.status === 'partially_refunded' ? base.status : status,
    fee: base?.fee, paidAt: base?.paidAt ?? null, refunds: base?.refunds, amountRefunded: base?.amountRefunded,
    nextAction: status === 'pending' && session.url ? { type: 'redirect', url: session.url } : { type: 'none' },
    raw: session,
  }
}

export const stripe: ProviderAdapter = {
  id: 'stripe',
  name: 'Stripe',
  methods: ['pix', 'card', 'boleto'],
  credentialFields: [
    { key: 'secret_key', label: 'Chave secreta', secret: true, help: 'No Stripe: Desenvolvedores › Chaves de API. Começa com sk_test_ ou sk_live_.' },
    { key: 'webhook_secret', label: 'Segredo do webhook', secret: true, optional: true, help: 'Em Desenvolvedores › Webhooks. Começa com whsec_.' },
  ],
  defaultFees: { pix: { pct: 1.19, fixed: 0 }, card: { pct: 3.99, fixed: 39 }, boleto: { pct: 0, fixed: 345 } },
  // docs.stripe.com/currencies (R$ 0,50 for any BRL charge) and docs.stripe.com/payments/boleto (R$ 5,00 per boleto)
  capabilities: { minimumAmount: { card: 50, pix: 50, boleto: 500 }, publicCardCheckout: true, disputes: true, disputeEvidence: { links: 'optional', maxText: 20000 }, partialRefund: true, hostedCheckout: true, maxInstallments: 12, requires: { boleto: ['document', 'email', 'address'] } },

  async verify(ctx) {
    await api(ctx, '/balance')
  },

  async create(ctx, input) {
    const c = input.customer
    if (input.method === 'card' && !input.card?.token) {
      const session = await api(ctx, '/checkout/sessions', {
        mode: 'payment', payment_method_types: ['card'], client_reference_id: input.reference,
        customer_email: c.email ?? undefined,
        line_items: [{ price_data: { currency: 'brl', unit_amount: input.amount,
          product_data: { name: (input.description || 'Pagamento').slice(0, 100) } }, quantity: 1 }],
        payment_intent_data: { metadata: { ...input.metadata, suypay_payment_id: input.reference } },
        success_url: input.returnUrl, cancel_url: input.returnUrl,
      }, input.idempotencyKey)
      return checkoutPayment(ctx, session)
    }
    const billing = {
      name: c.name, email: c.email ?? undefined,
      address: c.address ? { line1: [c.address.street, c.address.number].filter(Boolean).join(', '), city: c.address.city, state: c.address.state, postal_code: digits(c.address.zip), country: 'BR' } : undefined,
    }
    const body: Record<string, unknown> = {
      amount: input.amount,
      currency: input.currency.toLowerCase(),
      description: input.description ?? undefined,
      confirm: true,
      payment_method_types: [input.method],
      metadata: { ...input.metadata, suypay_payment_id: input.reference },
      return_url: input.method === 'card' ? input.returnUrl : undefined,
    }
    if (input.method === 'pix') {
      body.payment_method_data = { type: 'pix', billing_details: billing }
      body.payment_method_options = { pix: { expires_after_seconds: (input.expires_in_minutes ?? 60) * 60 } }
    } else if (input.method === 'boleto') {
      body.payment_method_data = { type: 'boleto', boleto: { tax_id: digits(c.document) }, billing_details: billing }
    } else {
      if (!input.card?.token) throw new ProviderError('stripe', 'Falta o token do cartão.', false, 400, undefined, 'invalid_card')
      if ((input.card.installments ?? 1) > 1) body.payment_method_options = { card: { installments: { enabled: true, plan: { count: input.card.installments, interval: 'month', type: 'fixed_count' } } } }
      body.payment_method = input.card.token
    }
    try {
      return normalize(await api(ctx, '/payment_intents', body, input.idempotencyKey))
    } catch (e) {
      // card_declined is final for this card, not an infra problem
      const err = (e as ProviderError).body as any
      if (e instanceof ProviderError && err?.error?.type === 'card_error') {
        e.retriable = false
        e.code = DECLINE[err.error.decline_code ?? err.error.code] ?? 'card_declined'
      }
      throw e
    }
  },

  async retrieve(ctx, id) {
    if (id.startsWith('cs_')) return checkoutPayment(ctx, await api(ctx, `/checkout/sessions/${encodeURIComponent(id)}`))
    return normalize(await api(ctx, `/payment_intents/${id}?expand[]=latest_charge.balance_transaction&expand[]=latest_charge.refunds`))
  },

  async refund(ctx, id, amount) {
    const pi = id.startsWith('cs_') ? (await api(ctx, `/checkout/sessions/${encodeURIComponent(id)}`)).payment_intent : id
    if (!pi) throw new ProviderError('stripe', 'Esta sessão ainda não recebeu um pagamento.', false, 400, undefined, 'not_refundable')
    const r = await api(ctx, '/refunds', { payment_intent: pi, amount }, `rf-${id}-${amount}-${Date.now()}`)
    return { providerRefundId: r.id, status: REFUND[r.status] ?? 'pending' }
  },

  // Works while the PaymentIntent still waits for the customer (Pix QR, boleto, card needing action)
  async cancel(ctx, id) {
    if (id.startsWith('cs_')) { await api(ctx, `/checkout/sessions/${encodeURIComponent(id)}/expire`, {}); return }
    await api(ctx, `/payment_intents/${id}/cancel`, { cancellation_reason: 'requested_by_customer' })
  },

  async parseWebhook(ctx, wh) {
    const secret = ctx.credentials.webhook_secret
    if (secret) {
      const fields = (wh.headers['stripe-signature'] ?? '').split(',').map((part) => part.trim().split('=', 2))
      const timestamps = fields.filter(([name]) => name === 't').map(([, value]) => value)
      const timestamp = timestamps[0]
      if (timestamps.length !== 1 || !timestamp || !/^\d{1,12}$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300)
        throw new ProviderError('stripe', 'stale or missing Stripe-Signature', false, 401)
      const expected = hmacHex(secret, `${timestamp}.${wh.body}`)
      if (!fields.some(([name, value]) => name === 'v1' && safeEqual(expected, value ?? '')))
        throw new ProviderError('stripe', 'invalid Stripe-Signature', false, 401)
    }
    const evt = JSON.parse(wh.body)
    const obj = evt.data?.object
    if (obj?.object === 'payout' && obj.id) return { providerPaymentId: '', payout: await this.payouts!.retrieve(ctx, obj.id), raw: evt }
    if (obj?.object === 'dispute') {
      const session = obj.payment_intent ? (await api(ctx, `/checkout/sessions?payment_intent=${encodeURIComponent(obj.payment_intent)}&limit=1`))?.data?.[0] : null
      return {
        providerPaymentId: session?.id ?? obj.payment_intent, raw: evt,
        dispute: {
          providerDisputeId: obj.id, kind: 'chargeback', status: DISPUTE[obj.status] ?? 'open', amount: obj.amount, reason: obj.reason ?? null,
          dueAt: obj.evidence_details?.due_by ? new Date(obj.evidence_details.due_by * 1000).toISOString() : null,
        },
      }
    }
    // payment_intent.*, charge.refunded and refund.* (a refund made in the Stripe dashboard, or one that failed later)
    if (obj?.object === 'checkout.session') {
      const p = await this.retrieve(ctx, obj.id)
      return { providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, refunds: p.refunds, amountRefunded: p.amountRefunded, raw: evt }
    }
    const piId = obj?.object === 'payment_intent' ? obj.id : obj?.payment_intent
    if (!piId) return null
    const sessions = await api(ctx, `/checkout/sessions?payment_intent=${encodeURIComponent(piId)}&limit=1`)
    if (sessions?.data?.[0]) {
      const p = await this.retrieve(ctx, sessions.data[0].id)
      return { providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, refunds: p.refunds, amountRefunded: p.amountRefunded, raw: evt }
    }
    const p = await this.retrieve(ctx, piId)
    return { providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, refunds: p.refunds, amountRefunded: p.amountRefunded, raw: evt }
  },

  async balance(ctx) {
    const b = await api(ctx, '/balance')
    return { available: brl(b.available), pending: brl(b.pending) }
  },

  // Stripe pays out to the bank account registered in the Stripe dashboard, never to an address sent by API
  payouts: {
    destinations: ['account'],
    feeMode: 'added',
    idempotent: true,
    async create(ctx, input) {
      if (input.destination.type !== 'account') throw new ProviderError('stripe', 'A Stripe saca só para a conta bancária cadastrada nela.', false, 400, undefined, 'invalid_data')
      return payout(await api(ctx, '/payouts', { amount: input.amount, currency: 'brl', description: input.description?.slice(0, 200) || undefined, metadata: { suypay_payout: input.reference } }, input.idempotencyKey))
    },
    async retrieve(ctx, id) { return payout(await api(ctx, `/payouts/${encodeURIComponent(id)}`)) },
  },

  async submitDisputeEvidence(ctx, id, evidence) {
    const text = [evidence.text, ...evidence.urls].filter(Boolean).join('\n')
    // each proof in Stripe's own field too: the issuer reads them as separate evidence, not only as one long text
    const x = evidence.details ?? {}
    const day = (iso?: string) => (iso ? iso.slice(0, 10) : undefined)
    const fields = Object.fromEntries(Object.entries({
      uncategorized_text: text.slice(0, 20000), customer_name: x.customerName, customer_email_address: x.customerEmail, customer_purchase_ip: x.customerIp,
      product_description: x.productDescription?.slice(0, 20000), shipping_tracking_number: x.trackingNumber, shipping_carrier: x.carrier,
      shipping_date: day(x.deliveredAt), service_date: day(x.serviceDate), access_activity_log: x.accessLog?.slice(0, 20000),
    }).filter(([, v]) => v != null && v !== ''))
    await api(ctx, `/disputes/${id}`, { evidence: fields, submit: true })
  },
}
