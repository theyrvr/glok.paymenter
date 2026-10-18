import { safeEqual } from '../lib/crypto.js'
import { bareBase64, digits, http, pixPhone, ProviderError, toReais, uuidFrom, type PaymentStatus, type PayoutStatus, type PixKeyType, type ProviderAdapter, type ProviderContext, type ProviderPayment, type ProviderPayout } from './types.js'
import { createHmac } from 'node:crypto'

// Pagmaster (Master API): Pix charges, hosted card checkout and automatic Pix transfers. Production only.
// Every create takes a UUID requestKey: the same key returns the same operation, which makes timeouts safe.
const BASE = 'https://api.pagmaster.site/api/v1/public'

const STATUS: Record<string, PaymentStatus> = {
  draft: 'pending', unknown: 'processing', pending: 'pending', paid: 'succeeded', completed: 'succeeded',
  failed: 'failed', expired: 'canceled', cancelled: 'canceled',
}
const PAYOUT: Record<string, PayoutStatus> = {
  draft: 'pending', unknown: 'processing', pending: 'processing', paid: 'paid', completed: 'paid', failed: 'failed', expired: 'failed', cancelled: 'canceled',
}
const KEY_TYPE: Record<PixKeyType, string> = { cpf: 'CPF', cnpj: 'CNPJ', email: 'EMAIL', phone: 'PHONE', random: 'RANDOM' }

