import { createHash, randomUUID } from 'node:crypto'
import { request } from 'node:https'
import { createSecureContext } from 'node:tls'
import { digits, ProviderError, toCents, toReais, type PaymentStatus, type ProviderAdapter, type ProviderContext, type ProviderPayment, type ProviderRefundState } from './types.js'

const HOST: Record<string, string> = {
  production: 'cdpj.partners.bancointer.com.br',
  sandbox: 'cdpj-sandbox.partners.uatinter.co',
}
const tokens = new Map<string, { value: string; until: number }>()
const paymentScope = 'cob.write cob.read pix.read pix.write'
const duePaymentScope = 'cobv.write cobv.read'
const webhookScope = 'webhook.read webhook.write'

function key(ctx: ProviderContext, scope: string) {
  return createHash('sha256').update(JSON.stringify([ctx.environment, scope, ctx.credentials.client_id, ctx.credentials.client_secret, ctx.credentials.certificate, ctx.credentials.private_key])).digest('hex')
}

function call(ctx: ProviderContext, path: string, method: string, body?: string, bearer?: string): Promise<any> {
  const cert = ctx.credentials.certificate?.replace(/\\n/g, '\n')
  const privateKey = ctx.credentials.private_key?.replace(/\\n/g, '\n')
  if (!cert?.includes('BEGIN CERTIFICATE') || !privateKey?.includes('BEGIN PRIVATE KEY') && !privateKey?.includes('BEGIN RSA PRIVATE KEY'))
    throw new ProviderError('inter', 'Informe o certificado e a chave privada PEM da integração Inter.', false, 400, undefined, 'invalid_credentials')
  try { createSecureContext({ cert, key: privateKey }) }
  catch { throw new ProviderError('inter', 'O certificado e a chave privada não formam um par PEM válido.', false, 400, undefined, 'invalid_credentials') }
  return new Promise((resolve, reject) => {
    const req = request({ hostname: HOST[ctx.environment], path, method, cert, key: privateKey, minVersion: 'TLSv1.2', rejectUnauthorized: true,
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': bearer ? 'application/json' : 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } : {}),
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(bearer && digits(ctx.credentials.account) ? { 'x-conta-corrente': digits(ctx.credentials.account).replace(/^0+/, '') } : {}) }, timeout: 15000 }, (res) => {
      const chunks: Buffer[] = []
      let size = 0
      let tooLarge = false
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > 2 * 1024 * 1024) tooLarge = true
        else if (!tooLarge) chunks.push(chunk)
      })
      res.on('end', () => {
        if (tooLarge) { reject(new ProviderError('inter', 'A resposta da API do Inter excedeu o limite esperado.', true, 502, undefined, 'provider_unavailable')); return }
        const raw = Buffer.concat(chunks).toString('utf8')
        let parsed: any
        try { parsed = raw ? JSON.parse(raw) : null } catch { parsed = null }
        if ((res.statusCode ?? 500) >= 400) {
          const status = res.statusCode ?? 500
          const violation = parsed?.violacoes?.[0]
          const detail = violation?.razao ?? violation?.mensagem ?? violation?.message
          const message = String(detail ?? parsed?.detail ?? parsed?.title ?? parsed?.message ?? `HTTP ${status}`).slice(0, 300)
          reject(new ProviderError('inter', message, status >= 500 || status === 429 || status === 408, status, undefined,
            (status === 400 || status === 403) && /scope|escopo|permiss|habilitad|autorizad/i.test(message) ? 'missing_scope' : status === 403 ? 'account_not_enabled' : undefined))
        } else resolve(parsed)
      })
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', (e) => reject(new ProviderError('inter', /timeout/i.test(e.message) ? 'timeout' : 'Falha de conexão segura com o Inter.', true, undefined, undefined, /timeout/i.test(e.message) ? 'timeout' : 'provider_unavailable')))
    req.end(body)
  })
}

