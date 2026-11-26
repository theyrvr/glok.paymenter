import type { IntegrationKind, IntegrationPayment } from './types.js'

// Utmify (docs.utmify.com.br/send-orders): one order per Sarah payment, sent again with the same orderId on every
// change. createdAt never changes; orders older than 7 days are refused, refunds and chargebacks up to 45 days.
const URL = 'https://api.utmify.com.br/api-credentials/orders'

const utc = (d: string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 19).replace('T', ' ') : null)
const STATUS: Record<string, 'waiting_payment' | 'paid' | 'refused' | 'refunded'> = {
  pending: 'waiting_payment', processing: 'waiting_payment', succeeded: 'paid', partially_refunded: 'paid',
  failed: 'refused', canceled: 'refused', refunded: 'refunded',
}
const METHOD = { pix: 'pix', card: 'credit_card', boleto: 'boleto' } as const

export function utmifyOrder(p: IntegrationPayment, test = false) {
  const t = p.tracking ?? {}
  const fee = p.fee ?? 0
  return {
    orderId: p.id,
    // Partner-facing metadata is an existing integration contract; the public product is Sarah.
    platform: 'SuyPay',
    paymentMethod: METHOD[p.method!],
    status: STATUS[p.status],
    createdAt: utc(p.created_at),
    approvedDate: p.paid_at ? utc(p.paid_at) : null,
    refundedAt: p.status === 'refunded' ? utc(p.updated_at) : null,
    customer: {
      name: p.customer?.name ?? 'Cliente', email: p.customer?.email ?? '', phone: p.customer?.phone ?? null, document: p.customer?.document ?? null,
      country: 'BR', ...(p.client?.ip ? { ip: p.client.ip } : {}),
    },
    products: [{ id: p.subscription_id ?? p.id, name: p.description || 'Pagamento', planId: p.subscription_id, planName: p.subscription_id ? p.description : null, quantity: 1, priceInCents: p.amount }],
    trackingParameters: {
      src: t.src ?? null, sck: t.sck ?? null, utm_source: t.utm_source ?? null, utm_campaign: t.utm_campaign ?? null,
      utm_medium: t.utm_medium ?? null, utm_content: t.utm_content ?? null, utm_term: t.utm_term ?? null,
    },
    commission: { totalPriceInCents: p.amount, gatewayFeeInCents: fee, userCommissionInCents: p.net ?? p.amount - fee },
    isTest: test || p.mode === 'test',
  }
}

export const utmify: IntegrationKind = {
  id: 'utmify',
  name: 'Utmify',
  description: 'Cada venda vai para a Utmify com as UTMs, para ver qual anúncio vendeu.',
  help: 'Na Utmify: Integrações › Webhooks › Credenciais de API › Adicionar credencial.',
  credentialFields: [{ key: 'api_token', label: 'Credencial de API', secret: true }],
  // created: a Pix or boleto generated and not paid yet reaches Utmify as waiting_payment
  events: ['payment.created', 'payment.processing', 'payment.succeeded', 'payment.failed', 'payment.canceled', 'payment.refunded', 'payment.partially_refunded'],

  async send(credentials, p, _event, opts) {
    if (!p.method) return { status: 'skipped', reason: 'O cliente ainda não escolheu como pagar.' }
    if (!STATUS[p.status]) return { status: 'skipped', reason: `Situação ${p.status} não vai para a Utmify.` }
    const age = Date.now() - new Date(p.created_at).getTime()
    if (age > (p.status === 'refunded' ? 45 : 7) * 86400_000) return { status: 'skipped', reason: 'A Utmify não aceita vendas tão antigas.' }
    if (!p.customer?.email) return { status: 'skipped', reason: 'A Utmify pede o e-mail do cliente.' }
    const res = await fetch(URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-token': credentials.api_token },
      body: JSON.stringify(utmifyOrder(p, opts.test)), signal: AbortSignal.timeout(10_000),
    })
    return { status: 'sent', code: res.status, body: (await res.text()).slice(0, 1000) }
  },
}
