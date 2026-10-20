import { digits, findPixCode, http, ProviderError, type Customer, type PaymentStatus, type PayoutStatus, type ProviderAdapter, type ProviderContext, type ProviderPayment, type ProviderPayout, type ProviderSubaccount, type SubaccountPerson, type SubaccountStatus } from './types.js'

// Pagar.me API v5 (Stone). One base URL for both environments: sk_test_ keys run in the test environment.
// SuyPay creates one closed order per payment and keeps the charge id (ch_), which is what refunds, cancels and
// webhooks point to. Split and recipients only work on accounts with the Pagar.me acquirer (PSP).
const BASE = 'https://api.pagar.me/core/v5'

const STATUS: Record<string, PaymentStatus> = {
  pending: 'pending', underpaid: 'pending', processing: 'processing', paid: 'succeeded', overpaid: 'succeeded',
  failed: 'failed', canceled: 'canceled', chargedback: 'refunded',
}
const RECIPIENT: Record<string, SubaccountStatus> = {
  registration: 'pending', affiliation: 'pending', active: 'active', refused: 'refused', suspended: 'blocked', blocked: 'blocked', inactive: 'inactive',
}
const RECIPIENT_DETAIL: Record<string, string> = {
  registration: 'Falta o titular concluir o cadastro (prova de vida). Já pode vender, mas não sacar.',
  affiliation: 'Cadastro enviado. A Pagar.me está analisando; já pode vender, mas não sacar.',
  suspended: 'A Pagar.me suspendeu o recebedor: cadastro não concluído a tempo ou pendência na análise.',
}
const TRANSFER: Record<string, PayoutStatus> = { pending_transfer: 'pending', created: 'pending', pending: 'pending', processing: 'processing', transferred: 'paid', failed: 'failed', canceled: 'canceled' }
const INTERVAL = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' } as const

