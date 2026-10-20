import { hmacHex, safeEqual } from '../lib/crypto.js'
import { digits, http, ProviderError, toCents, type DisputeStatus, type FailureCode, type PaymentStatus, type ProviderAdapter, type ProviderContext, type ProviderPayment, type RefundStatus } from './types.js'

const BASE = 'https://api.mercadopago.com'

const STATUS: Record<string, PaymentStatus> = {
  pending: 'pending', in_process: 'processing', authorized: 'processing', in_mediation: 'processing',
  approved: 'succeeded', rejected: 'failed', cancelled: 'canceled', refunded: 'refunded', charged_back: 'refunded',
}

const REFUND: Record<string, RefundStatus> = { approved: 'succeeded', rejected: 'failed', cancelled: 'failed' }

// status_detail of a rejected card → our reason
const DECLINE: Record<string, FailureCode> = {
  cc_rejected_insufficient_amount: 'insufficient_funds', cc_rejected_bad_filled_card_number: 'invalid_card',
  cc_rejected_bad_filled_date: 'card_expired', cc_rejected_bad_filled_security_code: 'invalid_card', cc_rejected_bad_filled_other: 'invalid_card',
  cc_rejected_high_risk: 'fraud_suspected', cc_rejected_blacklist: 'fraud_suspected', cc_rejected_card_disabled: 'card_declined',
  cc_rejected_call_for_authorize: 'card_declined', cc_rejected_other_reason: 'card_declined', cc_rejected_max_attempts: 'card_declined',
  cc_rejected_duplicated_payment: 'already_paid', rejected_high_risk: 'fraud_suspected', rejected_by_regulations: 'fraud_suspected',
}

function chargebackStatus(cb: any): DisputeStatus {
  if (cb.coverage_applied === true) return 'won'
  if (cb.documentation_status === 'review_pending') return 'under_review'
  if (cb.documentation_status === 'not_supplied' && cb.coverage_applied === false) return 'lost'
  return 'open'
}

function normalize(p: any): ProviderPayment {
  const tx = p.point_of_interaction?.transaction_data
  const fee = Array.isArray(p.fee_details) ? p.fee_details.reduce((s: number, f: any) => s + toCents(f.amount), 0) : null
  let status = STATUS[p.status] ?? 'pending'
  if (status === 'succeeded' && p.transaction_amount_refunded > 0) status = 'partially_refunded'
  return {
    providerPaymentId: String(p.id),
    status,
    fee,
    paidAt: p.date_approved ?? null,
    endToEndId: tx?.e2e_id ?? p.transaction_details?.bank_transfer_id ?? null,
    nextAction: tx?.qr_code
      ? { type: 'pix_qr', qr_code: tx.qr_code, qr_code_base64: tx.qr_code_base64, expires_at: p.date_of_expiration }
      : p.payment_type_id === 'ticket'
        ? { type: 'boleto', barcode: p.barcode?.content, digitable_line: p.transaction_details?.digitable_line, url: p.transaction_details?.external_resource_url, due_date: p.date_of_expiration }
        : p.three_ds_info?.external_resource_url
          ? { type: 'redirect', url: p.three_ds_info.external_resource_url }
          : { type: 'none' },
    refunds: Array.isArray(p.refunds) ? p.refunds.map((r: any) => ({ providerRefundId: String(r.id), amount: toCents(r.amount), status: REFUND[r.status] ?? 'pending' })) : undefined,
    amountRefunded: toCents(p.transaction_amount_refunded ?? 0),
    checkoutUrl: tx?.ticket_url ?? (p.payment_type_id === 'ticket' ? p.transaction_details?.external_resource_url : null) ?? null,
    raw: p,
  }
}

// Vault brand → Mercado Pago payment_method_id
const MP_BRAND: Record<string, string> = { visa: 'visa', mastercard: 'master', 'american-express': 'amex', elo: 'elo', hipercard: 'hipercard', 'diners-club': 'diners' }

/** The Mercado Pago customer that holds saved cards, found by e-mail or created */
async function customerOf(ctx: ProviderContext, email?: string | null) {
  if (!email) throw new ProviderError('mercadopago', 'O Mercado Pago precisa do e-mail do cliente.', false, 400, undefined, 'missing_email')
  const headers = { Authorization: `Bearer ${ctx.credentials.access_token}`, 'Content-Type': 'application/json' }
  const found = await http('mercadopago', `${BASE}/v1/customers/search?email=${encodeURIComponent(email)}`, { headers })
  if (found.results?.[0]?.id) return String(found.results[0].id)
  return String((await http('mercadopago', `${BASE}/v1/customers`, { method: 'POST', headers, body: JSON.stringify({ email }) })).id)
}

