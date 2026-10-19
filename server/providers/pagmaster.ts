import { safeEqual } from '../lib/crypto.js'
import { bareBase64, digits, http, pixPhone, ProviderError, toReais, uuidFrom, type PaymentStatus, type PayoutStatus, type PixKeyType, type ProviderAdapter, type ProviderContext, type ProviderPayment, type ProviderPayout } from './types.js'
import { createHmac } from 'node:crypto'

// Pagmaster (Master API): Pix charges, hosted card checkout, automatic Pix transfers and subaccounts. Production only.
// Every create takes a UUID requestKey: the same key returns the same operation, which makes timeouts safe.
// Subaccounts are balances inside the account (no login, no KYC). The API doesn't divide a sale: a charge is created
// inside one subaccount (X-Master-Subaccount) and all of it goes there. Such a charge is stored as "<subaccount>:<id>",
// since it can only be read back in the same context. No MED or refunds by API: both are handled in Pagmaster's panel.
const BASE = 'https://api.pagmaster.site/api/v1/public'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const STATUS: Record<string, PaymentStatus> = {
  draft: 'pending', unknown: 'processing', pending: 'pending', paid: 'succeeded', completed: 'succeeded',
  failed: 'failed', expired: 'canceled', cancelled: 'canceled',
}
const PAYOUT: Record<string, PayoutStatus> = {
  draft: 'pending', unknown: 'processing', pending: 'processing', paid: 'paid', completed: 'paid', failed: 'failed', expired: 'failed', cancelled: 'canceled',
}
const KEY_TYPE: Record<PixKeyType, string> = { cpf: 'CPF', cnpj: 'CNPJ', email: 'EMAIL', phone: 'PHONE', random: 'RANDOM' }

