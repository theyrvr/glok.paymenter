import { createHmac, createVerify } from 'node:crypto'
import { safeEqual } from '../lib/crypto.js'
import { digits, http, metaPairs, pixPhone, ProviderError, type AuthorizationStatus, type Customer, type DisputeStatus, type PaymentStatus, type PayoutStatus, type ProviderAdapter, type ProviderAuthorization, type ProviderContext, type ProviderPayment, type SubaccountRef } from './types.js'

// Woovi (ex-OpenPix): Pix only, with Pix Automático and MED. Auth is the AppID in "Authorization".
// Our payment id goes as correlationID, so retrieve/refund use it directly. Cycles of a Pix Automático are
// created by Woovi itself and arrive by webhook ("inst:<installment globalID>").
const BASE = (env: string) => (env === 'production' ? 'https://api.woovi.com' : 'https://api.woovi-sandbox.com')

// Same key for every Woovi webhook (RSA-SHA256 over the raw body, signature in x-webhook-signature)
const PUBLIC_KEY = Buffer.from(
  'LS0tLS1CRUdJTiBQVUJMSUMgS0VZLS0tLS0KTUlHZk1BMEdDU3FHU0liM0RRRUJBUVVBQTRHTkFEQ0JpUUtCZ1FDLytOdElranpldnZxRCtJM01NdjNiTFhEdApwdnhCalk0QnNSclNkY2EzcnRBd01jUllZdnhTbmQ3amFnVkxwY3RNaU94UU84aWVVQ0tMU1dIcHNNQWpPL3paCldNS2Jxb0c4TU5waS91M2ZwNnp6MG1jSENPU3FZc1BVVUcxOWJ1VzhiaXM1WloySVpnQk9iV1NwVHZKMGNuajYKSEtCQUE4MkpsbitsR3dTMU13SURBUUFCCi0tLS0tRU5EIFBVQkxJQyBLRVktLS0tLQo=',
  'base64',
).toString('ascii')

const CHARGE: Record<string, PaymentStatus> = { ACTIVE: 'pending', COMPLETED: 'succeeded', EXPIRED: 'canceled' }
const INSTALLMENT: Record<string, PaymentStatus> = { ACTIVE: 'pending', SCHEDULED: 'pending', COMPLETED: 'succeeded', REJECTED: 'failed', CANCELED: 'canceled', CANCEL: 'canceled', EXPIRED: 'canceled' }
const RECURRING: Record<string, AuthorizationStatus> = { CREATED: 'pending', APPROVED: 'active', REJECTED: 'refused', CANCELED: 'canceled', CANCEL: 'canceled', EXPIRED: 'expired' }
// A MED the bank accepts sends the money back to the payer: for the merchant that is a lost dispute
const DISPUTE: Record<string, DisputeStatus> = { OPENED: 'open', CREATED: 'open', ACCEPTED: 'lost', REJECTED: 'won', CANCELED: 'canceled' }
const WITHDRAW: Record<string, PayoutStatus> = { CREATED: 'processing', CONFIRMED: 'paid', COMPLETED: 'paid', FAILED: 'failed', REMOVED: 'canceled' }

/** A Woovi subaccount is named by its Pix key, which also goes in the URL */
const subPath = (sub: SubaccountRef) => `/api/v1/subaccount/${encodeURIComponent(sub.providerSubaccountId)}`

const FREQ = { weekly: 'WEEKLY', monthly: 'MONTHLY', quarterly: 'QUARTERLY', semiannually: 'SEMIANNUALLY', annually: 'ANNUALLY' } as const