export const mercadopago: ProviderAdapter = {
  id: 'mercadopago',
  name: 'Mercado Pago',
  methods: ['pix', 'card', 'boleto'],
  credentialFields: [
    { key: 'access_token', label: 'Access Token', secret: true, help: 'No Mercado Pago: Suas integrações › Credenciais. No modo de teste, use a que começa com TEST-.' },
    { key: 'webhook_secret', label: 'Assinatura secreta', secret: true, optional: true, help: 'Fica em Webhooks, no painel do Mercado Pago. Deixa os avisos de pagamento mais seguros.' },
  ],
  defaultFees: { pix: { pct: 0.99, fixed: 0 }, card: { pct: 4.98, fixed: 0 }, boleto: { pct: 0, fixed: 349 } },
  capabilities: {
    disputes: true, partialRefund: true, hostedCheckout: true, maxInstallments: 12, requires: { card: ['email'], boleto: ['document', 'email', 'address'], pix: ['email'] },
    vaultCard: { cvcRequired: true, requires: ['document', 'email'] },
  },

  async verify({ credentials }) {
    await http('mercadopago', `${BASE}/users/me`, { headers: { Authorization: `Bearer ${credentials.access_token}` } })
  },

  async create(ctx, input) {
    const { credentials } = ctx
    if (!input.customer.email) throw new ProviderError('mercadopago', 'O Mercado Pago precisa do e-mail do cliente.', false, 400, undefined, 'missing_email')
    const [first, ...rest] = input.customer.name.trim().split(/\s+/)
    const doc = digits(input.customer.document)
    const a = input.customer.address
    const body: Record<string, unknown> = {
      transaction_amount: input.amount / 100,
      description: input.description ?? `Pagamento ${input.reference}`,
      external_reference: input.reference,
      notification_url: input.notificationUrl,
      metadata: input.metadata,
      // the more the anti-fraud knows about who buys what, the more it approves (Mercado Pago, "melhorar a aprovação")
      additional_info: {
        ip_address: input.remoteIp || undefined,
        items: [{ id: 'suypay', title: (input.description || 'Pagamento').slice(0, 256), quantity: 1, unit_price: input.amount / 100, category_id: 'others' }],
        payer: {
          first_name: first, last_name: rest.join(' ') || first,
          phone: digits(input.customer.phone) ? { area_code: digits(input.customer.phone).replace(/^55(?=\d{10,11}$)/, '').slice(0, 2), number: digits(input.customer.phone).replace(/^55(?=\d{10,11}$)/, '').slice(2) } : undefined,
          address: a?.zip ? { zip_code: digits(a.zip), street_name: a.street, street_number: a.number } : undefined,
        },
      },
      payer: {
        email: input.customer.email,
        first_name: first,
        last_name: rest.join(' ') || first,
        identification: doc ? { type: doc.length > 11 ? 'CNPJ' : 'CPF', number: doc } : undefined,
        address: a ? { zip_code: digits(a.zip), street_name: a.street, street_number: a.number, neighborhood: a.neighborhood, city: a.city, federal_unit: a.state } : undefined,
      },
    }
    if (input.expires_in_minutes) body.date_of_expiration = new Date(Date.now() + input.expires_in_minutes * 60_000).toISOString().replace('Z', '-00:00')
    let savedCard: string | null = null
    if (input.method === 'pix') body.payment_method_id = 'pix'
    else if (input.method === 'boleto') body.payment_method_id = 'bolbradesco'
    else {
      const card = input.card
      if (card?.token) {
        body.token = card.token
        body.payment_method_id = card.brand
      } else if (card?.saved || card?.vault) {
        // vault card: the first time it is saved on a Mercado Pago customer (with the CVC); every charge then takes a
        // fresh token from that saved card. Cycles without the buyer need "Pagamentos automáticos" on the account.
        const auth = { Authorization: `Bearer ${credentials.access_token}`, 'Content-Type': 'application/json' }
        let [customerId, cardId] = (card.saved ?? '').split(':')
        if (!cardId) {
          const v = card.vault!
          const holder = { name: v.holderName, identification: doc ? { type: doc.length > 11 ? 'CNPJ' : 'CPF', number: doc } : undefined }
          const tok = await http('mercadopago', `${BASE}/v1/card_tokens`, {
            method: 'POST', headers: auth, vault: ctx,
            body: JSON.stringify({ card_number: v.number, expiration_month: v.expMonth, expiration_year: v.expYear, security_code: v.cvc ?? undefined, cardholder: holder }),
          })
          customerId = await customerOf(ctx, input.customer.email)
          const saved = await http('mercadopago', `${BASE}/v1/customers/${customerId}/cards`, { method: 'POST', headers: auth, body: JSON.stringify({ token: tok.id }) })
          cardId = String(saved.id)
          savedCard = `${customerId}:${cardId}`
        }
        const tok = await http('mercadopago', `${BASE}/v1/card_tokens`, {
          method: 'POST', headers: auth, ...(card.vault?.cvc ? { vault: ctx } : {}),
          body: JSON.stringify({ card_id: cardId, ...(card.vault?.cvc ? { security_code: card.vault.cvc } : {}) }),
        })
        body.token = tok.id
        body.payment_method_id = MP_BRAND[card.vault?.brand ?? ''] ?? tok.payment_method_id ?? card.brand
        body.payer = { ...(body.payer as object), type: 'customer', id: customerId }
        body.point_of_interaction = {
          type: 'CREDENTIAL_ON_FILE',
          transaction_data: { first_transaction: !card.saved, storage: 'stored', transaction_initiator: card.initiator === 'merchant' ? 'merchant' : 'customer' },
        }
      } else throw new ProviderError('mercadopago', 'Falta o token do cartão.', false, 400, undefined, 'invalid_card')
      body.installments = card.recurring ? 1 : card.installments ?? 1
      body.three_d_secure_mode = 'optional'
    }
    const p = await http('mercadopago', `${BASE}/v1/payments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${credentials.access_token}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': input.idempotencyKey,
        // the device id Mercado Pago's security.js made on the checkout (MP_DEVICE_SESSION_ID)
        ...(input.device?.fingerprints?.mercadopago ? { 'X-meli-session-id': input.device.fingerprints.mercadopago } : {}),
      },
      body: JSON.stringify(body),
    })
    const n = normalize(p)
    if (input.method === 'card' && n.status === 'failed') throw new ProviderError('mercadopago', p.status_detail ?? 'rejected', false, 402, p, DECLINE[p.status_detail] ?? 'card_declined')
    return { ...n, savedCard }
  },

  async retrieve({ credentials }, id) {
    return normalize(await http('mercadopago', `${BASE}/v1/payments/${id}`, { headers: { Authorization: `Bearer ${credentials.access_token}` } }))
  },

  async refund({ credentials }, id, amount) {
    const r = await http('mercadopago', `${BASE}/v1/payments/${id}/refunds`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${credentials.access_token}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': `rf-${id}-${amount}-${Date.now()}` },
      body: JSON.stringify({ amount: amount / 100 }),
    })
    return { providerRefundId: String(r.id), status: REFUND[r.status] ?? 'pending' }
  },

  // Only pending / in_process payments accept this; a paid one answers 400, classified as already_paid
  async cancel({ credentials }, id) {
    await http('mercadopago', `${BASE}/v1/payments/${id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${credentials.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    })
  },

  async parseWebhook(ctx, wh) {
    const body = wh.body ? JSON.parse(wh.body) : {}
    const type = body.type ?? wh.query.type ?? wh.query.topic
    const dataId = String(body.data?.id ?? wh.query['data.id'] ?? wh.query.id ?? '')
    if (!dataId) return null
    if (ctx.credentials.webhook_secret && wh.headers['x-signature']) {
      const parts = Object.fromEntries(wh.headers['x-signature'].split(',').map((kv) => kv.trim().split('=')))
      const manifest = `id:${dataId.toLowerCase()};request-id:${wh.headers['x-request-id'] ?? ''};ts:${parts.ts};`
      if (!safeEqual(hmacHex(ctx.credentials.webhook_secret, manifest), parts.v1 ?? '')) throw new ProviderError('mercadopago', 'invalid x-signature', false, 401)
    }
    if (type === 'chargebacks' || type === 'topic_chargebacks_wh') {
      const cb = await http('mercadopago', `${BASE}/v1/chargebacks/${dataId}`, { headers: { Authorization: `Bearer ${ctx.credentials.access_token}` } })
      const payId = String(cb.payments?.[0] ?? '')
      if (!payId) return null
      return {
        providerPaymentId: payId, raw: body,
        dispute: { providerDisputeId: String(cb.id), kind: 'chargeback', status: chargebackStatus(cb), amount: cb.amount != null ? toCents(cb.amount) : null, reason: cb.reason ?? null, dueAt: cb.date_documentation_deadline ?? null },
      }
    }
    if (type && type !== 'payment') return null
    const p = await this.retrieve(ctx, dataId)
    return { providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, refunds: p.refunds, amountRefunded: p.amountRefunded, raw: body }
  },
}
