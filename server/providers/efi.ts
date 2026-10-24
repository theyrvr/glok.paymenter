import { createHash } from 'node:crypto'
import { request } from 'node:https'
import { digits, http, metaPairs, ProviderError, toCents, toReais, type DisputeStatus, type PaymentStatus, type ProviderAdapter, type ProviderDispute, type ProviderContext, type ProviderPayment, type RefundStatus, type SplitPart } from './types.js'

// Efí has two APIs: "Cobranças" (boleto/cartão, OAuth basic) and "Pix" (OAuth + mTLS with a .p12 certificate).
// Provider payment ids are namespaced so we know which API owns them: "charge:<id>" | "pix:<txid>".
const COB = (env: string) => (env === 'production' ? 'https://cobrancas.api.efipay.com.br' : 'https://cobrancas-h.api.efipay.com.br')
const PIX = (env: string) => (env === 'production' ? 'pix.api.efipay.com.br' : 'pix-h.api.efipay.com.br')

const CHARGE_STATUS: Record<string, PaymentStatus> = {
  new: 'pending', waiting: 'pending', link: 'pending', approved: 'processing', paid: 'succeeded', settled: 'succeeded',
  identified: 'succeeded', unpaid: 'failed', refunded: 'refunded', contested: 'processing', canceled: 'canceled', expired: 'canceled',
}
const COB_STATUS: Record<string, PaymentStatus> = {
  ATIVA: 'pending', CONCLUIDA: 'succeeded', REMOVIDA_PELO_USUARIO_RECEBEDOR: 'canceled', REMOVIDA_PELO_PSP: 'canceled',
}

const DEVOLUCAO: Record<string, RefundStatus> = { DEVOLVIDO: 'succeeded', NAO_REALIZADO: 'failed', EM_PROCESSAMENTO: 'pending' }

const tokens = new Map<string, { token: string; exp: number }>()

function tokenKey(kind: string, ctx: ProviderContext) {
  return `${kind}:${createHash('sha256').update(JSON.stringify([
    ctx.environment, ctx.credentials.client_id, ctx.credentials.client_secret,
    ctx.credentials.certificate, ctx.credentials.certificate_password,
  ])).digest('hex')}`
}

function basic(ctx: ProviderContext) {
  return 'Basic ' + Buffer.from(`${ctx.credentials.client_id}:${ctx.credentials.client_secret}`).toString('base64')
}

async function cobToken(ctx: ProviderContext) {
  const k = tokenKey('cob', ctx)
  const c = tokens.get(k)
  if (c && c.exp > Date.now()) return c.token
  const r = await http('efi', `${COB(ctx.environment)}/v1/authorize`, {
    method: 'POST', headers: { Authorization: basic(ctx), 'Content-Type': 'application/json' }, body: JSON.stringify({ grant_type: 'client_credentials' }),
  })
  if (!r?.access_token) throw new ProviderError('efi', 'A Efí não retornou um token de acesso.', true, 502, undefined, 'provider_unavailable')
  tokens.set(k, { token: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 })
  return r.access_token as string
}

async function cob(ctx: ProviderContext, path: string, init: RequestInit = {}) {
  const r = await http('efi', `${COB(ctx.environment)}${path}`, {
    ...init, headers: { Authorization: `Bearer ${await cobToken(ctx)}`, 'Content-Type': 'application/json', ...init.headers },
  })
  return r.data ?? r
}

