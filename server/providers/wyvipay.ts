import { bareBase64, digits, http, pixPhone, ProviderError, verifyTimestampedHmac, type PaymentStatus, type PayoutStatus, type PixKeyType, type ProviderAdapter, type ProviderContext, type ProviderPayment, type ProviderPayout, type RefundStatus } from './types.js'

// Wyvi Pay: Pix (rota White) and hosted card checkout, refunds, Pix transfers. One host for both environments:
// the key decides it (wy_test_ never reaches the Pix network). Every value is an integer in cents.
const BASE = 'https://api.wyvipay.com.br/api/v1'

const STATUS: Record<string, PaymentStatus> = { pendente: 'pending', concluida: 'succeeded', cancelada: 'canceled', falhou: 'canceled', estornada: 'refunded' }
const PAYOUT: Record<string, PayoutStatus> = { pendente: 'processing', concluida: 'paid', falhou: 'failed', cancelada: 'canceled' }
const REFUND: Record<string, RefundStatus> = { EM_PROCESSAMENTO: 'pending', DEVOLVIDO: 'succeeded', NAO_REALIZADO: 'failed' }
const KEY_TYPE: Record<PixKeyType, string> = { cpf: 'CPF', cnpj: 'CNPJ', email: 'EMAIL', phone: 'TELEFONE', random: 'ALEATORIA' }

function keyMatchesEnvironment(ctx: ProviderContext) {
  const key = ctx.credentials.api_key ?? ''
  const wanted = ctx.environment === 'production' ? 'wy_live_' : 'wy_test_'
  if (!key.startsWith(wanted)) {
    throw new ProviderError('wyvipay', `Use uma chave ${wanted}… ${ctx.environment === 'production' ? 'no modo real' : 'no modo de teste'}.`, false, 401, undefined, 'invalid_credentials')
  }
}

