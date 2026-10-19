import { digits, findPixCode, http, ProviderError, verifyTimestampedHmac, type DisputeStatus, type PaymentStatus, type PayoutStatus, type PixKeyType, type ProviderAdapter, type ProviderContext, type ProviderDispute, type ProviderPayment, type ProviderPayout } from './types.js'

// ClownPay: Pix charges, saques/cash-out and MED. Only cp_live_ keys create charges or move money
// (cp_test_ keys only read), so the account exists in production only.
const BASE = 'https://api.clownpay.com.br/v1'

const STATUS: Record<string, PaymentStatus> = { pending: 'pending', paid: 'succeeded', failed: 'failed', canceled: 'canceled', refunded: 'refunded', chargeback: 'succeeded' }
const PAYOUT: Record<string, PayoutStatus> = { pending: 'pending', processing: 'processing', paid: 'paid', failed: 'failed', canceled: 'canceled', refunded: 'failed' }
// ACCEPTED means the bank accepted the payer's claim: the money goes back, the merchant lost
const MED: Record<string, DisputeStatus> = { WAITING_PSP: 'open', IN_REVIEW: 'under_review', ACCEPTED: 'lost', REJECTED: 'won', CANCELLED: 'canceled' }
const KEY_TYPE: Record<PixKeyType, string> = { cpf: 'cpf', cnpj: 'cnpj', email: 'email', phone: 'phone', random: 'random' }