/** `subaccount` picks the financial context; without it, the one set on the connection (or the main account) */
function api(ctx: ProviderContext, path: string, body?: unknown, subaccount?: string | null, method?: string) {
  if (ctx.environment !== 'production') throw new ProviderError('pagmaster', 'A Pagmaster não publica ambiente de testes. Conecte no modo real.', false, 400, undefined, 'account_not_enabled')
  const sub = subaccount ?? ctx.credentials.subaccount_id
  if (sub && !UUID.test(sub)) throw new ProviderError('pagmaster', 'Identificador de subconta inválido.', false, 400, undefined, 'invalid_data')
  return http('pagmaster', `${BASE}${path}`, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { Authorization: `Bearer ${ctx.credentials.api_key}`, 'Content-Type': 'application/json', ...(sub ? { 'X-Master-Subaccount': sub } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
}

/** "<subaccount>:<operation>" for charges made inside a subaccount, the plain id otherwise */
const splitId = (stored: string) => {
  const [a, b] = stored.split(':')
  return b ? { sub: a, id: b } : { sub: null, id: a }
}

const pixKeyFor = (keyType: PixKeyType, key: string) => (keyType === 'phone' ? pixPhone(key) : keyType === 'cpf' || keyType === 'cnpj' ? digits(key) : key)
const SUBACCOUNT: Record<string, 'active' | 'inactive' | 'blocked'> = { active: 'active', archived: 'inactive', deleted: 'inactive', blocked: 'blocked', suspended: 'blocked' }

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
    { key: 'api_key', label: 'API key', secret: true, help: 'Na Pagmaster: Integrações › Keys (mk_live_…). Dê as permissões read e charges; para saques, também transfers; para subcontas, subaccounts.' },
    { key: 'subaccount_id', label: 'Subconta (opcional)', optional: true, help: 'UUID de uma subconta, para receber e sacar por ela em vez da conta principal.' },
    { key: 'webhook_secret', label: 'Segredo do webhook (whsec_…)', secret: true, optional: true, help: 'Em Integrações › Webhooks, cadastre o endereço de avisos da SuyPay e cole aqui o segredo mostrado.' },
  ],
  defaultFees: { pix: { pct: 0, fixed: 0 }, card: { pct: 0, fixed: 424 } },
  capabilities: {
    publicCardCheckout: true, partialRefund: false,
    disputesNote: 'A Pagmaster não avisa MED pela API e trata as contestações no painel dela. Se o banco devolver o dinheiro, a SuyPay mostra a devolução no pagamento.',
  },

  async verify(ctx) { await api(ctx, '/account') },

  async balance(ctx) {
    const r = await api(ctx, '/account')
    return { available: Number(r.balanceCents ?? 0), blocked: Number(r.heldBalanceCents ?? 0) + Number(r.reservedWithdrawalCents ?? 0) || null }
  },

  async create(ctx, input) {
    if (input.method === 'boleto') throw new ProviderError('pagmaster', 'A Pagmaster não emite boleto.', false, 400, undefined, 'invalid_data')
    const requestKey = uuidFrom(input.idempotencyKey)
    const payerName = (input.customer.name || 'Cliente').slice(0, 100)
    // a sale for a subaccount is created inside it, whole (split.whole)
    const sub = input.splits?.[0]?.splitRef ?? null
    const tag = (p: ProviderPayment) => (sub ? { ...p, providerPaymentId: `${sub}:${p.providerPaymentId}` } : p)
    if (input.method === 'card') {
      limits(input.amount, 500, 200_000, 'cartão')
      const description = (input.description || `Pedido ${input.reference}`).slice(0, 200)
      return tag(operation(await api(ctx, '/card/charges', { amountCents: input.amount, payerName, description, name: description.slice(0, 80).padEnd(2, '.'), requestKey }, sub)))
    }
    limits(input.amount, 200, 200_000, 'Pix')
    return tag(operation(await api(ctx, '/pix/charges', { amountCents: input.amount, payerName, description: input.description?.slice(0, 200) ?? '', requestKey }, sub)))
  },

  async retrieve(ctx, stored) {
    const { sub, id } = splitId(stored)
    const p = operation(await api(ctx, `/payments/${encodeURIComponent(id)}`, undefined, sub))
    return sub ? { ...p, providerPaymentId: stored } : p
  },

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
    // The body is never trusted: the operation is read back with this account's key, in the subaccount it names
    const sub = typeof body?.data?.subaccountId === 'string' && UUID.test(body.data.subaccountId) ? body.data.subaccountId : null
    const r = await api(ctx, `/payments/${encodeURIComponent(id)}`, undefined, sub)
    if (type.startsWith('transfer.') || r.kind === 'transfer') return { providerPaymentId: '', payout: transfer(r), raw: body }
    if (!type.startsWith('payment.')) return null
    const p = operation(r)
    return { providerPaymentId: sub ? `${sub}:${p.providerPaymentId}` : p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, endToEndId: p.endToEndId, raw: body }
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
        pixKey: pixKeyFor(d.keyType, d.key),
        pixKeyType: KEY_TYPE[d.keyType],
        description: (input.description ?? '').slice(0, 80),
        requestKey: uuidFrom(input.idempotencyKey),
      }))
    },
    async retrieve(ctx, id) { return transfer(await api(ctx, `/payments/${encodeURIComponent(id)}`)) },
  },

  split: { methods: ['pix', 'card'], maxParts: 1, whole: true },

  // A subaccount is a balance with its own history inside the account. Withdrawals go only to the Pix key saved
  // when it was created (kept encrypted), never to one chosen later.
  subaccounts: {
    receives: 'pix_key',
    requires: { individual: ['pix_key'], company: ['pix_key'] },
    async create(ctx, input) {
      const k = input.pixKey!
      const r = await api(ctx, '/subaccounts', { name: input.name.trim().slice(0, 64).padEnd(2, '.'), requestKey: uuidFrom(`sub:${input.reference}`) }, null)
      if (!r?.id) throw new ProviderError('pagmaster', 'Resposta incompleta da Pagmaster.', true, 502, undefined, 'provider_unavailable')
      return {
        providerSubaccountId: r.id, splitRef: r.id, status: SUBACCOUNT[r.status] ?? 'active',
        credentials: { pix_key: pixKeyFor(k.keyType, k.key), pix_key_type: k.keyType },
        details: { pix_key_type: k.keyType }, raw: r,
      }
    },
    async retrieve(ctx, sub) {
      const r = await api(ctx, `/subaccounts/${encodeURIComponent(sub.providerSubaccountId)}`, undefined, null)
      const status = SUBACCOUNT[r.status] ?? 'active'
      return { providerSubaccountId: sub.providerSubaccountId, splitRef: sub.splitRef, status, statusDetail: status === 'inactive' ? 'Subconta arquivada na Pagmaster.' : null, raw: r }
    },
    async balance(ctx, sub) {
      const r = await api(ctx, '/account', undefined, sub.splitRef)
      return { available: Number(r.balanceCents ?? 0), blocked: Number(r.heldBalanceCents ?? 0) + Number(r.reservedWithdrawalCents ?? 0) || null }
    },
    withdraw: {
      minAmount: 1000,
      feeMode: 'included',
      async create(ctx, sub, input) {
        const key = sub.credentials.pix_key
        const type = sub.credentials.pix_key_type as PixKeyType
        if (!key || !KEY_TYPE[type]) throw new ProviderError('pagmaster', 'Essa subconta não tem chave Pix salva. Crie a subconta de novo com a chave do titular.', false, 400, undefined, 'invalid_pix_key')
        limits(input.amount, 1000, 1_000_000, 'saques')
        return transfer(await api(ctx, '/pix/transfers', {
          amountCents: input.amount, pixKey: key, pixKeyType: KEY_TYPE[type], description: 'Saque da subconta', requestKey: uuidFrom(input.idempotencyKey),
        }, sub.splitRef))
      },
      async retrieve(ctx, sub, id) { return transfer(await api(ctx, `/payments/${encodeURIComponent(id)}`, undefined, sub.splitRef)) },
    },
  },
}