/** Outbound mTLS to the Pix API. Vercel Node.js Functions support Node's https client APIs. */
function pixRaw(ctx: ProviderContext, method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<any> {
  if (!ctx.credentials.certificate) return Promise.reject(new ProviderError('efi', 'Para receber Pix pela Efí, adicione o certificado na conta conectada.', true, 400, undefined, 'account_not_enabled'))
  const payload = body === undefined ? undefined : JSON.stringify(body)
  return new Promise((resolve, reject) => {
    const req = request({
      host: PIX(ctx.environment), path, method, timeout: 15_000, minVersion: 'TLSv1.2', rejectUnauthorized: true,
      pfx: Buffer.from(ctx.credentials.certificate, 'base64'), passphrase: ctx.credentials.certificate_password || '',
      headers: { 'Content-Type': 'application/json', ...headers, ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}) },
    }, (res) => {
      let data = ''
      let size = 0
      let tooLarge = false
      res.on('data', (c: Buffer) => {
        size += c.length
        if (size > 2 * 1024 * 1024) tooLarge = true
        else if (!tooLarge) data += c
      })
      res.on('end', () => {
        if (tooLarge) { reject(new ProviderError('efi', 'A resposta da API Pix da Efí excedeu o limite esperado.', true, 502, undefined, 'provider_unavailable')); return }
        let json: any = data
        try { json = data ? JSON.parse(data) : null } catch { /* text */ }
        const s = res.statusCode ?? 500
        if (s >= 400) {
          const message = json?.mensagem ?? json?.error_description ?? `HTTP ${s}`
          const code = s === 401 ? 'invalid_credentials' : s === 403 && /scope|escopo|permiss|autoriza/i.test(message) ? 'missing_scope' : s === 403 ? 'account_not_enabled' : undefined
          reject(new ProviderError('efi', message, s >= 500 || s === 429, s, json, code))
        }
        else resolve(json)
      })
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', (e) => reject(e instanceof ProviderError ? e : new ProviderError('efi', /timeout/i.test(e.message) ? 'Tempo limite ao acessar a API Pix da Efí.' : 'Falha de conexão mTLS com a API Pix da Efí.', true, undefined, undefined, /timeout/i.test(e.message) ? 'timeout' : 'provider_unavailable')))
    if (payload) req.write(payload)
    req.end()
  })
}

// MED as the Pix arrangement calls it: ACEITA means the payer's bank won (money goes back)
const INFRACTION: Record<string, DisputeStatus> = { ABERTA: 'open', EM_DEFESA: 'under_review', ACEITA: 'lost', REJEITADA: 'won', CANCELADA_EFI: 'canceled', CANCELADA: 'canceled' }

async function pixToken(ctx: ProviderContext) {
  const k = tokenKey('pix', ctx)
  let c = tokens.get(k)
  if (!c || c.exp < Date.now()) {
    const r = await pixRaw(ctx, 'POST', '/oauth/token', { Authorization: basic(ctx) }, { grant_type: 'client_credentials' })
    if (!r?.access_token) throw new ProviderError('efi', 'A Efí não retornou um token de acesso para a API Pix.', true, 502, undefined, 'provider_unavailable')
    c = { token: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 }
    tokens.set(k, c)
  }
  return c.token
}

async function pix(ctx: ProviderContext, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return pixRaw(ctx, method, path, { Authorization: `Bearer ${await pixToken(ctx)}`, ...headers }, body)
}

export function sameEfiWebhookUrl(left: string | null, right: string) {
  if (!left) return false
  try {
    const a = new URL(left), b = new URL(right)
    const query = (url: URL) => [...url.searchParams.entries()].sort(([ak, av], [bk, bv]) => ak.localeCompare(bk) || av.localeCompare(bv)).map(([k, v]) => `${k}=${v}`).join('&')
    return a.origin === b.origin && a.pathname.replace(/\/$/, '') === b.pathname.replace(/\/$/, '') && query(a) === query(b)
  } catch { return false }
}

/** Efí accepts one Pix notification URL per Pix key; use the mTLS ingress, never skip its certificate check. */
export async function configureEfiWebhook(ctx: ProviderContext, url: string) {
  const pixKey = ctx.credentials.pix_key?.trim()
  if (!pixKey) throw new ProviderError('efi', 'Informe a chave Pix recebedora.', false, 400, undefined, 'invalid_credentials')
  await pix(ctx, 'PUT', `/v2/webhook/${encodeURIComponent(pixKey)}`, { webhookUrl: url }, { 'x-skip-mtls-checking': 'false' })
  if (!sameEfiWebhookUrl(await readEfiWebhook(ctx), url)) throw new ProviderError('efi', 'A Efí não confirmou o endereço do webhook Pix.', true, 502)
}

export async function readEfiWebhook(ctx: ProviderContext): Promise<string | null> {
  const pixKey = ctx.credentials.pix_key?.trim()
  if (!pixKey) throw new ProviderError('efi', 'Informe a chave Pix recebedora.', false, 400, undefined, 'invalid_credentials')
  try {
    const registered = await pix(ctx, 'GET', `/v2/webhook/${encodeURIComponent(pixKey)}`)
    return typeof registered?.webhookUrl === 'string' ? registered.webhookUrl : null
  } catch (error) {
    if (error instanceof ProviderError && error.status === 404) return null
    throw error
  }
}

function normalizeCharge(d: any): ProviderPayment {
  const billet = d.payment?.banking_billet ?? d
  return {
    providerPaymentId: `charge:${d.charge_id}`,
    status: CHARGE_STATUS[d.status] ?? 'pending',
    paidAt: d.history?.find((h: any) => /paid|pago/i.test(h.message))?.created_at ?? null,
    nextAction: billet?.barcode
      ? { type: 'boleto', barcode: billet.barcode, digitable_line: billet.barcode, url: billet.link ?? d.link, pdf: billet.pdf?.charge ?? d.pdf?.charge, due_date: billet.expire_at ?? d.expire_at }
      : { type: 'none' },
    amountRefunded: d.status === 'refunded' && d.total ? Number(d.total) : undefined,
    checkoutUrl: billet?.link ?? d.link ?? null,
    raw: d,
  }
}

async function normalizeCob(ctx: ProviderContext, c: any, cobv = false): Promise<ProviderPayment> {
  const status = COB_STATUS[c.status] ?? 'pending'
  // each devolução has the id SuyPay chose when asking for it (or the one made in the Efí app)
  const devolucoes = c.pix?.[0]?.devolucoes
  const out: ProviderPayment = {
    providerPaymentId: `${cobv ? 'pixv' : 'pix'}:${c.txid}`, status, paidAt: c.pix?.[0]?.horario ?? null, nextAction: { type: 'none' }, raw: c,
    endToEndId: c.pix?.[0]?.endToEndId ?? null,
    refunds: Array.isArray(devolucoes) ? devolucoes.map((d: any) => ({ providerRefundId: String(d.id), amount: toCents(d.valor), status: DEVOLUCAO[d.status] ?? 'pending' })) : undefined,
  }
  if (status === 'pending' && (c.loc?.id || c.pixCopiaECola)) {
    const qr = c.loc?.id ? await pix(ctx, 'GET', `/v2/loc/${c.loc.id}/qrcode`) : {}
    const code = qr.qrcode ?? c.pixCopiaECola
    if (code) out.nextAction = { type: 'pix_qr', qr_code: code, qr_code_base64: String(qr.imagemQrcode ?? '').replace(/^data:image\/png;base64,/, ''),
      ...(cobv ? { due_date: c.calendario?.dataDeVencimento ?? null } : {}) }
  }
  return out
}

async function normalizeCreatedCob(ctx: ProviderContext, charge: any, cobv = false) {
  let payment: ProviderPayment
  try {
    payment = await normalizeCob(ctx, charge, cobv)
  } catch (error) {
    try {
      await pix(ctx, 'PATCH', `/v2/${cobv ? 'cobv' : 'cob'}/${encodeURIComponent(charge.txid)}`, { status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR' })
    } catch {
      throw new ProviderError('efi', `A cobrança Pix ${charge.txid} foi criada, mas a Efí não confirmou o cancelamento após falha ao obter o QR Code. Verifique e cancele essa cobrança no painel da Efí antes de cobrar novamente.`, false, 502, undefined, 'charge_unconfirmed')
    }
    throw error
  }
  if (payment.status === 'pending' && (payment.nextAction?.type !== 'pix_qr' || !payment.nextAction.qr_code?.trim())) {
    try {
      await pix(ctx, 'PATCH', `/v2/${cobv ? 'cobv' : 'cob'}/${encodeURIComponent(charge.txid)}`, { status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR' })
    } catch {
      throw new ProviderError('efi', `A cobrança Pix ${charge.txid} foi criada sem QR Code e a Efí não confirmou o cancelamento. Verifique e cancele essa cobrança no painel da Efí antes de cobrar novamente.`, false, 502, undefined, 'charge_unconfirmed')
    }
    throw new ProviderError('efi', 'A Efí criou a cobrança sem devolver o QR Code e ela foi cancelada para evitar uma cobrança sem instruções de pagamento. Tente novamente.', true, 502, undefined, 'provider_unavailable')
  }
  return payment
}

async function createPixCob(ctx: ProviderContext, txid: string, cobv: boolean, body: unknown) {
  const path = `/v2/${cobv ? 'cobv' : 'cob'}/${encodeURIComponent(txid)}`
  let charge
  try {
    charge = await pix(ctx, 'PUT', path, body)
  } catch (error) {
    if (!(error instanceof ProviderError) || !error.retriable) throw error
    try {
      charge = await pix(ctx, 'GET', path)
    } catch (lookupError) {
      if (lookupError instanceof ProviderError && lookupError.status === 404) throw error
      throw new ProviderError('efi', `Não foi possível confirmar se a Efí criou a cobrança ${txid}. Verifique o TXID no painel da Efí antes de tentar novamente.`, false, 502, undefined, 'charge_unconfirmed')
    }
  }
  if (charge?.txid && charge?.status) return charge
  try {
    charge = await pix(ctx, 'GET', path)
  } catch {
    throw new ProviderError('efi', `A Efí respondeu sem confirmar os dados da cobrança ${txid}. Verifique o TXID no painel da Efí antes de tentar novamente.`, false, 502, undefined, 'charge_unconfirmed')
  }
  if (!charge?.txid || !charge?.status) throw new ProviderError('efi', `A Efí não confirmou os dados da cobrança ${txid}. Verifique o TXID no painel da Efí antes de tentar novamente.`, false, 502, undefined, 'charge_unconfirmed')
  return charge
}

/**
 * Split of a Pix charge to other Efí accounts (an OAuth app's fee, services/appfees.ts): a split configuration with
 * fixed parts, linked to the charge before anyone pays it. The part is "<CPF or CNPJ>:<account number>" of the
 * receiver. The Efí application needs the gn.split.write scope. Efí can't refund a charge that was split.
 */
async function splitCob(ctx: ProviderContext, txid: string, amount: number, parts: SplitPart[], cobv = false) {
  const repasses = parts.map((p) => {
    const [doc, conta] = p.splitRef.split(':')
    return { tipo: 'fixo', valor: toReais(p.amount), favorecido: { [doc.length > 11 ? 'cnpj' : 'cpf']: doc, conta } }
  })
  try {
    const cfg = await pix(ctx, 'POST', '/v2/gn/split/config', {
      descricao: `SuyPay ${txid}`.slice(0, 80), lancamento: { imediato: true },
      split: { divisaoTarifa: 'assumir_total', minhaParte: { tipo: 'fixo', valor: toReais(amount - parts.reduce((t, p) => t + p.amount, 0)) }, repasses },
    })
    await pix(ctx, 'PUT', `/v2/gn/split/${cobv ? 'cobv' : 'cob'}/${txid}/vinculo/${cfg.id}`)
  } catch (e) {
    // the charge exists but would pay without the split: never handed to the buyer
    const forbidden = e instanceof ProviderError && (e.status === 401 || e.status === 403)
    throw new ProviderError('efi', forbidden ? 'Para dividir o Pix na Efí, ative o escopo gn.split.write na aplicação da API.' : `Split do Pix na Efí: ${(e as Error).message}`, !forbidden && e instanceof ProviderError && e.retriable, e instanceof ProviderError ? e.status : undefined, undefined, forbidden ? 'account_not_enabled' : undefined)
  }
}

async function splitCharge(ctx: ProviderContext, txid: string, amount: number, parts: SplitPart[], cobv = false) {
  try {
    await splitCob(ctx, txid, amount, parts, cobv)
  } catch (error) {
    try {
      await pix(ctx, 'PATCH', `/v2/${cobv ? 'cobv' : 'cob'}/${encodeURIComponent(txid)}`, { status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR' })
    } catch {
      throw new ProviderError('efi', `A cobrança Pix ${txid} foi criada, mas o split falhou e a Efí não confirmou o cancelamento. Verifique e cancele essa cobrança no painel da Efí antes de cobrar novamente.`, false, 502, undefined, 'charge_unconfirmed')
    }
    throw error
  }
}

export const efi: ProviderAdapter = {
  id: 'efi',
  name: 'Efí Bank',
  methods: ['pix', 'card', 'boleto'],
  credentialFields: [
    { key: 'client_id', label: 'Client ID', help: 'Na Efí: API › Aplicações. Ative cobv.write e cobv.read para Pix com vencimento; webhook.read e webhook.write para avisos Pix; gn.infractions.read e gn.infractions.write para acompanhar e responder MED.' },
    { key: 'client_secret', label: 'Client Secret', secret: true },
    { key: 'pix_key', label: 'Chave Pix', optional: true, help: 'Necessária para receber por Pix.' },
    { key: 'certificate', label: 'Certificado (.p12 em base64)', secret: true, optional: true, multiline: true, help: 'Necessário para Pix e chamadas mTLS. Baixe na Efí em API › Meus certificados e envie em base64.' },
    { key: 'certificate_password', label: 'Senha do certificado', secret: true, optional: true },
  ],
  defaultFees: { pix: { pct: 1.19, fixed: 0 }, card: { pct: 3.49, fixed: 29 }, boleto: { pct: 0, fixed: 345 } },
  capabilities: {
    // The Cobranças API (boleto and card) refuses a charge below R$ 5,00; the Pix API has no minimum
    minimumAmount: { card: 500, boleto: 500 },
    partialRefund: true, pixDueDate: true, hostedCheckout: true, maxInstallments: 12, requires: { card: ['document', 'email', 'phone'], boleto: ['document'] },
    // MED by API in production only; the application needs the gn.infractions.read/write scopes
    disputes: true, disputeEvidence: { links: 'optional', minText: 20, maxText: 1000 },
  },

  // Pix only, to other Efí accounts: what an OAuth app's fee needs (no subaccounts here)
  split: { methods: ['pix'], maxParts: 20, external: { label: 'CPF ou CNPJ e número da sua conta Efí', hint: 'Escreva assim: 12345678909:1234567 (CPF ou CNPJ do titular, dois-pontos, número da conta, que fica no app da Efí em Conta › Dados).', pattern: /^(\d{11}|\d{14}):\d{4,12}$/ } },

  async verify(ctx) {
    await cobToken(ctx)
    if (ctx.credentials.pix_key && ctx.credentials.certificate) await pixToken(ctx)
  },

  async create(ctx, input) {
    const doc = digits(input.customer.document)
    if (input.method === 'pix') {
      if (!ctx.credentials.pix_key) throw new ProviderError('efi', 'Para receber Pix pela Efí, adicione a sua chave Pix na conta conectada.', true, 400, undefined, 'account_not_enabled')
      if (input.pix_due_date) {
        const txid = createHash('sha256').update(input.reference).digest('hex').slice(0, 32)
        const c = await createPixCob(ctx, txid, true, {
          calendario: { dataDeVencimento: input.pix_due_date, validadeAposVencimento: 0 },
          devedor: doc ? { [doc.length > 11 ? 'cnpj' : 'cpf']: doc, nome: input.customer.name } : undefined,
          valor: { original: toReais(input.amount) },
          chave: ctx.credentials.pix_key,
          solicitacaoPagador: input.description?.slice(0, 140),
          infoAdicionais: [{ nome: 'suypay', valor: input.reference }, ...metaPairs(input.metadata, 49, 50, 200).map(([nome, valor]) => ({ nome, valor }))],
        })
        if (input.splits?.length) await splitCharge(ctx, c.txid, input.amount, input.splits, true)
        return normalizeCreatedCob(ctx, c, true)
      }
      const txid = createHash('sha256').update(input.reference).digest('hex').slice(0, 32)
      const c = await createPixCob(ctx, txid, false, {
        calendario: { expiracao: (input.expires_in_minutes ?? 60) * 60 },
        devedor: doc ? { [doc.length > 11 ? 'cnpj' : 'cpf']: doc, nome: input.customer.name } : undefined,
        valor: { original: toReais(input.amount) },
        chave: ctx.credentials.pix_key,
        solicitacaoPagador: input.description?.slice(0, 140),
        infoAdicionais: [{ nome: 'suypay', valor: input.reference }, ...metaPairs(input.metadata, 49, 50, 200).map(([nome, valor]) => ({ nome, valor }))],
      })
      if (input.splits?.length) await splitCharge(ctx, c.txid, input.amount, input.splits)
      return normalizeCreatedCob(ctx, c)
    }
    const customer: Record<string, unknown> = { name: input.customer.name, email: input.customer.email ?? undefined, phone_number: digits(input.customer.phone) || undefined }
    if (doc.length > 11) customer.juridical_person = { corporate_name: input.customer.name, cnpj: doc }
    else customer.cpf = doc
    const a = input.customer.address
    const payment = input.method === 'boleto'
      ? { banking_billet: { expire_at: new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10), customer } }
      : {
          credit_card: {
            installments: input.card?.installments ?? 1,
            payment_token: input.card?.token,
            billing_address: a ? { street: a.street, number: a.number, neighborhood: a.neighborhood, zipcode: digits(a.zip), city: a.city, state: a.state } : undefined,
            customer,
          },
        }
    if (input.method === 'card' && !input.card?.token) throw new ProviderError('efi', 'Falta o token do cartão.', false, 400, undefined, 'invalid_card')
    if (!doc) throw new ProviderError('efi', 'A Efí precisa do CPF ou CNPJ do cliente para boleto e cartão.', false, 400, undefined, 'missing_document')
    const d = await cob(ctx, '/v1/charge/one-step', {
      method: 'POST',
      body: JSON.stringify({
        items: [{ name: (input.description ?? 'Pagamento').slice(0, 255), value: input.amount, amount: 1 }],
        metadata: { custom_id: input.reference, notification_url: input.notificationUrl },
        payment,
      }),
    })
    const n = normalizeCharge(d)
    if (input.method === 'card' && n.status === 'failed') throw new ProviderError('efi', d.refusal?.reason ?? 'unpaid', false, 402, d, 'card_declined')
    return n
  },

  async retrieve(ctx, id) {
    const [kind, ref] = id.split(':')
    if (kind === 'pix' || kind === 'pixv') return normalizeCob(ctx, await pix(ctx, 'GET', `/v2/${kind === 'pixv' ? 'cobv' : 'cob'}/${encodeURIComponent(ref)}`), kind === 'pixv')
    return normalizeCharge(await cob(ctx, `/v1/charge/${ref}`))
  },

  async refund(ctx, id, amount, method) {
    const [kind, ref] = id.split(':')
    if (kind === 'pix' || kind === 'pixv') {
      const c = await pix(ctx, 'GET', `/v2/${kind === 'pixv' ? 'cobv' : 'cob'}/${encodeURIComponent(ref)}`)
      const e2e = c.pix?.[0]?.endToEndId
      if (!e2e) throw new ProviderError('efi', 'Esse Pix ainda não foi pago.', false, 400, undefined, 'not_refundable')
      const rid = `rf${Date.now()}`
      const r = await pix(ctx, 'PUT', `/v2/pix/${e2e}/devolucao/${rid}`, { valor: toReais(amount) })
      return { providerRefundId: rid, status: DEVOLUCAO[r.status] ?? 'pending' }
    }
    if (method !== 'card') throw new ProviderError('efi', 'A Efí não permite devolver boleto por aqui.', false, 400, undefined, 'not_refundable')
    await cob(ctx, `/v1/charge/card/${ref}/refund`, { method: 'POST', body: JSON.stringify({ amount }) })
    return { providerRefundId: `${ref}:refund:${amount}`, status: 'succeeded' }
  },

  async cancel(ctx, id) {
    const [kind, ref] = id.split(':')
    if (kind === 'pix' || kind === 'pixv') await pix(ctx, 'PATCH', `/v2/${kind === 'pixv' ? 'cobv' : 'cob'}/${encodeURIComponent(ref)}`, { status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR' })
    else await cob(ctx, `/v1/charge/${ref}/cancel`, { method: 'PUT' })
  },

  async parseWebhook(ctx, wh) {
    let body: any = {}
    try { body = JSON.parse(wh.body || '{}') } catch { body = Object.fromEntries(new URLSearchParams(wh.body)) }
    if (Array.isArray(body.pix) && body.pix[0]?.txid) {
      let charge
      let cobv = false
      try {
        charge = await pix(ctx, 'GET', `/v2/cob/${encodeURIComponent(body.pix[0].txid)}`)
      } catch (error) {
        if (!(error instanceof ProviderError) || error.status !== 404) throw error
        charge = await pix(ctx, 'GET', `/v2/cobv/${encodeURIComponent(body.pix[0].txid)}`)
        cobv = true
      }
      const p = await normalizeCob(ctx, charge, cobv)
      return { providerPaymentId: p.providerPaymentId, status: p.status, paidAt: p.paidAt, fee: null, endToEndId: p.endToEndId, refunds: p.refunds, raw: body }
    }
    if (body.notification) {
      const changes = await cob(ctx, `/v1/notification/${body.notification}`)
      const last = Array.isArray(changes) ? changes.at(-1) : null
      if (!last?.identifiers?.charge_id) return null
      const p = await this.retrieve(ctx, `charge:${last.identifiers.charge_id}`)
      return { providerPaymentId: p.providerPaymentId, status: p.status, paidAt: p.paidAt, fee: null, amountRefunded: p.amountRefunded, raw: body }
    }
    return null
  },

  // Efí has no MED webhook: SuyPay lists the infractions of the period (production only, as Efí's homologation lacks it)
  async listDisputes(ctx, since, until) {
    if (ctx.environment !== 'production' || !ctx.credentials.certificate) return []
    const out: (ProviderDispute & { endToEndId?: string | null })[] = []
    for (let page = 0; page < 20; page++) {
      const q = new URLSearchParams({ inicio: since.toISOString().replace(/\.\d{3}Z$/, 'Z'), fim: until.toISOString().replace(/\.\d{3}Z$/, 'Z'), 'paginacao.paginaAtual': String(page) })
      const r = await pix(ctx, 'GET', `/v2/gn/infracoes?${q}`)
      for (const i of r.infracoes ?? []) {
        out.push({
          providerDisputeId: i.idInfracao, endToEndId: i.endToEndId ?? null, kind: 'med', status: INFRACTION[i.status] ?? 'open',
          amount: i.valor != null ? toCents(i.valor) : null, reason: [i.razao, i.tipoSituacao].filter(Boolean).join(' · ') || null,
          dueAt: i.dadosAnalise?.prazoFinalizacao ?? null,
        })
      }
      const pages = r.parametros?.paginacao?.quantidadeDePaginas ?? 1
      if (page + 1 >= pages) break
    }
    return out
  },

  async submitDisputeEvidence(ctx, id, evidence) {
    const text = [evidence.text.trim(), ...evidence.urls].join('\n').slice(0, 1000)
    await pix(ctx, 'POST', `/v2/gn/infracoes/${encodeURIComponent(id)}/defesa`, { analise: 'rejeitado', justificativa: text })
  },
}