async function token(ctx: ProviderContext, scope = paymentScope) {
  const cacheKey = key(ctx, scope)
  const cached = tokens.get(cacheKey)
  if (cached && cached.until > Date.now()) return cached.value
  const form = new URLSearchParams({ client_id: ctx.credentials.client_id, client_secret: ctx.credentials.client_secret,
    grant_type: 'client_credentials', scope }).toString()
  const result = await call(ctx, '/oauth/v2/token', 'POST', form)
  if (!result?.access_token) throw new ProviderError('inter', 'O Inter não retornou um token de acesso.', true, 502, undefined, 'provider_unavailable')
  tokens.set(cacheKey, { value: result.access_token, until: Date.now() + Math.max(30, Number(result.expires_in ?? 3600) - 90) * 1000 })
  return result.access_token as string
}

async function api(ctx: ProviderContext, path: string, method = 'GET', body?: unknown, scope = paymentScope) {
  return call(ctx, `/pix/v2${path}`, method, body === undefined ? undefined : JSON.stringify(body), await token(ctx, scope))
}

/** One Pix webhook belongs to a Pix key. The same mTLS certificate used for charges registers it. */
export async function configureInterWebhook(ctx: ProviderContext, url: string) {
  const pixKey = ctx.credentials.pix_key?.trim()
  if (!pixKey) throw new ProviderError('inter', 'Informe a chave Pix recebedora.', false, 400, undefined, 'invalid_credentials')
  const path = `/webhook/${encodeURIComponent(pixKey)}`
  await api(ctx, path, 'PUT', { webhookUrl: url }, webhookScope)
  if ((await readInterWebhook(ctx)) !== url) throw new ProviderError('inter', 'O Inter não confirmou o endereço do webhook Pix.', true, 502)
}

export async function readInterWebhook(ctx: ProviderContext): Promise<string | null> {
  const pixKey = ctx.credentials.pix_key?.trim()
  if (!pixKey) throw new ProviderError('inter', 'Informe a chave Pix recebedora.', false, 400, undefined, 'invalid_credentials')
  try {
    const registered = await api(ctx, `/webhook/${encodeURIComponent(pixKey)}`, 'GET', undefined, webhookScope)
    return typeof registered?.webhookUrl === 'string' ? registered.webhookUrl : null
  } catch (e) {
    if (e instanceof ProviderError && e.status === 404) return null
    throw e
  }
}

function fromCharge(c: any, cobv = false): ProviderPayment {
  if (!c?.txid || !c.status) throw new ProviderError('inter', 'Resposta incompleta do Inter.', true, 502, undefined, 'provider_unavailable')
  const expiryTime = !cobv && c.calendario?.expiracao && c.calendario?.criacao
    ? new Date(c.calendario.criacao).getTime() + Number(c.calendario.expiracao) * 1000 : NaN
  const expiry = Number.isFinite(expiryTime) ? new Date(expiryTime) : null
  const expired = expiry !== null && expiry.getTime() <= Date.now()
  const status: PaymentStatus = c.status === 'CONCLUIDA' ? 'succeeded' : c.status?.startsWith('REMOVIDA') || (c.status === 'ATIVA' && expired) ? 'canceled' : 'pending'
  const pix = c.pix?.[0]
  const refunds: ProviderRefundState[] = (pix?.devolucoes ?? []).map((r: any) => ({ providerRefundId: String(r.id),
    amount: toCents(r.valor ?? 0), status: r.status === 'DEVOLVIDO' ? 'succeeded' : r.status === 'NAO_REALIZADO' ? 'failed' : 'pending' }))
  return { providerPaymentId: `${cobv ? 'cobv:' : ''}${c.txid}`, status, paidAt: pix?.horario ?? null, endToEndId: pix?.endToEndId ?? null,
    refunds,
    nextAction: status === 'pending' && c.pixCopiaECola ? { type: 'pix_qr', qr_code: c.pixCopiaECola,
      expires_at: expiry?.toISOString() ?? null, ...(cobv ? { due_date: c.calendario?.dataDeVencimento ?? null } : {}) } : { type: 'none' }, raw: c }
}