function api(ctx: ProviderContext, path: string, init: { method?: string; body?: unknown; idem?: string; vault?: boolean } = {}) {
  return http('pagarme', `${BASE}${path}`, {
    vault: init.vault ? ctx : undefined,
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: {
      Authorization: `Basic ${Buffer.from(`${ctx.credentials.secret_key}:`).toString('base64')}`,
      'Content-Type': 'application/json',
      ...(init.idem ? { 'Idempotency-Key': init.idem } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
}

const phoneOf = (p?: string | null) => {
  const d = digits(p).replace(/^55(?=\d{10,11}$)/, '')
  return d.length >= 10 ? { country_code: '55', area_code: d.slice(0, 2), number: d.slice(2) } : undefined
}

function customer(c: Customer) {
  const doc = digits(c.document)
  const a = c.address
  const mobile = phoneOf(c.phone)
  return {
    name: c.name.slice(0, 64), email: c.email ?? undefined,
    document: doc || undefined, document_type: doc ? (doc.length === 14 ? 'CNPJ' : 'CPF') : undefined,
    type: doc.length === 14 ? 'company' : 'individual',
    phones: mobile ? { mobile_phone: mobile } : undefined,
    address: a?.zip ? {
      line_1: [a.number, a.street, a.neighborhood].filter(Boolean).join(', ').slice(0, 256), line_2: a.complement || undefined,
      zip_code: digits(a.zip), city: a.city, state: a.state, country: 'BR',
    } : undefined,
  }
}

function normalize(ch: any): ProviderPayment {
  const tx = ch.last_transaction ?? {}
  const paid = !!ch.paid_at || Number(ch.paid_amount ?? 0) > 0
  let status = STATUS[ch.status] ?? 'pending'
  // a canceled charge that had been paid was refunded; one never paid was just canceled
  if (status === 'canceled' && paid) status = 'refunded'
  const refunded = paid ? Number(ch.canceled_amount ?? 0) : 0
  if (status === 'succeeded' && refunded > 0) status = refunded >= Number(ch.amount) ? 'refunded' : 'partially_refunded'
  const out: ProviderPayment = {
    providerPaymentId: ch.id, status, fee: null,
    paidAt: ch.paid_at ?? null, endToEndId: tx.end_to_end_id ?? null,
    amountRefunded: ch.status === 'chargedback' ? 0 : refunded,
    nextAction: { type: 'none' }, raw: ch,
  }
  if (status !== 'pending') return out
  if (ch.payment_method === 'pix' || tx.transaction_type === 'pix') {
    const qr = tx.qr_code ?? findPixCode(tx)
    if (qr) out.nextAction = { type: 'pix_qr', qr_code: qr, qr_code_base64: null, expires_at: tx.expires_at ?? null }
  } else if (ch.payment_method === 'boleto' || tx.transaction_type === 'boleto') {
    out.nextAction = { type: 'boleto', digitable_line: tx.line ?? null, barcode: tx.line ?? null, url: tx.url ?? tx.pdf ?? null, pdf: tx.pdf ?? null, due_date: tx.due_at ?? null }
  }
  return out
}

function transfer(t: any): ProviderPayout {
  return {
    providerPayoutId: String(t.id), status: TRANSFER[t.status] ?? 'processing', fee: t.fee ?? null,
    failureReason: t.bank_response ?? null, paidAt: t.status === 'transferred' ? t.funding_date ?? t.date_created ?? null : null, raw: t,
  }
}

const dmy = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : undefined)
const reais = (cents?: number | null) => (cents != null ? Math.round(cents / 100) : undefined)

function address(a: Customer['address']) {
  if (!a) return undefined
  return {
    street: a.street, complementary: a.complement || 'Sem complemento', street_number: a.number, neighborhood: a.neighborhood,
    city: a.city, state: a.state, zip_code: digits(a.zip), reference_point: 'Não informado',
  }
}

function person(p: SubaccountPerson, a: Customer['address']) {
  const phone = phoneOf(p.phone)
  return {
    name: p.name, email: p.email ?? undefined, document: digits(p.document), mother_name: p.motherName ?? undefined, birthdate: dmy(p.birthdate),
    monthly_income: reais(p.monthlyIncome), professional_occupation: p.occupation ?? undefined, address: address(a),
    phone_numbers: phone ? [{ ddd: phone.area_code, number: phone.number, type: 'mobile' }] : undefined,
  }
}

function recipient(r: any): ProviderSubaccount {
  const bank = r.default_bank_account
  return {
    providerSubaccountId: r.id, splitRef: r.id, status: RECIPIENT[r.status] ?? 'pending', statusDetail: RECIPIENT_DETAIL[r.status] ?? null,
    details: bank ? { bank_account: { bank: bank.bank, branch: bank.branch_number, account: `****${String(bank.account_number ?? '').slice(-3)}-${bank.account_check_digit ?? ''}`, holder: bank.holder_name } } : {},
    raw: r,
  }
}

const needRecipient = (ctx: ProviderContext, what: string) => {
  const id = ctx.credentials.recipient_id?.trim()
  if (!id) throw new ProviderError('pagarme', `Para ${what}, informe o ID do recebedor principal em Contas conectadas.`, false, 400, undefined, 'account_not_enabled')
  return id
}

export const pagarme: ProviderAdapter = {
  id: 'pagarme',
  name: 'Pagar.me',
  methods: ['pix', 'card', 'boleto'],
  credentialFields: [
    { key: 'secret_key', label: 'Chave secreta', secret: true, help: 'Na Pagar.me: Desenvolvimento › Chaves. Começa com sk_test_ (teste) ou sk_ (produção).' },
    { key: 'recipient_id', label: 'ID do recebedor principal', optional: true, help: 'Em Configurações › Recebedores (começa com re_, rp_ ou pp_). Necessário para saldo, saques, subcontas e split.' },
  ],
  defaultFees: { pix: { pct: 1.19, fixed: 0 }, card: { pct: 4.39, fixed: 0 }, boleto: { pct: 0, fixed: 349 } },
  capabilities: {
    partialRefund: true, maxInstallments: 12, vaultCard: { requires: ['document', 'email', 'address'] },
    disputesNote: 'O Pagar.me não avisa contestações em andamento pela API: a defesa é feita no painel dele. Quando um chargeback é perdido, a SuyPay registra a contestação e marca o pagamento como devolvido.',
    requires: { pix: ['document', 'email', 'phone'], card: ['document', 'email'], boleto: ['document', 'email', 'address'] },
  },
  split: { methods: ['pix', 'card', 'boleto'], maxParts: 20 },

  async verify(ctx) {
    await api(ctx, '/orders?page=1&size=1')
    if (ctx.credentials.recipient_id?.trim()) await api(ctx, `/recipients/${encodeURIComponent(ctx.credentials.recipient_id.trim())}`)
  },

  async balance(ctx) {
    const b = await api(ctx, `/recipients/${encodeURIComponent(needRecipient(ctx, 'ver o saldo'))}/balance`)
    return { available: Number(b.available_amount ?? 0), pending: Number(b.waiting_funds_amount ?? 0) }
  },

  // The transfer goes to the bank account registered for the main recipient; the TED fee comes out of the amount
  payouts: {
    destinations: ['account'],
    feeMode: 'included',
    idempotent: true,
    async create(ctx, input) {
      const t = await api(ctx, '/transfers', { body: { amount: input.amount, recipient_id: needRecipient(ctx, 'sacar'), metadata: { suypay_payout_id: input.reference } }, idem: input.idempotencyKey })
      return transfer(t)
    },
    async retrieve(ctx, id) { return transfer(await api(ctx, `/transfers/${encodeURIComponent(id)}`)) },
  },

  async create(ctx, input) {
    const payment: Record<string, unknown> = { payment_method: { pix: 'pix', card: 'credit_card', boleto: 'boleto' }[input.method] }
    if (input.method === 'pix') payment.pix = { expires_in: (input.expires_in_minutes ?? 60 * 24) * 60 }
    else if (input.method === 'boleto') payment.boleto = { due_at: new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10) + 'T23:59:59Z', instructions: (input.description ?? 'Pagar até o vencimento').slice(0, 256) }
    else {
      const card = input.card
      const v = !card?.token ? card?.vault : undefined
      if (!card?.token && !v) throw new ProviderError('pagarme', 'Falta o token do cartão (token_ gerado pela chave pública da Pagar.me).', false, 400, undefined, 'invalid_card')
      const a = input.customer.address
      payment.credit_card = {
        ...(v
          ? { card: {
              number: v.number, holder_name: v.holderName, exp_month: v.expMonth, exp_year: v.expYear, ...(v.cvc ? { cvv: v.cvc } : {}),
              billing_address: a?.zip ? { line_1: [a.number, a.street, a.neighborhood].filter(Boolean).join(', '), line_2: a.complement || undefined, zip_code: digits(a.zip), city: a.city, state: a.state, country: 'BR' } : undefined,
            } }
          : { card_token: card!.token }),
        // a recurrence must be 1x: the first charge with the buyer, the cycles without
        installments: card!.recurring ? 1 : card!.installments ?? 1, operation_type: 'auth_and_capture', statement_descriptor: undefined,
        ...(card!.recurring ? { recurrence_cycle: card!.initiator === 'merchant' ? 'subsequent' : 'first' } : {}),
      }
    }
    if (input.splits?.length) {
      const main = needRecipient(ctx, 'dividir pagamentos')
      const rest = input.amount - input.splits.reduce((s, p) => s + p.amount, 0)
      // The main recipient keeps the rest, pays the fees and answers for chargebacks; subaccounts get exactly their part
      payment.split = [
        { amount: rest, recipient_id: main, type: 'flat', options: { liable: true, charge_processing_fee: true, charge_remainder_fee: true } },
        ...input.splits.map((p) => ({ amount: p.amount, recipient_id: p.splitRef, type: 'flat', options: { liable: false, charge_processing_fee: false, charge_remainder_fee: false } })),
      ]
    }
    const order = await api(ctx, '/orders', {
      idem: input.idempotencyKey, vault: input.method === 'card' && !input.card?.token && !!input.card?.vault,
      body: {
        code: input.reference.slice(0, 52), closed: true, customer: customer(input.customer), ip: input.remoteIp,
        // the anti-fraud links attempts of the same visit (Pagar.me "SessionId")
        ...(input.device?.sessionId ? { session_id: input.device.sessionId } : {}),
        items: [{ amount: input.amount, description: (input.description || 'Pagamento').slice(0, 256), quantity: 1, code: 'suypay' }],
        payments: [payment],
        metadata: { ...input.metadata, suypay_payment_id: input.reference },
      },
    })
    const ch = order.charges?.[0]
    if (!ch) throw new ProviderError('pagarme', 'A Pagar.me não criou a cobrança do pedido.', false, 422, order)
    const tx = ch.last_transaction ?? {}
    if (input.method === 'card' && (ch.status === 'failed' || tx.status === 'not_authorized')) {
      const why = tx.acquirer_message || tx.gateway_response?.errors?.[0]?.message || 'Cartão recusado'
      const err = new ProviderError('pagarme', why, false, 402, undefined, /reproved|antifraud|risco|fraud/i.test(tx.antifraud_response?.status ?? '') ? 'fraud_suspected' : undefined)
      // the acquirer's wording varies ("Transação negada", "Não autorizada"): anything unrecognized is still a decline
      if (err.code === 'unknown') err.code = 'card_declined'
      throw err
    }
    return normalize(ch)
  },

  async retrieve(ctx, id) {
    return normalize(await api(ctx, `/charges/${encodeURIComponent(id)}`))
  },

  async refund(ctx, id, amount, method) {
    if (method === 'boleto') throw new ProviderError('pagarme', 'Boleto pago só volta com os dados bancários do cliente. Devolva pelo painel da Pagar.me.', false, 400, undefined, 'not_refundable')
    const ch = await api(ctx, `/charges/${encodeURIComponent(id)}`, { method: 'DELETE', body: { amount }, idem: `rf-${id}-${amount}-${Date.now()}` })
    const tx = ch.last_transaction ?? {}
    return { providerRefundId: tx.id ? `${id}:${tx.id}` : `${id}:refund:${amount}`, status: tx.status === 'refunded' || ch.status === 'canceled' ? 'succeeded' : 'pending' }
  },

  // DELETE without amount cancels a charge nobody paid yet (Pix QR, boleto)
  async cancel(ctx, id) {
    await api(ctx, `/charges/${encodeURIComponent(id)}`, { method: 'DELETE', body: {} })
  },

  // The notification URL carries SuyPay's token (checked before this runs); the state is always read back from the API
  async parseWebhook(ctx, wh) {
    const body = JSON.parse(wh.body || '{}')
    const type = String(body.type ?? '')
    const data = body.data ?? {}
    if (type.startsWith('recipient.') && data.id) return { providerPaymentId: '', subaccount: { providerSubaccountId: data.id }, raw: body }
    const chargeId = type.startsWith('charge.') ? data.id : type.startsWith('order.') ? data.charges?.[0]?.id : null
    if (!chargeId) return null
    const p = await this.retrieve(ctx, chargeId)
    // Pagar.me says nothing while a chargeback is in progress; when lost, the charge turns "chargedback"
    const lost = (p.raw as any)?.status === 'chargedback'
    return {
      providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, endToEndId: p.endToEndId, amountRefunded: lost ? undefined : p.amountRefunded, raw: body,
      ...(lost ? { dispute: { providerDisputeId: `cb:${chargeId}`, kind: 'chargeback' as const, status: 'lost' as const, amount: (p.raw as any)?.amount ?? null, reason: null, dueAt: null } } : {}),
    }
  },

  // Recipients: each seller gets its own bank account and goes through Pagar.me's KYC (prova de vida)
  subaccounts: {
    receives: 'bank_account',
    requires: {
      individual: ['email', 'phone', 'birthdate', 'mother_name', 'occupation', 'monthly_income', 'address', 'bank_account'],
      company: ['email', 'phone', 'trading_name', 'company_type', 'founding_date', 'annual_revenue', 'address', 'bank_account', 'partner'],
    },
    async create(ctx, input) {
      const company = input.type === 'company'
      const register = company
        ? {
          type: 'corporation', email: input.email, document: digits(input.document), company_name: input.company?.tradingName ?? input.name,
          trading_name: input.name, annual_revenue: reais(input.company?.annualRevenue), corporation_type: input.company?.companyType ?? undefined,
          founding_date: input.company?.foundingDate ?? undefined, main_address: address(input.address),
          phone_numbers: person(input, null).phone_numbers,
          managing_partners: input.partner ? [{ ...person(input.partner, input.address), type: 'individual', self_declared_legal_representative: true }] : undefined,
        }
        : { ...person(input, input.address), type: 'individual' }
      const b = input.bankAccount!
      const r = await api(ctx, '/recipients', {
        idem: input.reference,
        body: {
          code: input.reference, register_information: register,
          default_bank_account: {
            holder_name: b.holderName.slice(0, 30), holder_type: company ? 'company' : 'individual', holder_document: digits(b.holderDocument),
            bank: b.bank, branch_number: b.branch, branch_check_digit: b.branchDigit || undefined, account_number: b.account, account_check_digit: b.accountDigit, type: b.type,
          },
          transfer_settings: input.transferInterval
            ? { transfer_enabled: true, transfer_interval: INTERVAL[input.transferInterval], transfer_day: input.transferInterval === 'daily' ? 0 : input.transferInterval === 'weekly' ? 1 : 5 }
            : { transfer_enabled: false, transfer_interval: 'Daily', transfer_day: 0 },
          metadata: { suypay_subaccount_id: input.reference },
        },
      })
      return recipient(r)
    },
    async retrieve(ctx, sub) { return recipient(await api(ctx, `/recipients/${encodeURIComponent(sub.providerSubaccountId)}`)) },
    async onboardingLink(ctx, sub) {
      const r = await api(ctx, `/recipients/${encodeURIComponent(sub.providerSubaccountId)}/kyc_link`, { body: {} })
      return { url: /^https?:\/\//.test(r.url) ? r.url : `https://${r.url}`, expiresAt: r.expires_at ?? null, qrCodeBase64: r.base64_qrcode ?? null }
    },
    async balance(ctx, sub) {
      const b = await api(ctx, `/recipients/${encodeURIComponent(sub.providerSubaccountId)}/balance`)
      return { available: Number(b.available_amount ?? 0), pending: Number(b.waiting_funds_amount ?? 0) }
    },
    withdraw: {
      feeMode: 'included',
      async create(ctx, sub, input) {
        return transfer(await api(ctx, '/transfers', { body: { amount: input.amount, recipient_id: sub.providerSubaccountId, metadata: { suypay_payout_id: input.reference } }, idem: input.idempotencyKey }))
      },
      async retrieve(ctx, _sub, id) { return transfer(await api(ctx, `/transfers/${encodeURIComponent(id)}`)) },
    },
  },
}