function api(ctx: ProviderContext, path: string, body?: unknown) {
  if (ctx.environment !== 'production') throw new ProviderError('pagmaster', 'A Pagmaster não publica ambiente de testes. Conecte no modo real.', false, 400, undefined, 'account_not_enabled')
  return http('pagmaster', `${BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${ctx.credentials.api_key}`, 'Content-Type': 'application/json',
      ...(ctx.credentials.subaccount_id ? { 'X-Master-Subaccount': ctx.credentials.subaccount_id } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
}

function operation(r: any): ProviderPayment {
  if (!r?.id || !r.status) throw new ProviderError('pagmaster', 'Resposta incompleta da Pagmaster.', true, 502, undefined, 'provider_unavailable')
  const status = STATUS[r.status] ?? 'pending'
  return {
    providerPaymentId: r.id,
    status,
    fee: r.providerFeeCents ?? r.feeCents ?? null,
    paidAt: r.paidAt ?? r.settledAt ?? null,
    endToEndId: r.endToEnd ?? null,
    nextAction: status !== 'pending' ? { type: 'none' }
      : r.checkoutUrl ? { type: 'redirect', url: r.checkoutUrl }
        : r.copyPaste ? { type: 'pix_qr', qr_code: r.copyPaste, qr_code_base64: bareBase64(r.qrCodeBase64), expires_at: r.expiresAt ?? null }
          : { type: 'none' },
    raw: r,
  }
}

function transfer(r: any): ProviderPayout {
  if (!r?.id || !r.status) throw new ProviderError('pagmaster', 'Resposta incompleta da Pagmaster.', true, 502, undefined, 'provider_unavailable')
  const debit = r.debitAmountCents ?? r.amountCents
  const net = r.netAmountCents ?? r.expectedNetAmountCents
  return {
    providerPayoutId: r.id,
    status: PAYOUT[r.status] ?? 'processing',
    fee: debit != null && net != null ? Number(debit) - Number(net) : r.feeCents ?? null,
    failureReason: r.status === 'failed' ? r.notice ?? null : null,
    paidAt: r.status === 'completed' ? r.settledAt ?? r.updatedAt ?? null : null,
    endToEndId: r.endToEnd ?? null,
    raw: r,
  }
}

const limits = (amount: number, min: number, max: number, what: string) => {
  if (amount < min || amount > max) throw new ProviderError('pagmaster', `A Pagmaster aceita ${what} de R$ ${toReais(min).replace('.', ',')} a R$ ${toReais(max).replace('.', ',')}.`, false, 400, undefined, 'invalid_data')
}

export const pagmaster: ProviderAdapter = {
  id: 'pagmaster',
  name: 'Pagmaster',
  methods: ['pix', 'card'],
  environments: ['production'],
  credentialFields: [
    { key: 'api_key', label: 'API key', secret: true, help: 'Na Pagmaster: Integrações › Keys (mk_live_…). Dê as permissões read e charges; para saques, também transfers.' },
    { key: 'subaccount_id', label: 'Subconta (opcional)', optional: true, help: 'UUID de uma subconta, para receber e sacar por ela em vez da conta principal.' },
    { key: 'webhook_secret', label: 'Segredo do webhook (whsec_…)', secret: true, optional: true, help: 'Em Integrações › Webhooks, cadastre o endereço de avisos da Glok e cole aqui o segredo mostrado.' },
  ],
  defaultFees: { pix: { pct: 0, fixed: 0 }, card: { pct: 0, fixed: 424 } },
  capabilities: { publicCardCheckout: true, partialRefund: false },

  async verify(ctx) { await api(ctx, '/account') },

  async balance(ctx) {
    const r = await api(ctx, '/account')
    return { available: Number(r.balanceCents ?? 0), blocked: Number(r.heldBalanceCents ?? 0) + Number(r.reservedWithdrawalCents ?? 0) || null }
  },

  async create(ctx, input) {
    if (input.method === 'boleto') throw new ProviderError('pagmaster', 'A Pagmaster não emite boleto.', false, 400, undefined, 'invalid_data')
    const requestKey = uuidFrom(input.idempotencyKey)
    const payerName = (input.customer.name || 'Cliente').slice(0, 100)
    if (input.method === 'card') {
      limits(input.amount, 500, 200_000, 'cartão')
      const description = (input.description || `Pedido ${input.reference}`).slice(0, 200)
      return operation(await api(ctx, '/card/charges', { amountCents: input.amount, payerName, description, name: description.slice(0, 80).padEnd(2, '.'), requestKey }))
    }
    limits(input.amount, 200, 200_000, 'Pix')
    return operation(await api(ctx, '/pix/charges', { amountCents: input.amount, payerName, description: input.description?.slice(0, 200) ?? '', requestKey }))
  },

  async retrieve(ctx, id) { return operation(await api(ctx, `/payments/${encodeURIComponent(id)}`)) },

  async refund() {
    throw new ProviderError('pagmaster', 'A Pagmaster não oferece devolução pela API. Devolva pelo painel da Pagmaster.', false, 400, undefined, 'not_refundable')
  },

  async parseWebhook(ctx, wh) {
    const secret = ctx.credentials.webhook_secret
    if (secret) {
      const m = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(wh.headers['x-master-signature'] ?? '')
      if (!m || Math.abs(Date.now() / 1000 - Number(m[1])) > 300) throw new ProviderError('pagmaster', 'stale or missing X-Master-Signature', false, 401)
      if (!safeEqual(createHmac('sha256', secret).update(`${m[1]}.${wh.body}`).digest('hex'), m[2])) throw new ProviderError('pagmaster', 'invalid X-Master-Signature', false, 401)
    }
    let body: any
    try { body = JSON.parse(wh.body) } catch { throw new ProviderError('pagmaster', 'Aviso inválido.', false, 400, undefined, 'invalid_data') }
    const type = String(body?.type ?? '')
    const id = body?.data?.id
    if (!id || !/^[0-9a-f-]{36}$/i.test(String(id))) return null
    // The body is never trusted: the operation is read back with this account's key
    const r = await api(ctx, `/payments/${encodeURIComponent(id)}`)
    if (type.startsWith('transfer.') || r.kind === 'transfer') return { providerPaymentId: '', payout: transfer(r), raw: body }
    if (!type.startsWith('payment.')) return null
    const p = operation(r)
    return { providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, endToEndId: p.endToEndId, raw: body }
  },

  payouts: {
    destinations: ['pix_key'],
    minAmount: 1000,
    feeMode: 'included',
    idempotent: true,
    async create(ctx, input) {
      if (input.destination.type !== 'pix_key') throw new ProviderError('pagmaster', 'A Pagmaster envia apenas para uma chave Pix.', false, 400, undefined, 'invalid_data')
      limits(input.amount, 1000, 1_000_000, 'saques')
      const d = input.destination
      return transfer(await api(ctx, '/pix/transfers', {
        amountCents: input.amount,
        pixKey: d.keyType === 'phone' ? pixPhone(d.key) : d.keyType === 'cpf' || d.keyType === 'cnpj' ? digits(d.key) : d.key,
        pixKeyType: KEY_TYPE[d.keyType],
        description: (input.description ?? '').slice(0, 80),
        requestKey: uuidFrom(input.idempotencyKey),
      }))
    },
    async retrieve(ctx, id) { return transfer(await api(ctx, `/payments/${encodeURIComponent(id)}`)) },
  },
}