function api(ctx: ProviderContext, path: string, body?: unknown, method?: string) {
  return http('woovi', `${BASE(ctx.environment)}${path}`, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { Authorization: ctx.credentials.app_id, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
}

function customer(c: Customer, withAddress = false) {
  const doc = digits(c.document), phone = digits(c.phone)
  if (!doc && !c.email && !phone && !withAddress) return undefined
  const a = c.address
  return {
    name: c.name, email: c.email ?? undefined, phone: phone ? (phone.startsWith('55') ? `+${phone}` : `+55${phone}`) : undefined, taxID: doc || undefined,
    address: withAddress && a ? { zipcode: digits(a.zip), street: a.street, number: a.number, neighborhood: a.neighborhood, city: a.city, state: a.state, complement: a.complement, country: 'BR' } : undefined,
  }
}

function fromCharge(ch: any, dueDate?: string): ProviderPayment {
  const status = CHARGE[ch.status] ?? 'pending'
  const cobvDate = dueDate ?? (typeof ch.dueDate === 'string' ? ch.dueDate.slice(0, 10) : null)
  const cobv = !!dueDate || ch.type === 'OVERDUE' || !!ch.dueDate
  return {
    providerPaymentId: ch.correlationID,
    status,
    fee: ch.paymentMethods?.pix?.fee ?? null,
    paidAt: status === 'succeeded' ? ch.paidAt ?? ch.updatedAt ?? null : null,
    nextAction: status === 'pending' && ch.brCode ? { type: 'pix_qr', qr_code: ch.brCode, qr_code_base64: null, expires_at: ch.expiresDate ?? null, ...(cobv ? { due_date: cobvDate } : {}) } : { type: 'none' },
    checkoutUrl: ch.paymentLinkUrl ?? null,
    raw: ch,
  }
}

function fromInstallment(i: any): ProviderPayment {
  const status = INSTALLMENT[i.cobr?.status ?? i.status] ?? 'pending'
  return {
    providerPaymentId: `inst:${i.globalID}`, status,
    paidAt: status === 'succeeded' ? i.cobr?.tries?.find((t: any) => t.tryStatus === 'PAID')?.updatedAt ?? i.updatedAt ?? new Date().toISOString() : null,
    endToEndId: i.cobr?.endToEndId ?? null,
    nextAction: { type: 'none' }, // debited automatically on the due date
    raw: i,
  }
}

function fromSubscription(s: any): ProviderAuthorization {
  const st = s.status === 'CANCELED' || s.status === 'INACTIVE' ? 'canceled' : RECURRING[s.pixRecurring?.status] ?? 'pending'
  return { providerAuthorizationId: s.globalID, status: st, qrCode: s.pixRecurring?.emv ?? null, url: s.paymentLinkUrl ?? null, raw: s }
}

export const woovi: ProviderAdapter = {
  id: 'woovi',
  name: 'Woovi',
  methods: ['pix'],
  credentialFields: [
    { key: 'app_id', label: 'AppID', secret: true, help: 'Na Woovi: API/Plugins › Nova API. No modo de teste, crie a chave em app.woovi-sandbox.com.' },
    { key: 'webhook_secret', label: 'Chave HMAC do webhook', secret: true, optional: true, help: 'Opcional. Os avisos já vêm assinados pela Woovi; com esta chave conferimos também o seu webhook.' },
  ],
  // woovi.com/planos-e-precos: 0,80% per Pix, at least R$ 0,50 and at most R$ 5,00
  defaultFees: { pix: { pct: 0.8, fixed: 0, min: 50, max: 500 } },
  capabilities: { pixAutomatic: true, pixAutomaticRequires: ['address'], pixDueDate: true, pixDueDateRequires: ['document', 'address'], disputes: true, disputeEvidence: { links: 'required', maxText: 500 }, partialRefund: true, hostedCheckout: true },

  async verify(ctx) {
    await api(ctx, '/api/v1/charge?limit=1')
  },

  async create(ctx, input) {
    const cobv = !!input.pix_due_date
    if (cobv && !digits(input.customer.document)) throw new ProviderError('woovi', 'Para Pix com vencimento, a Woovi precisa do CPF ou CNPJ do cliente.', false, 400, undefined, 'missing_document')
    const a = input.customer.address
    if (cobv && !(a?.zip && a.street && a.number && a.city && a.state)) throw new ProviderError('woovi', 'Para Pix com vencimento, a Woovi precisa do endereço completo do cliente.', false, 400, undefined, 'invalid_data')
    const r = await api(ctx, '/api/v1/charge', {
      correlationID: input.reference,
      value: input.amount,
      comment: input.description?.slice(0, 140) || undefined,
      ...(cobv ? {
        type: 'OVERDUE',
        dueDate: input.pix_due_date + 'T23:59:59.999-03:00',
        daysAfterDueDate: 0,
      } : { expiresIn: (input.expires_in_minutes ?? 60 * 24) * 60 }),
      customer: customer(input.customer, cobv),
      additionalInfo: [{ key: 'suypay', value: input.reference }, ...metaPairs(input.metadata, 49, 50, 200).map(([key, value]) => ({ key, value }))],
      // virtual parts: the subaccount's balance grows at payment and leaves the main account only when withdrawn
      splits: input.splits?.length ? input.splits.map((p) => ({ pixKey: p.splitRef, value: p.amount, splitType: 'SPLIT_SUB_ACCOUNT' })) : undefined,
    })
    return fromCharge(r.charge, input.pix_due_date)
  },

  async retrieve(ctx, id) {
    if (id.startsWith('inst:')) return fromInstallment(await api(ctx, `/api/v1/installments/${encodeURIComponent(id.slice(5))}`))
    const r = await api(ctx, `/api/v1/charge/${encodeURIComponent(id)}`)
    return fromCharge(r.charge)
  },

  async refund(ctx, id, amount) {
    if (id.startsWith('inst:')) {
      const i = await api(ctx, `/api/v1/installments/${encodeURIComponent(id.slice(5))}`)
      if (!i.cobr?.endToEndId) throw new ProviderError('woovi', 'Essa parcela ainda não foi paga.', false, 400, undefined, 'not_refundable')
      const r = await api(ctx, '/api/v1/refund', { transactionEndToEndId: i.cobr.endToEndId, correlationID: `rf-${Date.now()}`, value: amount })
      return { providerRefundId: r.refund?.correlationID ?? `${id}:rf`, status: r.refund?.status === 'CONFIRMED' ? 'succeeded' : 'pending' }
    }
    const r = await api(ctx, `/api/v1/charge/${encodeURIComponent(id)}/refund`, { correlationID: `rf-${id}-${amount}-${Date.now()}`.slice(0, 100), value: amount })
    return { providerRefundId: r.refund?.correlationID ?? `${id}:rf`, status: r.refund?.status === 'CONFIRMED' ? 'succeeded' : r.refund?.status === 'REJECTED' ? 'failed' : 'pending' }
  },

  async cancel(ctx, id) {
    // A Pix Automático cycle belongs to the authorization: cancel the authorization instead
    if (id.startsWith('inst:')) throw new ProviderError('woovi', 'Essa cobrança faz parte de um Pix Automático. Cancele o Pix Automático.', false, 400, undefined, 'not_cancelable')
    await api(ctx, `/api/v1/charge/${encodeURIComponent(id)}`, undefined, 'DELETE')
  },

  async parseWebhook(ctx, wh) {
    const sig = wh.headers['x-webhook-signature']
    if (sig) {
      const v = createVerify('sha256')
      v.update(wh.body)
      if (!v.verify(PUBLIC_KEY, sig, 'base64')) throw new ProviderError('woovi', 'invalid x-webhook-signature', false, 401)
    } else if (ctx.credentials.webhook_secret) {
      const hmac = createHmac('sha1', ctx.credentials.webhook_secret).update(wh.body).digest('base64')
      if (!safeEqual(hmac, wh.headers['x-openpix-signature'] ?? '')) throw new ProviderError('woovi', 'invalid x-openpix-signature', false, 401)
    } else {
      throw new ProviderError('woovi', 'missing signature', false, 401)
    }
    const body = JSON.parse(wh.body || '{}')
    const event = String(body.event ?? '')

    if (event.startsWith('OPENPIX:DISPUTE_') && body.dispute) {
      const d = body.dispute
      let providerPaymentId = ''
      try {
        const t = await api(ctx, `/api/v1/transaction/${encodeURIComponent(d.endToEndId)}`)
        providerPaymentId = t.transaction?.charge?.correlationID ?? ''
      } catch { /* matched by end-to-end id instead */ }
      return {
        providerPaymentId, raw: body,
        dispute: {
          providerDisputeId: d.endToEndId, endToEndId: d.endToEndId, kind: d.type === 'CHARGEBACK' ? 'chargeback' : 'med',
          status: DISPUTE[d.status] ?? 'open', amount: d.value != null ? Number(d.value) : null, reason: d.disputeReason ?? null, dueAt: null,
        },
      }
    }

    if (event.startsWith('PIX_AUTOMATIC_COBR_')) {
      const p = fromInstallment(body)
      return {
        providerPaymentId: p.providerPaymentId, status: p.status, paidAt: p.paidAt, endToEndId: p.endToEndId, raw: body,
        recurringCharge: { providerAuthorizationId: body.paymentSubscriptionGlobalID, payment: p, amount: Number(body.value ?? body.cobr?.value) },
      }
    }
    if (event.startsWith('PIX_AUTOMATIC_')) return { providerPaymentId: '', authorization: fromSubscription(body), raw: body }

    if (event.startsWith('OPENPIX:CHARGE_') && body.charge?.correlationID) {
      const p = await this.retrieve(ctx, body.charge.correlationID)
      return { providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt ?? body.pix?.time ?? null, endToEndId: body.pix?.endToEndId ?? null, raw: body }
    }
    return null
  },

  pixAutomatic: {
    async createAuthorization(ctx, input) {
      const a = input.customer.address
      if (!a?.zip || !a.street || !a.number || !a.city || !a.state) throw new ProviderError('woovi', 'A Woovi precisa do endereço completo do cliente no Pix Automático.', false, 400, undefined, 'invalid_data')
      if (!digits(input.customer.document)) throw new ProviderError('woovi', 'O Pix Automático precisa do CPF ou CNPJ do cliente.', false, 400, undefined, 'missing_document')
      const r = await api(ctx, '/api/v1/subscriptions', {
        name: (input.description || 'Pix Automático').slice(0, 60),
        value: input.amount ?? input.firstAmount,
        customer: customer(input.customer, true),
        correlationID: input.reference,
        comment: (input.description || 'Assinatura').slice(0, 29),
        frequency: FREQ[input.frequency],
        type: 'PIX_RECURRING',
        // journey 3: the customer pays the first cycle while approving; dayGenerateCharge must then be today
        pixRecurringOptions: { journey: 'PAYMENT_ON_APPROVAL', retryPolicy: input.retry ? 'THREE_RETRIES_7_DAYS' : 'NON_PERMITED', ...(input.amount == null ? { minimumValue: 100 } : {}) },
        dayGenerateCharge: new Date().toISOString().slice(0, 10) + 'T12:00:00.000Z',
        dayDue: 3,
      })
      return fromSubscription(r.subscription)
    },
    async retrieveAuthorization(ctx, id) {
      const r = await api(ctx, `/api/v1/subscriptions/${encodeURIComponent(id)}`)
      return fromSubscription(r.subscription)
    },
    async cancelAuthorization(ctx, id) {
      await api(ctx, `/api/v1/subscriptions/${encodeURIComponent(id)}/cancel`, {}, 'PUT')
    },
  },

  split: { methods: ['pix'], maxParts: 10 },

  // Subaccounts are a balance inside the main account tied to a Pix key; a withdrawal sends the whole balance to it.
  // The feature has to be enabled by Woovi on the account.
  subaccounts: {
    receives: 'pix_key',
    requires: { individual: ['pix_key'], company: ['pix_key'] },
    async create(ctx, input) {
      const k = input.pixKey!
      const key = k.keyType === 'phone' ? pixPhone(k.key) : k.keyType === 'cpf' || k.keyType === 'cnpj' ? digits(k.key) : k.key
      const r = await api(ctx, '/api/v1/subaccount', { name: input.name.slice(0, 60), pixKey: key })
      const s = r.SubAccount ?? r.subAccount ?? r.subaccount ?? {}
      return { providerSubaccountId: s.pixKey ?? key, splitRef: s.pixKey ?? key, status: 'active', details: { pix_key_type: k.keyType }, raw: r }
    },
    async retrieve(ctx, sub) {
      const r = await api(ctx, subPath(sub))
      const s = r.SubAccount ?? r.subAccount ?? {}
      return {
        providerSubaccountId: sub.providerSubaccountId, splitRef: sub.splitRef, status: s.withdrawBlocked ? 'blocked' : 'active',
        statusDetail: s.withdrawBlocked ? 'A Woovi bloqueou os saques: a chave Pix não existe ou está numa conta restrita. Crie outra subconta com uma chave válida.' : null, raw: r,
      }
    },
    async balance(ctx, sub) {
      const r = await api(ctx, subPath(sub))
      return { available: Number((r.SubAccount ?? r.subAccount)?.balance ?? 0) }
    },
    withdraw: {
      fullBalanceOnly: true,
      feeMode: 'included',
      async create(ctx, sub) {
        const r = await api(ctx, `${subPath(sub)}/withdraw`, {})
        const t = r.transaction ?? {}
        return { providerPayoutId: t.correlationID ?? `wd-${Date.now()}`, status: WITHDRAW[t.status] ?? 'processing', raw: r }
      },
    },
  },

  async submitDisputeEvidence(ctx, id, evidence) {
    const documents = evidence.urls.map((url) => ({ url, description: evidence.text.slice(0, 500) || undefined }))
    if (!documents.length) throw new ProviderError('woovi', 'A Woovi pede pelo menos um documento (link público) na defesa.', false, 400, undefined, 'invalid_data')
    await api(ctx, `/api/v1/dispute/${encodeURIComponent(id)}/evidence`, { documents })
  },
}
