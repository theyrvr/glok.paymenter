import { bareBase64, digits, findPixCode, http, ProviderError, type PaymentStatus, type PayoutStatus, type PixKeyType, type ProviderAdapter, type ProviderContext, type ProviderPayment, type ProviderPayout } from './types.js'

// InvictusPay (API v1): Pix and boleto, cash-out to a Pix key. Card takes the raw card number, but its card fields
// are not published: it stays out until they are (then it can take cards from SuyPay's vault, like TriboPay). Production only. Answers are { success, data }.
const BASE = 'https://api.invictuspayv2.com.br/api/v1'

const STATUS: Record<string, PaymentStatus> = {
  pending: 'pending', processing: 'processing', antifraud: 'processing', paid: 'succeeded', failed: 'failed', refused: 'failed',
  expired: 'canceled', cancelled: 'canceled', canceled: 'canceled', refunded: 'refunded',
  // contested card sales are still money received until the chargeback is confirmed
  in_dispute: 'succeeded', pre_chargeback: 'succeeded', chargeback: 'succeeded',
}
const PAYOUT: Record<string, PayoutStatus> = {
  pending: 'pending', waiting_approval: 'pending', awaiting_approval: 'pending', processing: 'processing', approved: 'processing',
  completed: 'paid', paid: 'paid', done: 'paid', failed: 'failed', refused: 'failed', rejected: 'failed', canceled: 'canceled', cancelled: 'canceled',
}
const KEY_TYPE: Record<PixKeyType, string> = { cpf: 'cpf', cnpj: 'cnpj', email: 'email', phone: 'phone', random: 'random' }

