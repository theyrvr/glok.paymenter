import { redis } from '../lib/redis.js'
import { randomString } from '../lib/ids.js'
import { ProviderError, type PaymentStatus, type ProviderAdapter, type ProviderPayment, type ProviderPayout } from './types.js'

/**
 * Glok Sandbox — a fake gateway so the whole platform (routing, failover, webhooks, reconciliation)
 * can be exercised without real credentials. State lives in Redis for 7 days.
 *
 * Magic amounts (cents):
 *   ...13  → card declined (final, no failover)
 *   ...99  → provider outage (retriable → triggers failover)
 */
const key = (id: string) => `sandbox:pay:${id}`

async function load(id: string): Promise<ProviderPayment> {
  const raw = await redis().get(key(id))
  if (!raw) throw new ProviderError('sandbox', `payment ${id} not found`, false, 404)
  return JSON.parse(raw)
}

async function save(p: ProviderPayment) {
  await redis().set(key(p.providerPaymentId), JSON.stringify(p), 'EX', 7 * 86400)
  return p
}

function pixPayload(amount: number, ref: string) {
  const v = (amount / 100).toFixed(2)
  return `00020126580014br.gov.bcb.pix0136glok-sandbox-${ref.slice(-12)}520400005303986540${v.length}${v}5802BR5912GLOK SANDBOX6009SAO PAULO62070503***6304ABCD`
}

export const sandbox: ProviderAdapter = {
  id: 'sandbox',
  name: 'Conta de teste',
  methods: ['pix', 'card', 'boleto'],
  credentialFields: [{ key: 'fail_rate', label: 'Simular falhas (de 0 a 1)', optional: true, help: '0.2 = uma em cada cinco vendas falha. Bom para ver a troca de conta acontecendo.' }],
  defaultFees: { pix: { pct: 0.5, fixed: 0 }, card: { pct: 2.5, fixed: 30 }, boleto: { pct: 0, fixed: 200 } },
  capabilities: { pixAutomatic: true, pixAutomaticAlways: true, publicCardCheckout: true, disputes: true, disputeEvidence: true, partialRefund: true, maxInstallments: 12 },

  async create({ credentials }, input) {
    const failRate = Number(credentials.fail_rate ?? 0)
    if (input.amount % 100 === 99 || Math.random() < failRate) throw new ProviderError('sandbox', 'conta fora do ar (simulado)', true, 503)
    if (input.method === 'card' && input.amount % 100 === 13) throw new ProviderError('sandbox', 'cartão recusado: saldo insuficiente (simulado)', false, 402)
    const id = `sbx_${randomString(18)}`
    const fee = Math.round(input.amount * (this.defaultFees[input.method]!.pct / 100)) + this.defaultFees[input.method]!.fixed
    const status: PaymentStatus = input.method === 'card' ? 'succeeded' : 'pending'
    return save({
      providerPaymentId: id,
      status,
      fee,
      paidAt: status === 'succeeded' ? new Date().toISOString() : null,
      raw: { amount: input.amount, refunded: 0 },
      nextAction:
        input.method === 'pix'
          ? { type: 'pix_qr', qr_code: pixPayload(input.amount, input.reference), qr_code_base64: null, expires_at: new Date(Date.now() + (input.expires_in_minutes ?? 60) * 60_000).toISOString() }
          : input.method === 'boleto'
            ? { type: 'boleto', digitable_line: '23793.38128 60000.000003 00000.000400 1 ' + String(9000 + Math.floor(Math.random() * 999)) + String(input.amount).padStart(10, '0'), barcode: null, url: null, due_date: new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10) }
            : { type: 'none' },
    })
  },

  async retrieve(_ctx, id) {
    const p = await load(id)
    return { ...p, amountRefunded: (p.raw as { refunded?: number } | undefined)?.refunded ?? 0 }
  },

  async refund(_ctx, id, amount) {
    const p = await load(id)
    const raw = p.raw as { amount: number; refunded: number }
    raw.refunded += amount
    p.status = raw.refunded >= raw.amount ? 'refunded' : 'partially_refunded'
    await save(p)
    return { providerRefundId: `sbx_rf_${randomString(12)}_${amount}`, status: 'succeeded' }
  },

  async cancel(_ctx, id) {
    const p = await load(id)
    if (p.status === 'succeeded') throw new ProviderError('sandbox', 'already paid', false, 400, undefined, 'already_paid')
    p.status = 'canceled'
    p.nextAction = { type: 'none' }
    await save(p)
  },

  async parseWebhook() {
    return null
  },

  // Approvals are simulated from the dashboard (POST /subscriptions/:id/simulate)
  pixAutomatic: {
    async createAuthorization(_ctx, input) {
      const id = `sbx_rec_${randomString(14)}`
      const a = { providerAuthorizationId: id, status: 'pending' as const, qrCode: pixPayload(input.firstAmount, input.reference) }
      await redis().set(`sandbox:rec:${id}`, JSON.stringify(a), 'EX', 30 * 86400)
      return a
    },
    async retrieveAuthorization(_ctx, id) {
      const raw = await redis().get(`sandbox:rec:${id}`)
      if (!raw) throw new ProviderError('sandbox', `authorization ${id} not found`, false, 404)
      return JSON.parse(raw)
    },
    async cancelAuthorization(_ctx, id) {
      await redis().del(`sandbox:rec:${id}`)
    },
    async chargeCycle(_ctx, _authorizationId, input) {
      return save({ providerPaymentId: `sbx_${randomString(18)}`, status: 'pending', fee: Math.round(input.amount * 0.005), paidAt: null, raw: { amount: input.amount, refunded: 0 }, nextAction: { type: 'none' } })
    },
  },

  async submitDisputeEvidence() {
    // accepted; the outcome is decided when the dashboard simulates it
  },

  // A fictitious balance: enough to try payouts, never real money
  async balance() {
    return { available: 1_000_000, pending: 0, blocked: 0 }
  },

  // Magic amounts: ...99 → the destination bank refuses (failed); anything else is paid at once
  payouts: {
    destinations: ['account', 'pix_key'],
    feeMode: 'added',
    idempotent: true,
    async create(_ctx, input) {
      // the same idempotency key returns the same payout, like the real accounts
      const known = await redis().get(`sandbox:po:idem:${input.idempotencyKey}`)
      if (known) return this.retrieve(_ctx, known)
      const p: ProviderPayout = {
        providerPayoutId: `sbx_po_${randomString(16)}`, fee: 0,
        status: input.amount % 100 === 99 ? 'failed' : 'paid',
        failureReason: input.amount % 100 === 99 ? 'Conta de destino recusou (simulado)' : null,
        paidAt: input.amount % 100 === 99 ? null : new Date().toISOString(),
      }
      await redis().set(`sandbox:po:${p.providerPayoutId}`, JSON.stringify(p), 'EX', 30 * 86400)
      await redis().set(`sandbox:po:idem:${input.idempotencyKey}`, p.providerPayoutId, 'EX', 30 * 86400)
      return p
    },
    async retrieve(_ctx, id) {
      const raw = await redis().get(`sandbox:po:${id}`)
      if (!raw) throw new ProviderError('sandbox', `payout ${id} not found`, false, 404)
      return JSON.parse(raw)
    },
  },
}

/** Test-mode helper: mark a sandbox payment as paid (used by /simulate) */
export async function sandboxMarkPaid(id: string) {
  const p = await load(id)
  p.status = 'succeeded'
  p.paidAt = new Date().toISOString()
  p.nextAction = { type: 'none' }
  return save(p)
}