function api(ctx: ProviderContext, path: string, init: { method?: string; body?: unknown; idempotencyKey?: string } = {}) {
  keyMatchesEnvironment(ctx)
  return http('wyvipay', `${BASE}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: {
      Authorization: `Bearer ${ctx.credentials.api_key}`, 'Content-Type': 'application/json',
      ...(init.idempotencyKey ? { 'Idempotency-Key': init.idempotencyKey.slice(0, 120) } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
}

function charge(r: any): ProviderPayment {
  if (!r?.txid || !r.situacao) throw new ProviderError('wyvipay', 'Resposta incompleta da Wyvi Pay.', true, 502, undefined, 'provider_unavailable')
  const status = STATUS[r.situacao] ?? 'pending'
  const card = r.meio === 'cartao' || !!r.checkout_url
  return {
    providerPaymentId: r.txid,
    status,
    fee: r.taxa_centavos ?? r.taxa ?? null,
    paidAt: r.pago_em ?? null,
    endToEndId: r.end_to_end ?? r.e2e ?? null,
    nextAction: status !== 'pending' ? { type: 'none' }
      : card && r.checkout_url ? { type: 'redirect', url: r.checkout_url }
        : r.copia_e_cola ? { type: 'pix_qr', qr_code: r.copia_e_cola, qr_code_base64: bareBase64(r.qrcode), expires_at: r.expira_em ?? null }
          : { type: 'none' },
    raw: r,
  }
}

function payout(r: any): ProviderPayout {
  if (!r?.txid) throw new ProviderError('wyvipay', 'Resposta incompleta da Wyvi Pay.', true, 502, undefined, 'provider_unavailable')
  return {
    providerPayoutId: r.txid,
    status: PAYOUT[r.situacao] ?? 'processing',
    fee: r.taxa_centavos ?? null,
    failureReason: r.ultimo_erro?.mensagem ?? r.ultimo_erro?.motivo ?? (typeof r.ultimo_erro === 'string' ? r.ultimo_erro : null),
    paidAt: r.concluido_em ?? null,
    raw: r,
  }
}

export const wyvipay: ProviderAdapter = {
  id: 'wyvipay',
  name: 'Wyvi Pay',
  methods: ['pix', 'card'],
  credentialFields: [
    { key: 'api_key', label: 'Chave de API', secret: true, help: 'No painel da Wyvi Pay: Chaves de API. Use wy_test_… no modo de teste e wy_live_… no modo real. Para saques, a chave precisa do escopo transferencia:criar.' },
    { key: 'webhook_secret', label: 'Segredo do webhook (whsec_…)', secret: true, optional: true, help: 'Mostrado uma única vez quando você cria o destino do webhook. Com ele conferimos a assinatura de cada aviso.' },
  ],
  defaultFees: { pix: { pct: 1.19, fixed: 30 }, card: { pct: 7, fixed: 299 } },
  capabilities: { publicCardCheckout: true, partialRefund: true, hostedCheckout: true, requires: { card: ['document'] } },

  async verify(ctx) { await api(ctx, '/saldo') },

  async balance(ctx) {
    const r = await api(ctx, '/saldo')
    return { available: Number(r.gastavel_centavos ?? r.disponivel_centavos ?? 0), pending: r.pendente_centavos ?? null, blocked: r.bloqueado_centavos ?? null }
  },

  async create(ctx, input) {
    if (input.method === 'boleto') throw new ProviderError('wyvipay', 'A Wyvi Pay não emite boleto.', false, 400, undefined, 'invalid_data')
    if (input.method === 'card' && ctx.environment !== 'production') throw new ProviderError('wyvipay', 'A Wyvi Pay não tem cartão no ambiente de teste. Use a chave de produção com um valor baixo.', false, 400, undefined, 'account_not_enabled')
    const doc = digits(input.customer.document)
    const r = await api(ctx, '/cobrancas', {
      idempotencyKey: input.idempotencyKey,
      body: {
        valor_centavos: input.amount,
        ...(input.method === 'card' ? { meio: 'cartao', url_sucesso: input.returnUrl.startsWith('https://') ? input.returnUrl : undefined } : {}),
        descricao: input.description?.slice(0, 140) || undefined,
        referencia: input.reference,
        expiracao_segundos: Math.min(Math.max((input.expires_in_minutes ?? 60) * 60, 60), 2_592_000),
        pagador: { nome: input.customer.name.slice(0, 80), ...(doc.length === 11 ? { cpf: doc } : doc.length === 14 ? { cnpj: doc } : {}) },
        ...(input.customer.email ? { customer: { nome: input.customer.name.slice(0, 80), email: input.customer.email } } : {}),
      },
    })
    return charge(r)
  },

  async retrieve(ctx, id) {
    const r = await api(ctx, `/cobrancas/${encodeURIComponent(id)}`)
    const p = charge(r)
    // A Pix refunded outside Glok arrives as "estornada" with no refund list: the whole amount went back
    if (r.situacao === 'estornada' && r.valor_centavos != null) p.amountRefunded = Number(r.valor_centavos)
    return p
  },

  async refund(ctx, id, amount, method) {
    if (method === 'card') throw new ProviderError('wyvipay', 'A Wyvi Pay não estorna cartão pela API. Fale com o suporte da Wyvi Pay.', false, 400, undefined, 'not_refundable')
    const r = await api(ctx, '/reembolsos', { idempotencyKey: `${id}:refund:${amount}:${Date.now()}`, body: { txid: id, valor_centavos: amount } })
    return { providerRefundId: r.id ?? r.devolucao_id ?? `${id}:refund`, status: REFUND[r.status] ?? 'pending' }
  },

  async cancel(ctx, id) {
    try {
      await api(ctx, `/cobrancas/${encodeURIComponent(id)}`, { method: 'DELETE' })
    } catch (e) {
      if (e instanceof ProviderError && e.status === 409) {
        const current = await this.retrieve(ctx, id).catch(() => null)
        if (current?.status === 'succeeded') throw new ProviderError('wyvipay', 'A cobrança já foi paga.', false, 409, undefined, 'already_paid')
        if (current?.status === 'canceled') return
        throw new ProviderError('wyvipay', e.message, false, 409, e.body, 'not_cancelable')
      }
      throw e
    }
  },

  async parseWebhook(ctx, wh) {
    if (ctx.credentials.webhook_secret) {
      verifyTimestampedHmac('wyvipay', ctx.credentials.webhook_secret, wh.headers['x-wyvi-carimbo'], wh.headers['x-wyvi-assinatura'], wh.body)
    }
    let body: any
    try { body = JSON.parse(wh.body) } catch { throw new ProviderError('wyvipay', 'Aviso inválido.', false, 400, undefined, 'invalid_data') }
    const event = String(body?.evento ?? wh.headers['x-wyvi-evento'] ?? '')
    const data = body?.dados ?? {}
    // A test event pointed at a production account (or the other way around) is ignored, never applied
    if (!!data.teste !== (ctx.environment !== 'production')) return null
    // Unsigned or signed, the state always comes from the authenticated API
    if (event.startsWith('transferencia.') && data.txid) {
      const p = payout(await api(ctx, `/transferencias/${encodeURIComponent(data.txid)}`))
      return { providerPaymentId: '', payout: p, raw: body }
    }
    if ((event.startsWith('cobranca.') || event.startsWith('reembolso.')) && data.txid) {
      const p = await this.retrieve(ctx, data.txid)
      return { providerPaymentId: p.providerPaymentId, status: p.status, fee: p.fee, paidAt: p.paidAt, endToEndId: p.endToEndId, amountRefunded: p.amountRefunded, raw: body }
    }
    return null
  },

  payouts: {
    destinations: ['pix_key'],
    minAmount: 30,
    feeMode: 'added',
    idempotent: true,
    async create(ctx, input) {
      if (input.destination.type !== 'pix_key') throw new ProviderError('wyvipay', 'A Wyvi Pay envia apenas para uma chave Pix.', false, 400, undefined, 'invalid_data')
      const d = input.destination
      const r = await api(ctx, '/transferencias', {
        idempotencyKey: input.idempotencyKey,
        body: {
          valor_centavos: input.amount, modo: 'AUTOMATICO',
          chave: d.keyType === 'phone' ? pixPhone(d.key) : d.keyType === 'cpf' || d.keyType === 'cnpj' ? digits(d.key) : d.key,
          tipo_chave: KEY_TYPE[d.keyType],
          descricao: input.description?.slice(0, 140) || undefined,
          referencia: input.reference,
        },
      })
      return payout(r)
    },
    async retrieve(ctx, id) { return payout(await api(ctx, `/transferencias/${encodeURIComponent(id)}`)) },
  },
}