async function api(ctx: ProviderContext, path: string, body?: unknown) {
  if (ctx.environment !== 'production') throw new ProviderError('invictuspay', 'A InvictusPay não publica ambiente de testes. Conecte no modo real.', false, 400, undefined, 'account_not_enabled')
  const r = await http('invictuspay', `${BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Api-Key': ctx.credentials.api_key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (r?.success === false) throw new ProviderError('invictuspay', String(r.error ?? r.message ?? 'Pedido recusado pela InvictusPay.').slice(0, 300), false, 422)
  return r?.data ?? r
}

function transaction(t: any): ProviderPayment {
  if (!t?.id || !t.status) throw new ProviderError('invictuspay', 'Resposta incompleta da InvictusPay.', true, 502, undefined, 'provider_unavailable')
  const status = STATUS[t.status] ?? 'pending'
  const method = t.payment_method ?? t.paymentMethod
  // The create answer's field names are not documented: find the Pix code and the boleto line wherever they are
  const pix = method === 'pix' ? findPixCode(t) : null
  const boleto = t.boleto ?? t.billet ?? {}
  const line = boleto.digitable_line ?? boleto.digitableLine ?? boleto.line ?? t.digitable_line ?? null
  const barcode = boleto.barcode ?? boleto.bar_code ?? t.barcode ?? null
  const url = boleto.url ?? boleto.pdf ?? t.boleto_url ?? t.billet_url ?? null
  return {
    providerPaymentId: t.id,
    status,
    fee: t.fee ?? t.fee_amount ?? null,
    paidAt: t.paid_at ?? null,
    nextAction: status !== 'pending' ? { type: 'none' }
      : pix ? { type: 'pix_qr', qr_code: pix, qr_code_base64: bareBase64(t.pix?.qrcode_image ?? t.pix?.qr_code_base64 ?? t.qr_code_base64), expires_at: t.pix?.expires_at ?? t.expires_at ?? null }
        : method === 'boleto' && (line || barcode || url) ? { type: 'boleto', digitable_line: line, barcode, url, due_date: boleto.due_date ?? boleto.dueDate ?? null }
          : { type: 'none' },
    amountRefunded: t.status === 'refunded' ? Number(t.refund_amount ?? t.amount ?? 0) || undefined : undefined,
    raw: t,
  }
}

function cashout(r: any): ProviderPayout {
  if (r?.id == null || !r.status) throw new ProviderError('invictuspay', 'Resposta incompleta da InvictusPay.', true, 502, undefined, 'provider_unavailable')
  return {
    providerPayoutId: String(r.id),
    status: PAYOUT[r.status] ?? 'processing',
    fee: r.fee ?? null,
    failureReason: ['failed', 'refused', 'rejected'].includes(r.status) ? r.message ?? null : null,
    paidAt: PAYOUT[r.status] === 'paid' ? r.updated_at ?? null : null,
    endToEndId: r.end_to_end ?? null,
    raw: r,
  }
}

export const invictuspay: ProviderAdapter = {
  id: 'invictuspay',
  name: 'InvictusPay',
  methods: ['pix', 'boleto'],
  environments: ['production'],
  credentialFields: [
    { key: 'api_key', label: 'API key', secret: true, help: 'Na InvictusPay: Configurações › Credenciais de API. Ela aparece uma única vez quando é gerada.' },
  ],
  defaultFees: { pix: { pct: 0, fixed: 0 }, boleto: { pct: 0, fixed: 0 } },
  capabilities: {
    disputes: true,
    disputesNote: 'A InvictusPay avisa MED e chargeback, mas a defesa é feita no painel dela.',
    partialRefund: false, requires: { pix: ['document', 'email', 'phone'], boleto: ['document', 'email', 'phone'] },
  },

  async verify(ctx) { await api(ctx, '/account') },

  async balance(ctx) {
    const r = await api(ctx, '/balance')
    const available = r.available ?? r.available_balance ?? r.balance ?? 0
    return { available: Number(available), pending: r.pending ?? r.pending_balance ?? null, blocked: r.blocked ?? r.blocked_balance ?? null }
  },

  async create(ctx, input) {
    if (input.method === 'card') throw new ProviderError('invictuspay', 'O cartão da InvictusPay pede o número do cartão, que a SuyPay não recebe. Use Pix ou boleto.', false, 400, undefined, 'account_not_enabled')
    const c = input.customer
    const a = c.address
    const t = await api(ctx, '/transactions', {
      amount: input.amount,
      paymentMethod: input.method,
      customer: {
        name: c.name, email: c.email, document: digits(c.document), phone: digits(c.phone).replace(/^55(?=\d{10,11}$)/, ''),
        ...(a?.zip && a.street && a.number && a.city && a.state ? { address: { zip: digits(a.zip), street: a.street, number: a.number, complement: a.complement, neighborhood: a.neighborhood, city: a.city, state: a.state } } : {}),
      },
      items: [{ description: (input.description || 'Pedido').slice(0, 120), quantity: 1, amount: input.amount, externalRef: input.reference }],
      externalRef: input.reference,
      postbackUrl: input.notificationUrl.startsWith('https://') ? input.notificationUrl : undefined,
      ...(input.method === 'pix' ? { pix: { expirationInSeconds: Math.max(300, (input.expires_in_minutes ?? 60) * 60) } } : {}),
      ...(input.method === 'boleto' ? { boleto: { dueDate: new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10) } } : {}),
    })
    return transaction(t)
  },

  async retrieve(ctx, id) { return transaction(await api(ctx, `/transactions/${encodeURIComponent(id)}`)) },

  async refund() {
    throw new ProviderError('invictuspay', 'A InvictusPay ainda não faz devolução pela API. Devolva pelo painel da InvictusPay: a SuyPay registra a devolução sozinha.', false, 400, undefined, 'not_refundable')
  },

  async parseWebhook(ctx, wh) {
    // Postbacks are not signed. The per-account token in the URL is checked by the inbound route and the state
    // is always read back from the API, so a forged body can't mark anything as paid.
    let body: any
    try { body = JSON.parse(wh.body) } catch { throw new ProviderError('invictuspay', 'Aviso inválido.', false, 400, undefined, 'invalid_data') }
    const event = String(body?.event ?? wh.headers['x-webhook-event'] ?? '')
    if (event === 'EVENT:CASH_OUT' && body?.cashout?.id != null) {
      return { providerPaymentId: '', payout: cashout(await api(ctx, `/withdraws/${encodeURIComponent(String(body.cashout.id))}`)), raw: body }
    }
    const id = body?.transaction?.id
    if (!id || !/^[0-9A-Za-z]{10,40}$/.test(String(id))) return null
    const p = await this.retrieve(ctx, id)
    const t = p.raw as any
    const contested = ['in_dispute', 'pre_chargeback', 'chargeback'].includes(t.status) || /MED|DISPUTE|CHARGEBACK/i.test(event)
    return {
      providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, amountRefunded: p.amountRefunded, raw: body,
      ...(contested ? { dispute: {
        providerDisputeId: `dp:${t.id}`, kind: t.payment_method === 'pix' ? 'med' as const : 'chargeback' as const,
        status: t.status === 'chargeback' || /ACCEPTED|ACEIT/i.test(event) ? 'lost' as const : /REJECTED|REJEIT/i.test(event) ? 'won' as const : /CANCEL/i.test(event) ? 'canceled' as const : 'open' as const,
        amount: t.amount ?? null, reason: null, dueAt: null,
      } } : {}),
    }
  },

  payouts: {
    destinations: ['pix_key'],
    feeMode: 'added',
    async create(ctx, input) {
      if (input.destination.type !== 'pix_key') throw new ProviderError('invictuspay', 'A InvictusPay envia apenas para uma chave Pix.', false, 400, undefined, 'invalid_data')
      const d = input.destination
      return cashout(await api(ctx, '/cashout', {
        amount: input.amount, key_type: KEY_TYPE[d.keyType],
        key_value: d.keyType === 'cpf' || d.keyType === 'cnpj' || d.keyType === 'phone' ? digits(d.key).replace(/^55(?=\d{10,11}$)/, '') : d.key,
      }))
    },
    async retrieve(ctx, id) { return cashout(await api(ctx, `/withdraws/${encodeURIComponent(id)}`)) },
  },
}