function api(ctx: ProviderContext, path: string, init: { body?: unknown; idempotencyKey?: string } = {}) {
  if (ctx.environment !== 'production') throw new ProviderError('clownpay', 'As chaves de teste da ClownPay só consultam dados. Conecte no modo real.', false, 400, undefined, 'account_not_enabled')
  return http('clownpay', `${BASE}${path}`, {
    method: init.body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${ctx.credentials.api_key}`, 'Content-Type': 'application/json',
      ...(init.idempotencyKey ? { 'Idempotency-Key': init.idempotencyKey.slice(0, 100) } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
}

function charge(r: any): ProviderPayment {
  if (!r?.id || !r.status) throw new ProviderError('clownpay', 'Resposta incompleta da ClownPay.', true, 502, undefined, 'provider_unavailable')
  const status = STATUS[r.status] ?? 'pending'
  const qr = r.pix?.emv ?? findPixCode(r)
  return {
    providerPaymentId: r.id,
    status,
    fee: r.settlement?.total_fee ?? r.fee ?? null,
    paidAt: r.paid_at ?? null,
    endToEndId: r.payer?.e2e ?? null,
    nextAction: status === 'pending' && qr ? { type: 'pix_qr', qr_code: qr, qr_code_base64: null, expires_at: r.pix?.expires_at ?? r.expires_at ?? null } : { type: 'none' },
    amountRefunded: r.status === 'refunded' && r.amount != null ? Number(r.amount) : undefined,
    raw: r,
  }
}

function withdrawal(r: any): ProviderPayout {
  if (!r?.id || !r.status) throw new ProviderError('clownpay', 'Resposta incompleta da ClownPay.', true, 502, undefined, 'provider_unavailable')
  return {
    providerPayoutId: r.id,
    status: PAYOUT[r.status] ?? 'processing',
    fee: r.fee ?? null,
    failureReason: ['failed', 'refunded'].includes(r.status) ? r.failure_reason ?? r.message ?? null : null,
    paidAt: r.status === 'paid' ? r.paid_at ?? r.updated_at ?? null : null,
    endToEndId: r.e2e ?? r.end_to_end ?? null,
    raw: r,
  }
}

function infraction(m: any): ProviderDispute & { endToEndId?: string | null } {
  return {
    providerDisputeId: m.id, kind: 'med', status: MED[m.display_status === 'IN_REVIEW' ? 'IN_REVIEW' : m.status] ?? 'open',
    amount: m.amount ?? null, reason: m.reason ?? null, dueAt: m.due_at ?? null,
  }
}

export const clownpay: ProviderAdapter = {
  id: 'clownpay',
  name: 'ClownPay',
  methods: ['pix'],
  environments: ['production'],
  credentialFields: [
    { key: 'api_key', label: 'Credencial (cp_live_…)', secret: true, help: 'No painel da ClownPay: Integrações › Credenciais. A conta precisa de KYC aprovado. Para saques, a credencial precisa do escopo withdrawals:write.' },
    { key: 'webhook_secret', label: 'Segredo do webhook', secret: true, optional: true, help: 'Mostrado uma única vez ao criar o webhook em Integrações › Webhooks. Com ele conferimos a assinatura de cada aviso.' },
  ],
  defaultFees: { pix: { pct: 0, fixed: 350 } },
  // The API refuses a charge without the buyer's name, CPF/CNPJ, phone and e-mail
  capabilities: { disputes: true, disputeEvidence: { links: 'required', minText: 10, maxText: 3000 }, partialRefund: false, requires: { pix: ['document', 'email', 'phone'] } },

  async verify(ctx) { await api(ctx, '/balance') },

  async balance(ctx) {
    const r = await api(ctx, '/balance')
    return { available: Number(r.available ?? 0), pending: r.pending ?? null, blocked: Number(r.reserve ?? 0) + Number(r.debt ?? 0) || null }
  },

  async create(ctx, input) {
    if (input.method !== 'pix') throw new ProviderError('clownpay', 'A ClownPay aceita apenas Pix.', false, 400, undefined, 'invalid_data')
    const c = input.customer
    const r = await api(ctx, '/payments', {
      idempotencyKey: input.idempotencyKey,
      body: {
        amount: input.amount, payment_method: 'pix', external_reference: input.reference,
        // ClownPay wants 3 to 160 letters in the name; SuyPay accepts 2
        buyer: { name: c.name.trim().padEnd(3, '.').slice(0, 160), document: digits(c.document), phone: digits(c.phone).replace(/^55(?=\d{10,11}$)/, ''), email: c.email },
      },
    })
    return charge(r)
  },

  async retrieve(ctx, id) {
    const r = await api(ctx, `/payments/${encodeURIComponent(id)}`)
    return charge(r)
  },

  async refund() {
    throw new ProviderError('clownpay', 'A ClownPay ainda não oferece devolução pela API. Devolva pelo painel da ClownPay.', false, 400, undefined, 'not_refundable')
  },

  async parseWebhook(ctx, wh) {
    if (ctx.credentials.webhook_secret) {
      verifyTimestampedHmac('clownpay', ctx.credentials.webhook_secret, wh.headers['x-clownpay-timestamp'], wh.headers['x-clownpay-signature'], wh.body)
    }
    let body: any
    try { body = JSON.parse(wh.body) } catch { throw new ProviderError('clownpay', 'Aviso inválido.', false, 400, undefined, 'invalid_data') }
    const type = String(body?.type ?? '')
    const id = body?.data?.id
    if (!id || type === 'webhook.test' || body?.is_test) return null
    // Every state below is read back from the API with this account's credential
    if (type.startsWith('withdrawal.')) return { providerPaymentId: '', payout: withdrawal(await api(ctx, `/withdrawals/${encodeURIComponent(id)}`)), raw: body }
    if (type.startsWith('med.')) {
      const m = await api(ctx, `/meds/infractions/${encodeURIComponent(id)}`)
      return { providerPaymentId: m.payment_id ?? '', dispute: infraction(m), raw: body }
    }
    if (!type.startsWith('payment.')) return null
    const p = await this.retrieve(ctx, id)
    const r = p.raw as any
    return {
      providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, endToEndId: p.endToEndId, amountRefunded: p.amountRefunded, raw: body,
      // a confirmed chargeback is the end of a MED the merchant lost
      ...(r.status === 'chargeback' ? { dispute: { providerDisputeId: `cb:${r.id}`, kind: 'med' as const, status: 'lost' as const, amount: r.amount ?? null, reason: null, dueAt: null } } : {}),
    }
  },

  async submitDisputeEvidence(ctx, id, evidence) {
    if (evidence.text.trim().length < 10) throw new ProviderError('clownpay', 'A ClownPay pede uma justificativa com pelo menos 10 letras.', false, 400, undefined, 'invalid_data')
    const proofs = evidence.urls.filter((u) => u.startsWith('https://')).slice(0, 10)
    if (!proofs.length) throw new ProviderError('clownpay', 'A ClownPay pede de 1 a 10 links HTTPS de comprovantes.', false, 400, undefined, 'invalid_data')
    await api(ctx, `/meds/infractions/${encodeURIComponent(id)}/response`, {
      idempotencyKey: `med-${id}`,
      body: { decision: 'rejeitado', justification: evidence.text.slice(0, 3000), proofs },
    })
  },

  payouts: {
    destinations: ['account', 'pix_key'],
    feeMode: 'added',
    idempotent: true,
    async create(ctx, input) {
      const d = input.destination
      const body = d.type === 'account'
        ? { amount: input.amount }
        : {
          amount: input.amount, external_reference: input.reference,
          pix_key: { type: KEY_TYPE[d.keyType], value: d.keyType === 'cpf' || d.keyType === 'cnpj' ? digits(d.key) : d.key },
          ...(d.holderName && d.holderDocument ? { owner: { name: d.holderName, document: digits(d.holderDocument) } } : {}),
        }
      return withdrawal(await api(ctx, '/withdrawals', { idempotencyKey: input.idempotencyKey, body }))
    },
    async retrieve(ctx, id) { return withdrawal(await api(ctx, `/withdrawals/${encodeURIComponent(id)}`)) },
  },
}