function chargeRef(providerPaymentId: string) {
  const cobv = providerPaymentId.startsWith('cobv:')
  return { cobv, txid: cobv ? providerPaymentId.slice('cobv:'.length) : providerPaymentId }
}

async function retrieveWebhookCharge(ctx: ProviderContext, txid: string) {
  try {
    return fromCharge(await api(ctx, `/cob/${encodeURIComponent(txid)}`), false)
  } catch (error) {
    if (!(error instanceof ProviderError) || error.status !== 404) throw error
    return fromCharge(await api(ctx, `/cobv/${encodeURIComponent(txid)}`, 'GET', undefined, duePaymentScope), true)
  }
}

async function cancelIncompleteCharge(ctx: ProviderContext, path: string, txid: string, scope: string) {
  try {
    await api(ctx, path, 'PATCH', { status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR' }, scope)
  } catch {
    throw new ProviderError('inter', `O Inter criou a cobrança ${txid}, mas ela ficou sem instruções de pagamento e o cancelamento não foi confirmado. Verifique e cancele-a no painel do Inter antes de cobrar novamente.`, false, 502, undefined, 'charge_unconfirmed')
  }
}

export const inter: ProviderAdapter = {
  id: 'inter', name: 'Inter', methods: ['pix'],
  credentialFields: [
    { key: 'client_id', label: 'Client ID', secret: true, help: 'Mantenha cob.write, cob.read, pix.read e pix.write para Pix imediato/devoluções; habilite também cobv.write e cobv.read para gerar e acompanhar Pix com vencimento.' },
    { key: 'client_secret', label: 'Client Secret', secret: true },
    { key: 'certificate', label: 'Certificado PEM (.crt)', secret: true, multiline: true, help: 'Envie o .crt da integração Inter ou cole o conteúdo PEM. A SuyPay usa esse certificado para acessar a API e consultar as cobranças.' },
    { key: 'private_key', label: 'Chave privada PEM (.key)', secret: true, multiline: true, help: 'Envie o .key da mesma integração ou cole o conteúdo PEM.' },
    { key: 'pix_key', label: 'Chave Pix recebedora', help: 'Copie uma chave Pix ativa da mesma conta Inter usada nesta integração. Se a chave foi excluída ou pertence a outra conta, o pagador não consegue pagar.' },
    { key: 'account', label: 'Conta corrente', optional: true, help: 'Só quando a integração está ligada a mais de uma conta: número com dígito, sem zeros à esquerda.' },
  ],
  // Public tariff after the monthly allowance; the account's contract and segment may differ.
  defaultFees: { pix: { pct: 0.9, fixed: 0, min: 10, max: 150 } },
  capabilities: {
    partialRefund: true,
    pixDueDate: true,
    disputesNote: 'O Inter não avisa MED pela API: as notificações chegam no app e no Internet Banking do Inter, onde a defesa é feita.',
  },
  async verify(ctx) { await token(ctx) },
  async create(ctx, input) {
    const txid = createHash('sha256').update(input.reference).digest('hex').slice(0, 32)
    const document = digits(input.customer.document)
    const devedor = document && input.customer.name ? { [document.length === 14 ? 'cnpj' : 'cpf']: document, nome: input.customer.name } : undefined
    const cobv = !!input.pix_due_date
    const path = `/${cobv ? 'cobv' : 'cob'}/${txid}`
    let result
    try {
      result = await api(ctx, path, 'PUT', { calendario: cobv
        ? { dataDeVencimento: input.pix_due_date, validadeAposVencimento: 0 }
        : { expiracao: (input.expires_in_minutes ?? 1440) * 60 },
        devedor, valor: { original: toReais(input.amount) }, chave: ctx.credentials.pix_key,
        solicitacaoPagador: input.description?.slice(0, 140) || undefined }, cobv ? duePaymentScope : paymentScope)
    } catch (error) {
      if (!(error instanceof ProviderError) || !error.retriable) throw error
      try {
        result = await api(ctx, path, 'GET', undefined, cobv ? duePaymentScope : paymentScope)
      } catch (lookupError) {
        if (lookupError instanceof ProviderError && lookupError.status === 404) throw error
        throw new ProviderError('inter', `Não foi possível confirmar se o Inter criou a cobrança ${txid}. Verifique o TXID no painel do Inter antes de tentar novamente.`, false, 502, undefined, 'charge_unconfirmed')
      }
    }
    let charge = result
    if (!charge?.pixCopiaECola) {
      try {
        charge = await api(ctx, path, 'GET', undefined, cobv ? duePaymentScope : paymentScope)
      } catch (error) {
        await cancelIncompleteCharge(ctx, path, txid, cobv ? duePaymentScope : paymentScope)
        throw error
      }
    }
    let payment: ProviderPayment
    try {
      payment = fromCharge(charge, cobv)
    } catch (error) {
      await cancelIncompleteCharge(ctx, path, txid, cobv ? duePaymentScope : paymentScope)
      throw error
    }
    if (charge?.status === 'ATIVA' && !charge.pixCopiaECola) {
      await cancelIncompleteCharge(ctx, path, txid, cobv ? duePaymentScope : paymentScope)
      throw new ProviderError('inter', 'O Inter criou a cobrança sem devolver o código Pix e ela foi cancelada para evitar cobrança sem instruções de pagamento. Tente novamente.', true, 502, undefined, 'provider_unavailable')
    }
    return payment
  },
  async retrieve(ctx, providerPaymentId) {
    const { cobv, txid } = chargeRef(providerPaymentId)
    return fromCharge(await api(ctx, `/${cobv ? 'cobv' : 'cob'}/${encodeURIComponent(txid)}`, 'GET', undefined, cobv ? duePaymentScope : paymentScope), cobv)
  },
  async simulatePayment(ctx, txid) {
    if (ctx.environment !== 'sandbox') throw new ProviderError('inter', 'Simulação disponível apenas no sandbox.', false, 400)
    const ref = chargeRef(txid)
    if (ref.cobv) throw new ProviderError('inter', 'A API do Inter não oferece simulação de pagamento para Pix com vencimento.', false, 400)
    const charge = await api(ctx, `/cob/${encodeURIComponent(ref.txid)}`)
    await api(ctx, `/cob/pagar/${encodeURIComponent(ref.txid)}`, 'POST', { valor: Number(charge?.valor?.original) })
  },
  async refund(ctx, txid, amount) {
    const p = await this.retrieve(ctx, txid)
    if (!p.endToEndId) throw new ProviderError('inter', 'Essa cobrança ainda não foi paga.', false, 400, undefined, 'not_refundable')
    const id = randomUUID().replace(/-/g, '').slice(0, 32)
    const result = await api(ctx, `/pix/${encodeURIComponent(p.endToEndId)}/devolucao/${id}`, 'PUT', { valor: toReais(amount) })
    return { providerRefundId: result?.id ?? id, status: result?.status === 'DEVOLVIDO' ? 'succeeded' : result?.status === 'NAO_REALIZADO' ? 'failed' : 'pending' }
  },
  async cancel(ctx, providerPaymentId) {
    const { cobv, txid } = chargeRef(providerPaymentId)
    await api(ctx, `/${cobv ? 'cobv' : 'cob'}/${encodeURIComponent(txid)}`, 'PATCH', { status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR' }, cobv ? duePaymentScope : paymentScope)
  },
  async parseWebhook(ctx, wh) {
    let body: any
    try { body = JSON.parse(wh.body) } catch { throw new ProviderError('inter', 'Aviso inválido.', false, 400, undefined, 'invalid_data') }
    const txid = body?.pix?.[0]?.txid
    if (!txid || !/^[a-zA-Z0-9]{26,35}$/.test(txid)) return null
    // The private per-account URL is checked at the route. Confirm the event with mTLS + OAuth.
    const p = await retrieveWebhookCharge(ctx, txid)
    return { providerPaymentId: p.providerPaymentId, status: p.status, paidAt: p.paidAt, endToEndId: p.endToEndId, refunds: p.refunds, raw: p.raw }
  },
}
