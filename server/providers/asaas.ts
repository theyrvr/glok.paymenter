import { safeEqual } from '../lib/crypto.js'
import { digits, http, ProviderError, toCents, toReais, type AuthorizationStatus, type Customer, type DisputeStatus, type PaymentStatus, type PayoutStatus, type PixKeyType, type ProviderAdapter, type ProviderAuthorization, type ProviderContext, type ProviderEvent, type ProviderPayment, type ProviderPayout, type SubaccountRef, type SubaccountStatus } from './types.js'

const base = (env: string) => (env === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3')

const STATUS: Record<string, PaymentStatus> = {
  PENDING: 'pending', AWAITING_RISK_ANALYSIS: 'processing', CONFIRMED: 'succeeded', RECEIVED: 'succeeded',
  RECEIVED_IN_CASH: 'succeeded', OVERDUE: 'pending', REFUND_REQUESTED: 'processing', REFUND_IN_PROGRESS: 'processing',
  REFUNDED: 'refunded', CHARGEBACK_REQUESTED: 'processing', CHARGEBACK_DISPUTE: 'processing', AWAITING_CHARGEBACK_REVERSAL: 'processing',
  DUNNING_REQUESTED: 'pending', DUNNING_RECEIVED: 'succeeded', DELETED: 'canceled',
}

function api(ctx: ProviderContext, path: string, init: RequestInit & { vault?: ProviderContext } = {}) {
  return http('asaas', `${base(ctx.environment)}${path}`, {
    ...init,
    headers: { access_token: ctx.credentials.api_key, 'Content-Type': 'application/json', 'User-Agent': 'suypay-pop', ...init.headers },
  })
}

// A subaccount answers its own status and balance with its own key, which Asaas shows only once, at creation
const asSub = (ctx: ProviderContext, sub: SubaccountRef): ProviderContext => {
  if (!sub.credentials.api_key) throw new ProviderError('asaas', 'A chave dessa subconta não foi guardada. Consulte-a pelo painel do Asaas.', false, 400, undefined, 'invalid_credentials')
  return { ...ctx, credentials: { api_key: sub.credentials.api_key } }
}

const ACCOUNT_STATUS: Record<string, SubaccountStatus> = { APPROVED: 'active', PENDING: 'pending', AWAITING_APPROVAL: 'pending', REJECTED: 'refused' }
const ACCOUNT_DETAIL: Record<string, string> = {
  PENDING: 'Faltam dados ou documentos do titular. Gere o link de cadastro e envie a ele.',
  AWAITING_APPROVAL: 'Documentos enviados. O Asaas está analisando o cadastro.',
  REJECTED: 'O Asaas recusou o cadastro. Veja o motivo no painel da subconta.',
}

const AUTH_STATUS: Record<string, AuthorizationStatus> = { CREATED: 'pending', ACTIVE: 'active', CANCELLED: 'canceled', REFUSED: 'refused', EXPIRED: 'expired' }

// Asaas keeps the chargeback inside the payment: CHARGEBACK_REQUESTED → CHARGEBACK_DISPUTE → AWAITING_CHARGEBACK_REVERSAL (won) or REFUNDED (lost)
const DISPUTE_STATUS: Record<string, DisputeStatus> = { CHARGEBACK_REQUESTED: 'open', CHARGEBACK_DISPUTE: 'under_review', AWAITING_CHARGEBACK_REVERSAL: 'won' }

/** Asaas wants its own customer id; look it up by CPF/CNPJ or create it. */
async function customerId(ctx: ProviderContext, c: Customer) {
  const doc = digits(c.document)
  if (!doc) throw new ProviderError('asaas', 'O Asaas precisa do CPF ou CNPJ do cliente.', false, 400, undefined, 'missing_document')
  const found = await api(ctx, `/customers?cpfCnpj=${doc}&limit=1`)
  if (found.data?.[0]) return found.data[0].id as string
  const created = await api(ctx, '/customers', {
    method: 'POST',
    body: JSON.stringify({
      name: c.name, cpfCnpj: doc, email: c.email, mobilePhone: digits(c.phone) || undefined,
      postalCode: digits(c.address?.zip) || undefined, addressNumber: c.address?.number,
    }),
  })
  return created.id as string
}

function authorization(a: any): ProviderAuthorization {
  return { providerAuthorizationId: a.id, status: AUTH_STATUS[a.status] ?? 'pending', qrCode: a.payload ?? null, qrCodeBase64: a.encodedImage ?? null, raw: a }
}

const TRANSFER: Record<string, PayoutStatus> = { PENDING: 'pending', BLOCKED: 'pending', BANK_PROCESSING: 'processing', DONE: 'paid', FAILED: 'failed', CANCELLED: 'canceled' }
const KEY_TYPE: Record<PixKeyType, string> = { cpf: 'CPF', cnpj: 'CNPJ', email: 'EMAIL', phone: 'PHONE', random: 'EVP' }

function transfer(t: any): ProviderPayout {
  return {
    providerPayoutId: t.id, status: TRANSFER[t.status] ?? 'processing',
    fee: t.transferFee != null ? toCents(t.transferFee) : null, failureReason: t.failReason ?? null,
    paidAt: t.status === 'DONE' ? t.effectiveDate ?? null : null, endToEndId: t.endToEndIdentifier ?? null, raw: t,
  }
}

const FREQ = { weekly: 'WEEKLY', monthly: 'MONTHLY', quarterly: 'QUARTERLY', semiannually: 'SEMIANNUALLY', annually: 'ANNUALLY' } as const

async function enrich(ctx: ProviderContext, p: any, dueDate?: string): Promise<ProviderPayment> {
  let status = STATUS[p.status] ?? 'pending'
  if (status === 'succeeded' && p.refunds?.length) status = 'partially_refunded'
  const out: ProviderPayment = {
    providerPaymentId: p.id,
    status,
    fee: p.netValue != null ? toCents(p.value) - toCents(p.netValue) : null,
    paidAt: p.confirmedDate ?? p.paymentDate ?? null,
    nextAction: { type: 'none' },
    // Asaas lists refunds without an id: only the confirmed total counts. A lost chargeback is REFUNDED too, with no refunds.
    amountRefunded: Array.isArray(p.refunds) && p.refunds.length
      ? p.refunds.filter((r: any) => r.status === 'DONE').reduce((s: number, r: any) => s + toCents(r.value), 0)
      : p.status === 'REFUNDED' && !p.chargeback ? toCents(p.value) : 0,
    checkoutUrl: p.invoiceUrl ?? null,
    raw: p,
  }
  if (p.pixTransaction?.endToEndIdentifier) out.endToEndId = p.pixTransaction.endToEndIdentifier
  if (status !== 'pending') return out
  if (p.billingType === 'PIX' && !p.pixAutomaticAuthorizationId) {
    const qr = await api(ctx, `/payments/${p.id}/pixQrCode`)
    out.nextAction = { type: 'pix_qr', qr_code: qr.payload, qr_code_base64: qr.encodedImage, expires_at: qr.expirationDate, ...(dueDate ? { due_date: dueDate } : {}) }
  } else if (p.billingType === 'BOLETO') {
    const f = await api(ctx, `/payments/${p.id}/identificationField`).catch(() => null)
    out.nextAction = { type: 'boleto', barcode: f?.barCode, digitable_line: f?.identificationField, url: p.bankSlipUrl, due_date: p.dueDate }
  }
  return out
}

export const asaas: ProviderAdapter = {
  id: 'asaas',
  name: 'Asaas',
  methods: ['pix', 'card', 'boleto'],
  credentialFields: [
    { key: 'api_key', label: 'Chave de API', secret: true, help: 'No Asaas: Integrações › Chave de API.' },
    { key: 'webhook_token', label: 'Token dos avisos', secret: true, optional: true, help: 'O mesmo token que você escolher ao criar o webhook no Asaas.' },
  ],
  defaultFees: { pix: { pct: 0, fixed: 199 }, card: { pct: 2.99, fixed: 49 }, boleto: { pct: 0, fixed: 199 } },
  capabilities: {
    pixAutomatic: true, pixDueDate: true, disputes: true, partialRefund: true, hostedCheckout: true, maxInstallments: 21, requires: { pix: ['document'], card: ['document'], boleto: ['document'] },
    // Asaas rejects charge creation below R$ 5,00 (500 cents) for Pix, card and boleto, and installments below R$ 5,00 each.
    minimumAmount: { pix: 500, card: 500, boleto: 500 }, minimumInstallment: 500,
    vaultCard: { cvcRequired: true, requires: ['document', 'email', 'phone', 'address'] },
  },

  async verify(ctx) {
    await api(ctx, '/myAccount')
  },

  async balance(ctx) {
    const r = await api(ctx, '/finance/balance')
    return { available: toCents(r.balance ?? 0) }
  },

  // Transfers can need an extra approval in the Asaas account (token by SMS/app or the withdrawal webhook):
  // they then stay pending until someone approves them there.
  payouts: {
    destinations: ['pix_key'],
    feeMode: 'added',
    async create(ctx, input) {
      if (input.destination.type !== 'pix_key') throw new ProviderError('asaas', 'O Asaas envia para uma chave Pix.', false, 400, undefined, 'invalid_data')
      const d = input.destination
      const t = await api(ctx, '/transfers', {
        method: 'POST',
        body: JSON.stringify({
          value: Number(toReais(input.amount)), operationType: 'PIX',
          pixAddressKey: ['cpf', 'cnpj', 'phone'].includes(d.keyType) ? digits(d.key).replace(/^55(?=\d{10,11}$)/, '') : d.key,
          pixAddressKeyType: KEY_TYPE[d.keyType], description: input.description?.slice(0, 140) || undefined, externalReference: input.reference,
        }),
      })
      return transfer(t)
    },
    async retrieve(ctx, id) { return transfer(await api(ctx, `/transfers/${encodeURIComponent(id)}`)) },
  },

  async fetchFees(ctx) {
    const response = await api(ctx, '/myAccount/fees/')
    const payment = response.payment ?? {}
    const fees: Partial<Record<'pix' | 'card' | 'boleto', { pct: number; fixed: number; min?: number; max?: number; installments?: Record<string, { pct: number; fixed: number }> }>> = {}
    const notes: string[] = []
    const amount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? toCents(value) : null
    const rate = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
    const active = (date: unknown) => typeof date === 'string' && new Date(date.replace(' ', 'T')).getTime() > Date.now()
    const pix = payment.pix
    if (pix) {
      if (active(pix.discountExpiration) && amount(pix.fixedFeeValueWithDiscount) != null) notes.push('O desconto do Pix é temporário. Busque as taxas novamente depois do vencimento no Asaas.')
      const fixed = active(pix.discountExpiration) ? amount(pix.fixedFeeValueWithDiscount) ?? amount(pix.fixedFeeValue) : amount(pix.fixedFeeValue)
      const pct = rate(pix.percentageFee)
      if (fixed != null || pct != null) {
        fees.pix = { pct: pct ?? 0, fixed: fixed ?? 0 }
        const min = amount(pix.minimumFeeValue), max = amount(pix.maximumFeeValue)
        if (pct != null && min != null) fees.pix.min = min
        if (pct != null && max != null) fees.pix.max = max
      }
      if (Number(pix.monthlyCreditsWithoutFee) > 0) notes.push('O Pix inclui uma franquia mensal gratuita; a estimativa não desconta essa franquia.')
    }
    const card = payment.creditCard
    if (card) {
      const pct = active(card.discountExpiration) ? rate(card.discountOneInstallmentPercentage) ?? rate(card.oneInstallmentPercentage) : rate(card.oneInstallmentPercentage)
      const fixed = amount(card.operationValue)
      if (pct != null) {
        if (active(card.discountExpiration)) notes.push('O desconto do cartão é temporário. Busque as taxas novamente depois do vencimento no Asaas.')
        const installments: Record<string, { pct: number; fixed: number }> = {}
        for (const [from, to, key, discountKey] of [[2, 6, 'upToSixInstallmentsPercentage', 'discountUpToSixInstallmentsPercentage'], [7, 12, 'upToTwelveInstallmentsPercentage', 'discountUpToTwelveInstallmentsPercentage'], [13, 21, 'upToTwentyOneInstallmentsPercentage', 'discountUpToTwentyOneInstallmentsPercentage']] as const) {
          const tier = active(card.discountExpiration) ? rate(card[discountKey]) ?? rate(card[key]) : rate(card[key])
          if (tier != null) for (let count = from; count <= to; count++) installments[count] = { pct: tier, fixed: fixed ?? 0 }
        }
        fees.card = { pct, fixed: fixed ?? 0, ...(Object.keys(installments).length ? { installments } : {}) }
        if (Object.keys(installments).length < 20) notes.push('A API não informou todas as faixas de parcelamento. As parcelas sem taxa própria usam a taxa de 1x até você preenchê-las.')
      }
    }
    const boleto = payment.bankSlip
    if (boleto) {
      if (active(boleto.expirationDate) && amount(boleto.discountValue) != null) notes.push('O desconto do boleto é temporário. Busque as taxas novamente depois do vencimento no Asaas.')
      const fixed = active(boleto.expirationDate) ? amount(boleto.discountValue) ?? amount(boleto.defaultValue) : amount(boleto.defaultValue)
      if (fixed != null) fees.boleto = { pct: 0, fixed }
    }
    if (!Object.keys(fees).length) throw new ProviderError('asaas', 'A API não retornou taxas de cobrança utilizáveis.', false, 422)
    return { fees, notes }
  },

  async create(ctx, input) {
    const customer = { id: await customerId(ctx, input.customer) }
    const due = input.pix_due_date ?? new Date(Date.now() + (input.method === 'boleto' ? 3 * 86400_000 : 86400_000)).toISOString().slice(0, 10)
    const body: Record<string, unknown> = {
      customer: customer.id,
      billingType: { pix: 'PIX', boleto: 'BOLETO', card: 'CREDIT_CARD' }[input.method],
      value: Number(toReais(input.amount)),
      dueDate: due,
      description: input.description ?? undefined,
      externalReference: input.reference,
    }
    const vault = input.method === 'card' && !input.card?.saved && input.card?.vault
    if (input.method === 'card') {
      const card = input.card
      if (vault) {
        // a vault card the first time on this account: the holder data has to match what the bank has
        const c = input.customer
        body.creditCard = { holderName: vault.holderName, number: vault.number, expiryMonth: vault.expMonth, expiryYear: vault.expYear, ccv: vault.cvc }
        body.creditCardHolderInfo = {
          name: c.name, email: c.email, cpfCnpj: digits(c.document), postalCode: digits(c.address?.zip), addressNumber: c.address?.number,
          addressComplement: c.address?.complement || undefined, phone: digits(c.phone), mobilePhone: digits(c.phone),
        }
      } else if (card?.saved || card?.token) body.creditCardToken = card.saved ?? card.token
      else throw new ProviderError('asaas', 'Falta o token do cartão.', false, 400, undefined, 'invalid_card')
      body.remoteIp = input.remoteIp ?? '127.0.0.1'
      if (!card?.recurring && (card?.installments ?? 1) > 1) {
        body.installmentCount = card!.installments
        body.totalValue = body.value
        delete body.value
      }
    }
    // Asaas divides the net value: the fixed parts must fit after its fee, which SuyPay checked before calling
    // (in installments the part is of the whole sale: totalFixedValue)
    if (input.splits?.length) body.split = input.splits.map((p) => ({ walletId: p.splitRef, [body.installmentCount ? 'totalFixedValue' : 'fixedValue']: Number(toReais(p.amount)) }))
    const p = await api(ctx, '/payments', { method: 'POST', body: JSON.stringify(body), ...(vault ? { vault: ctx } : {}) })
    // after an approved card, Asaas may hand back creditCardToken: later charges of this card go without the CVC
    return { ...(await enrich(ctx, p, input.pix_due_date)), savedCard: input.method === 'card' ? p.creditCard?.creditCardToken ?? null : null }
  },

  async retrieve(ctx, id) {
    return enrich(ctx, await api(ctx, `/payments/${id}`))
  },

  async simulatePayment(ctx, id) {
    if (ctx.environment !== 'sandbox') throw new ProviderError('asaas', 'Simulação disponível apenas no sandbox.', false, 400)
    await api(ctx, `/sandbox/payment/${encodeURIComponent(id)}/confirm`, { method: 'POST' })
  },

  async refund(ctx, id, amount, method) {
    if (method === 'boleto') throw new ProviderError('asaas', 'Boleto pago não volta pela API do Asaas.', false, 400, undefined, 'not_refundable')
    const p = await api(ctx, `/payments/${id}/refund`, { method: 'POST', body: JSON.stringify({ value: Number(toReais(amount)) }) })
    return { providerRefundId: p.refunds?.at(-1)?.id ?? `${id}:refund`, status: p.status === 'REFUNDED' ? 'succeeded' : 'pending' }
  },

  // Asaas "removes" an unpaid charge; it then shows up as DELETED
  async cancel(ctx, id) {
    await api(ctx, `/payments/${id}`, { method: 'DELETE' })
  },

  async parseWebhook(ctx, wh) {
    if (ctx.credentials.webhook_token && !safeEqual(wh.headers['asaas-access-token'] ?? '', ctx.credentials.webhook_token)) {
      throw new ProviderError('asaas', 'invalid asaas-access-token', false, 401)
    }
    const body = JSON.parse(wh.body || '{}')
    const event = String(body.event ?? '')
    if (event === 'PIX_AUTOMATIC_RECURRING_ELIGIBILITY_UPDATED') {
      // Eligibility has no resource to re-fetch. Only trust it when Asaas's webhook token was verified above.
      if (!ctx.credentials.webhook_token) return null
      const status = body.eligibility?.status
      if (status === 'ELIGIBLE' || status === 'INELIGIBLE') return { providerPaymentId: '', accountPixAutomaticStatus: status === 'ELIGIBLE' ? 'available' : 'unavailable', raw: body }
      return null
    }
    if (event.startsWith('PIX_AUTOMATIC_RECURRING_AUTHORIZATION_') && body.authorization?.id) {
      const a = await this.pixAutomatic!.retrieveAuthorization(ctx, body.authorization.id)
      return { providerPaymentId: '', authorization: a, raw: body }
    }
    if (event.startsWith('TRANSFER_') && body.transfer?.id) {
      // only transfers SuyPay asked for are matched later; the state is read back from the API either way
      return { providerPaymentId: '', payout: await this.payouts!.retrieve(ctx, body.transfer.id), raw: body }
    }
    if (!body.payment?.id || !event.startsWith('PAYMENT_')) return null
    const p = await this.retrieve(ctx, body.payment.id)
    const out: ProviderEvent = { providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, endToEndId: p.endToEndId, amountRefunded: p.amountRefunded, raw: body }
    if (event === 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED') out.status = 'failed'
    const raw = p.raw as any
    const ds = DISPUTE_STATUS[raw.status] ?? (event === 'PAYMENT_REFUNDED' && raw.chargeback ? 'lost' : undefined)
    if (ds) {
      out.dispute = {
        providerDisputeId: `cb:${raw.id}`, kind: 'chargeback', status: ds, amount: toCents(raw.value),
        reason: raw.chargeback?.reason ?? null, dueAt: null,
      }
      // a chargeback in progress is still money received until it is lost
      if (ds !== 'lost') out.status = 'succeeded'
    }
    return out
  },

  // a walletId of any Asaas account receives a part, not only subaccounts: the developer's own, for an app's fee
  split: { methods: ['pix', 'card', 'boleto'], maxParts: 10, external: { label: 'walletId da sua conta Asaas', hint: 'No Asaas: Integrações › Chave da API, campo “Wallet ID” (ou GET /v3/wallets).', pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i } },

  // Subcontas: each one is a full Asaas account (own login, own balance, own withdrawals in the Asaas app).
  // Only CNPJ parent accounts can create them.
  subaccounts: {
    receives: 'provider_account',
    requires: {
      individual: ['email', 'phone', 'birthdate', 'monthly_income', 'address'],
      company: ['email', 'phone', 'company_type', 'monthly_income', 'address'],
    },
    async create(ctx, input) {
      const a = input.address
      const r = await api(ctx, '/accounts', {
        method: 'POST',
        body: JSON.stringify({
          name: input.name, email: input.email, cpfCnpj: digits(input.document), birthDate: input.type === 'individual' ? input.birthdate : undefined,
          companyType: input.type === 'company' ? input.company?.companyType : undefined, mobilePhone: digits(input.phone).replace(/^55(?=\d{10,11}$)/, ''),
          incomeValue: input.monthlyIncome != null ? Number(toReais(input.monthlyIncome)) : undefined,
          address: a?.street, addressNumber: a?.number, complement: a?.complement || undefined, province: a?.neighborhood, postalCode: digits(a?.zip),
        }),
      })
      const key = r.apiKey ?? r.accessToken?.apiKey
      return {
        providerSubaccountId: r.id, splitRef: r.walletId, status: 'pending', statusDetail: ACCOUNT_DETAIL.PENDING,
        credentials: key ? { api_key: key } : undefined,
        details: { wallet_id: r.walletId, login_email: r.loginEmail ?? r.email, account_number: r.accountNumber ? `${r.accountNumber.agency} / ${r.accountNumber.account}-${r.accountNumber.accountDigit}` : null },
        raw: { ...r, apiKey: undefined, accessToken: undefined },
      }
    },
    async retrieve(ctx, sub) {
      const s = await api(asSub(ctx, sub), '/myAccount/status/')
      return { providerSubaccountId: sub.providerSubaccountId, splitRef: sub.splitRef, status: ACCOUNT_STATUS[s.general] ?? 'pending', statusDetail: ACCOUNT_DETAIL[s.general] ?? null, raw: s }
    },
    // Asaas hands one onboarding link per document group; the first pending one is where the owner starts
    async onboardingLink(ctx, sub) {
      const r = await api(asSub(ctx, sub), '/myAccount/documents')
      const url = (r.data ?? []).find((d: any) => d.onboardingUrl && d.status !== 'APPROVED')?.onboardingUrl ?? (r.data ?? []).find((d: any) => d.onboardingUrl)?.onboardingUrl
      if (!url) throw new ProviderError('asaas', 'O Asaas não pediu documentos por link para essa subconta agora.', false, 404, undefined, 'not_found')
      return { url }
    },
    async balance(ctx, sub) {
      const r = await api(asSub(ctx, sub), '/finance/balance')
      return { available: toCents(r.balance ?? 0) }
    },
  },

  pixAutomatic: {
    async createAuthorization(ctx, input) {
      const a = await api(ctx, '/pix/automatic/authorizations', {
        method: 'POST',
        body: JSON.stringify({
          customerId: await customerId(ctx, input.customer),
          frequency: FREQ[input.frequency],
          contractId: input.reference.slice(-35),
          startDate: input.startDate,
          finishDate: input.endDate ?? undefined,
          value: input.amount != null ? Number(toReais(input.amount)) : undefined,
          description: input.description ?? undefined,
          retryPolicy: input.retry ? 'ALLOW_THREE_IN_SEVEN_DAYS' : 'NOT_ALLOWED',
          // SuyPay creates each cycle, so the dashboard can show and route them like any other charge
          paymentCreationMode: 'MANUAL',
          immediateQrCode: { expirationSeconds: 86400, originalValue: Number(toReais(input.firstAmount)), description: input.description ?? undefined },
        }),
      })
      return authorization(a)
    },
    async retrieveAuthorization(ctx, id) {
      return authorization(await api(ctx, `/pix/automatic/authorizations/${id}`))
    },
    async cancelAuthorization(ctx, id) {
      await api(ctx, `/pix/automatic/authorizations/${id}`, { method: 'DELETE' })
    },
    async chargeCycle(ctx, authorizationId, input) {
      const p = await api(ctx, '/payments', {
        method: 'POST',
        body: JSON.stringify({
          customer: await customerId(ctx, input.customer), billingType: 'PIX', value: Number(toReais(input.amount)), dueDate: input.dueDate,
          description: input.description ?? undefined, externalReference: input.reference, pixAutomaticAuthorizationId: authorizationId,
        }),
      })
      return enrich(ctx, p)
    },
  },
}
