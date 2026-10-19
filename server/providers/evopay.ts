import { digits, http, ProviderError, toCents, toReais, type PaymentStatus, type ProviderAdapter, type ProviderContext, type ProviderPayment } from './types.js'

const BASE = 'https://pix.evopay.cash/v1'
// A refund asked in the EvoPay dashboard moves the paid charge to WAITING_FOR_REFUND, then REFUNDED (whole amount).
// The money had arrived either way, so both count as paid and the refund goes in `refunds`.
const STATUS: Record<string, PaymentStatus> = {
  PENDING: 'pending', COMPLETED: 'succeeded', CANCELED: 'canceled',
  EXPIRED: 'canceled', WAITING_FOR_REFUND: 'succeeded', REFUNDED: 'refunded',
}

function production(ctx: ProviderContext) {
  if (ctx.environment !== 'production') throw new ProviderError('evopay', 'A EvoPay não publica ambiente de testes para esta API.', false, 400, undefined, 'account_not_enabled')
}

async function api(ctx: ProviderContext, path: string, body?: unknown) {
  production(ctx)
  const result = await http('evopay', `${BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'API-Key': ctx.credentials.api_key, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (result?.success === false) throw new ProviderError('evopay', String(result.message ?? result.error ?? 'Pedido recusado pela EvoPay.').slice(0, 300), false, 400, undefined, 'invalid_data')
  return result
}

function payment(r: any): ProviderPayment {
  if (!r?.id || !r.status) throw new ProviderError('evopay', 'Resposta incompleta da EvoPay.', true, 502, undefined, 'provider_unavailable')
  const status = STATUS[r.status] ?? 'pending'
  // A refund EvoPay turns down sends the charge back to COMPLETED: report it as failed, so the pending one recorded
  // during WAITING_FOR_REFUND is closed and the payment returns to paid. With nothing recorded, a failed entry is ignored.
  const refund = r.status === 'WAITING_FOR_REFUND' ? 'pending' : r.status === 'REFUNDED' ? 'succeeded' : r.status === 'COMPLETED' ? 'failed' : null
  // creation answers with taxAmount; the Transaction object (GET /v1/pix) calls it taxValue
  const tax = r.taxAmount ?? r.taxValue
  return {
    providerPaymentId: r.id, status,
    fee: tax == null ? null : toCents(tax),
    paidAt: r.status === 'COMPLETED' ? r.updatedAt ?? null : null,
    endToEndId: r.endToEndId ?? null,
    refunds: refund && r.amount != null ? [{ providerRefundId: `${r.id}:refund`, amount: toCents(r.amount), status: refund }] : undefined,
    nextAction: status === 'pending' && r.qrCodeText
      ? { type: 'pix_qr', qr_code: r.qrCodeText, qr_code_base64: r.qrCodeBase64 ?? null }
      : { type: 'none' },
    raw: r,
  }
}

export const evopay: ProviderAdapter = {
  id: 'evopay', name: 'EvoPay', methods: ['pix'],
  environments: ['production'],
  credentialFields: [{ key: 'api_key', label: 'Token API', secret: true, help: 'Na EvoPay: Configurações › Token. Use o token da conta que receberá os pagamentos.' }],
  defaultFees: { pix: { pct: 0, fixed: 0 } },
  capabilities: {
    partialRefund: false,
    disputesNote: 'A EvoPay não avisa MED pela API e trata as contestações no painel dela. Se o dinheiro voltar ao cliente, a SuyPay marca o pagamento como devolvido.',
  },
  async verify(ctx) { await api(ctx, '/account') },
  async create(ctx, input) {
    if (input.method !== 'pix') throw new ProviderError('evopay', 'A EvoPay aceita apenas Pix nesta integração.', false, 400, undefined, 'invalid_data')
    if (input.amount < 100) throw new ProviderError('evopay', 'O valor mínimo da EvoPay é R$ 1,00.', false, 400, undefined, 'invalid_data')
    const name = input.customer.name?.trim()
    let r: any
    try { r = await api(ctx, '/pix', {
      amount: Number(toReais(input.amount)), callbackUrl: input.notificationUrl,
      ...(name && /^[a-zA-Z ]+$/.test(name) ? { payerName: name } : {}),
      payerDocument: digits(input.customer.document) || undefined,
      payerEmail: input.customer.email || undefined,
      externalReference: input.reference,
    }) } catch (e) {
      // The create endpoint has no documented idempotency key. A timeout may mean the charge
      // exists, so automatic failover could create a second QR at another provider.
      if (e instanceof ProviderError && e.retriable) e.retriable = false
      throw e
    }
    return payment(r)
  },
  async retrieve(ctx, id) { return payment(await api(ctx, `/pix?id=${encodeURIComponent(id)}`)) },
  async refund() { throw new ProviderError('evopay', 'A EvoPay não oferece estorno pela API. Devolva pelo painel da EvoPay: a SuyPay registra a devolução sozinha.', false, 400, undefined, 'not_refundable') },
  async parseWebhook(ctx, wh) {
    let body: any
    try { body = JSON.parse(wh.body) } catch { throw new ProviderError('evopay', 'Aviso inválido.', false, 400, undefined, 'invalid_data') }
    if (body?.type !== 'DEPOSIT' || !/^c[a-z0-9]{24,}$/.test(String(body.id ?? ''))) return null
    // EvoPay does not sign callbacks. The per-account URL token is checked by the inbound route;
    // query the authenticated API before changing a payment, so a forged body cannot mark it paid.
    const current = await this.retrieve(ctx, body.id)
    return { providerPaymentId: current.providerPaymentId, status: current.status, fee: current.fee,
      paidAt: current.paidAt, endToEndId: current.endToEndId, refunds: current.refunds, raw: current.raw }
  },
}
