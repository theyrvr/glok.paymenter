import { Hono } from 'hono'
import { createHmac } from 'node:crypto'
import { z } from 'zod'
import type { AppEnv } from '../auth.js'
import { env } from '../env.js'
import { sql } from '../lib/db.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id, randomString } from '../lib/ids.js'
import { accountCredentials, accountToken, credentialsOf } from '../lib/secrets.js'
import { body } from '../lib/validate.js'
import { webhookMode } from '../lib/webhook-ingress.js'
import { describeError, providers, ProviderError } from '../providers/index.js'
import type { ProviderContext } from '../providers/types.js'
import { configureInterWebhook, readInterWebhook } from '../providers/inter.js'
import { configureEfiWebhook, readEfiWebhook, sameEfiWebhookUrl } from '../providers/efi.js'
import { webhookEvents } from '../providers/webhook-events.js'
import { getHealth } from '../services/health.js'
import { coverage, coverageWarnings, decideRoute, type AccountRow } from '../services/routing.js'
import { serializeAccount } from '../services/serialize.js'

export const providerRoutes = new Hono<AppEnv>()

const method = z.enum(['pix', 'card', 'boleto'])
// Sarah's payment page has no customization on purpose: a merchant who wants their brand on it uses the account's own page
const checkout = z.enum(['suypay', 'provider'])
const pixAutomaticStatus = z.enum(['unknown', 'available', 'unavailable'])
const checkoutError = (name: string) => badRequest(`${name} não tem página de pagamento própria. Use a página da Sarah.`, 'checkout')
const feeAmount = z.object({
  pct: z.number().min(0).max(100), fixed: z.number().int().min(0),
  min: z.number().int().min(0).nullable().optional(), max: z.number().int().min(0).nullable().optional(),
}).refine((f) => f.min == null || f.max == null || f.min <= f.max, { message: 'A taxa mínima deve ser menor ou igual à máxima.', path: ['max'] })
const fee = z.object({
  pct: z.number().min(0).max(100), fixed: z.number().int().min(0),
  min: z.number().int().min(0).nullable().optional(), max: z.number().int().min(0).nullable().optional(),
  installments: z.record(z.string().regex(/^(?:[2-9]|1\d|2[01])$/), feeAmount).optional(),
  with_due: feeAmount.optional(), free_monthly: z.number().int().min(0).max(1_000_000).optional(),
  minimum_amount: z.number().int().min(1).max(100_000_000).nullable().optional(),
}).refine((f) => f.min == null || f.max == null || f.min <= f.max, { message: 'A taxa mínima deve ser menor ou igual à máxima.', path: ['max'] })
// Zod 4 makes records keyed by an enum exhaustive. A merchant configures only
// the methods their account offers, so preserve the previous partial-record
// semantics instead.
const fees = z.partialRecord(method, fee)

function managedPixWebhookReady(provider: string, environment: string) {
  return (provider === 'inter' || provider === 'efi') && webhookMode(provider, environment) === 'push'
}

function configurePixWebhook(provider: string, ctx: ProviderContext, url: string) {
  if (provider === 'inter') return configureInterWebhook(ctx, url)
  if (provider === 'efi') return configureEfiWebhook(ctx, url)
  throw badRequest('Este provedor não cadastra webhook Pix pela Sarah.', 'provider')
}

function readPixWebhook(provider: string, ctx: ProviderContext) {
  if (provider === 'inter') return readInterWebhook(ctx)
  if (provider === 'efi') return readEfiWebhook(ctx)
  throw badRequest('Este provedor não cadastra webhook Pix pela Sarah.', 'provider')
}

function webhookMatches(provider: string, actual: string | null, expected: string) {
  return provider === 'efi' ? sameEfiWebhookUrl(actual, expected) : actual === expected
}

function validateProviderMethods(provider: string, methods: string[], credentials: Record<string, string>) {
  const adapter = providers[provider]
  if (!adapter || methods.some((m) => !adapter.methods.includes(m as any)))
    throw badRequest(`A conta ${adapter?.name ?? provider} não oferece uma das formas escolhidas.`, 'methods')
  if (new Set(methods).size !== methods.length) throw badRequest('A lista de formas de pagamento contém repetição.', 'methods')
  if (provider === 'efi' && methods.includes('pix')) {
    if (!credentials.pix_key?.trim()) throw badRequest('Informe a chave Pix da Efí para habilitar Pix nesta conta.', 'credentials.pix_key')
    if (!credentials.certificate?.trim()) throw badRequest('Envie o certificado .p12 da Efí para habilitar Pix nesta conta.', 'credentials.certificate')
  }
}

function validateInstallmentFees(provider: string, values: z.infer<typeof fees>) {
  const max = providers[provider]?.capabilities?.maxInstallments ?? 1
  if (Object.keys(values.card?.installments ?? {}).some((count) => Number(count) > max))
    throw badRequest(`Esta conta parcela em até ${max}x.`, 'fees.card.installments')
  if (values.pix?.installments || values.boleto?.installments)
    throw badRequest('Taxas de parcelas só podem ser usadas no cartão.', 'fees')
  if (values.card?.with_due || values.boleto?.with_due || values.card?.free_monthly != null || values.boleto?.free_monthly != null)
    throw badRequest('Taxa por vencimento e franquia mensal só podem ser usadas no Pix.', 'fees')
}

// The required fields identify the gateway account; optional webhook tokens do not.
// A keyed digest avoids storing a reusable hash of a secret or client ID in the database.
function credentialFingerprint(provider: string, credentials: Record<string, string>): string | null {
  const fields = providers[provider]?.credentialFields.filter((f) => !f.optional).map((f) => f.key) ?? []
  if (!fields.length || fields.some((key) => !credentials[key]?.trim())) return null
  const identity = JSON.stringify(fields.map((key) => credentials[key].trim()))
  const secret = env.ENCRYPTION_KEYS.get(1)
  if (!secret) throw new Error('ENCRYPTION_KEY is required for account fingerprints')
  return createHmac('sha256', Buffer.from(secret, 'base64')).update(`${provider}:${identity}`).digest('hex')
}

async function rejectDuplicateCredentials(tx: any, orgId: string, provider: string, environment: string, credentials: Record<string, string>, exceptId?: string) {
  const fingerprint = credentialFingerprint(provider, credentials)
  if (!fingerprint) return null
  // Serialize writes for this organization's provider and environment. Older databases may not
  // have the fingerprint column; comparing the decrypted credentials works on both schemas.
  await tx`select pg_advisory_xact_lock(hashtext(${orgId}), hashtext(${`${provider}:${environment}`}))`
  const existing = await tx`select * from provider_accounts where org_id = ${orgId} and provider = ${provider} and environment = ${environment}`
  if (existing.some((account: any) => account.id !== exceptId &&
    credentialFingerprint(provider, credentialsOf(account as any)) === fingerprint)) {
    throw new ApiError(409, 'conflict', 'Esta chave de acesso já está conectada a outra conta deste provedor.', { param: 'credentials' })
  }
  return fingerprint
}

providerRoutes.get('/providers', (c) =>
  c.json({
    data: Object.values(providers).map((p) => ({
      id: p.id, name: p.name, methods: p.methods, default_fees: p.defaultFees,
      environments: p.environments ?? ['sandbox', 'production'],
      credential_fields: p.credentialFields,
      fee_lookup: !!p.fetchFees, webhook_events: webhookEvents[p.id] ?? [],
      capabilities: {
        pix_automatic: !!p.pixAutomatic, pix_automatic_always: !!p.capabilities?.pixAutomaticAlways,
        pix_due_date: !!p.capabilities?.pixDueDate, pix_due_date_requires: p.capabilities?.pixDueDateRequires ?? [],
        pix_due_date_simulation: !!p.capabilities?.simulatePixDueDate,
        pix_automatic_requires: p.capabilities?.pixAutomaticRequires ?? [],
        disputes: !!p.capabilities?.disputes, dispute_evidence: p.submitDisputeEvidence ? (p.capabilities?.disputeEvidence ?? { links: 'optional' }) : null,
        disputes_note: p.capabilities?.disputesNote ?? null, disputes_polled: !!p.listDisputes,
        partial_refund: p.capabilities?.partialRefund !== false, refund_boleto: !!p.capabilities?.refundBoleto, hosted_checkout: !!p.capabilities?.hostedCheckout,
        public_card_checkout: !!p.capabilities?.publicCardCheckout, vault_card: !!p.capabilities?.vaultCard, simulate_payment: p.id === 'sandbox' || !!p.simulatePayment,
        max_installments: p.capabilities?.maxInstallments ?? 1, requires: p.capabilities?.requires ?? {},
        minimum_amount: p.capabilities?.minimumAmount ?? {}, minimum_installment: p.capabilities?.minimumInstallment ?? null,
        payouts: p.payouts ? { destinations: p.payouts.destinations, min_amount: p.payouts.minAmount ?? null, fee_mode: p.payouts.feeMode } : null,
        balance: !!p.balance,
        split: p.split ? { methods: p.split.methods, max_parts: p.split.maxParts, whole: !!p.split.whole } : null,
        subaccounts: p.subaccounts ? {
          types: p.subaccounts.types ?? ['individual', 'company'], requires: p.subaccounts.requires, receives: p.subaccounts.receives, onboarding: !!p.subaccounts.onboardingLink, balance: !!p.subaccounts.balance,
          withdraw: p.subaccounts.withdraw ? { full_balance_only: !!p.subaccounts.withdraw.fullBalanceOnly, min_amount: p.subaccounts.withdraw.minAmount ?? null, fee_mode: p.subaccounts.withdraw.feeMode } : null,
        } : null,
      },
    })),
  }),
)

providerRoutes.post('/providers/:provider/fees/preview', async (c) => {
  const input = await body(c, z.object({ environment: z.enum(['sandbox', 'production']), credentials: z.record(z.string(), z.string()) }))
  const provider = providers[c.req.param('provider')]
  if (!provider?.fetchFees) throw badRequest('Essa conta não oferece consulta de taxas pela API.', 'provider')
  for (const f of provider.credentialFields) if (!f.optional && !input.credentials[f.key]) throw badRequest(`Preencha “${f.label}” antes de buscar as taxas.`, `credentials.${f.key}`)
  return c.json(await provider.fetchFees({ environment: input.environment, credentials: input.credentials }))
})

/** The company's accounts in one environment, for coverage before and after a change */
const accountsOf = (orgId: string, environment: string) => sql<AccountRow[]>`select * from provider_accounts where org_id = ${orgId} and environment = ${environment}`

/** Smallest chargeable amount per method, in this mode, and from which amount a failure still has another account */
providerRoutes.get('/routing/minimums', async (c) => {
  const { orgId, mode } = c.get('auth')
  return c.json({ object: 'routing_minimums', mode, methods: coverage(await accountsOf(orgId, mode === 'live' ? 'production' : 'sandbox')) })
})

providerRoutes.get('/provider-accounts', async (c) => {
  const rows = await sql`select * from provider_accounts where org_id = ${c.get('auth').orgId} order by priority, created_at`
  const health = await getHealth(rows.map((r) => r.id))
  return c.json({ data: rows.map((r) => ({ ...serializeAccount(r, env.APP_URL), health: health[r.id] })) })
})

const createSchema = z.object({
  provider: z.string(),
  label: z.string().min(1).max(80),
  environment: z.enum(['sandbox', 'production']).default('sandbox'),
  credentials: z.record(z.string(), z.string()),
  methods: z.array(method).min(1).optional(),
  fees: fees.optional(),
  priority: z.number().int().min(0).max(1000).optional(),
  checkout: checkout.default('suypay'),
  pix_automatic_status: pixAutomaticStatus.default('unknown'),
  verify: z.boolean().default(true),
})

providerRoutes.post('/provider-accounts', async (c) => {
  const input = await body(c, createSchema)
  const adapter = providers[input.provider]
  if (!adapter) throw badRequest(`Não conhecemos a conta “${input.provider}”.`, 'provider')
  if (adapter.environments && !adapter.environments.includes(input.environment)) throw badRequest(`${adapter.name} não oferece esse ambiente de integração.`, 'environment')
  if (adapter.id === 'sandbox' && input.environment !== 'sandbox') throw badRequest('A conta de teste só funciona no modo de teste.', 'environment')
  for (const f of adapter.credentialFields) if (!f.optional && !input.credentials[f.key]) throw badRequest(`Preencha “${f.label}”.`, `credentials.${f.key}`)
  const methods = input.methods ?? adapter.methods
  validateProviderMethods(adapter.id, methods, input.credentials)
  if (input.fees) validateInstallmentFees(adapter.id, input.fees)
  if (input.checkout === 'provider' && !adapter.capabilities?.hostedCheckout) throw checkoutError(adapter.name)
  if (input.pix_automatic_status !== 'unknown' && !adapter.pixAutomatic) throw badRequest(`${adapter.name} não oferece Pix Automático.`, 'pix_automatic_status')
  // Pix accounts for Efí must always prove the certificate works before becoming chargeable.
  if ((input.verify || adapter.id === 'efi' && methods.includes('pix')) && adapter.verify) {
    try {
      await adapter.verify({ credentials: input.credentials, environment: input.environment })
    } catch (e) {
      const why = e instanceof ProviderError && e.code === 'invalid_credentials'
        ? `As chaves não funcionaram${input.environment === 'sandbox' ? ' no modo de teste. Elas são de teste mesmo?' : ' em produção. Elas são de produção mesmo?'}`
        : e instanceof ProviderError && e.code === 'provider_unavailable' ? `${adapter.name} não respondeu agora. Tente de novo em instantes.` : 'Confira as chaves.'
      throw new ApiError(422, 'provider_error', `Não conseguimos entrar na sua conta ${adapter.name}. ${why}`, { code: e instanceof ProviderError ? e.code : 'unknown', details: (e as Error).message })
    }
  }
  const ref = { id: id('pa'), org_id: c.get('auth').orgId }
  const row = {
    ...ref, provider: adapter.id, label: input.label, environment: input.environment,
    credentials: accountCredentials.seal(ref, input.credentials), methods, fees: (input.fees ?? adapter.defaultFees) as any,
    priority: input.priority ?? (await sql`select coalesce(max(priority), 0) + 1 as next from provider_accounts where org_id = ${ref.org_id} and environment = ${input.environment}`)[0].next,
    webhook_secret: accountToken.seal(ref, randomString(32)), checkout: input.checkout,
    pix_automatic_status: adapter.capabilities?.pixAutomaticAlways ? 'available' : input.pix_automatic_status,
  }
  const [a] = await sql.begin(async (tx) => {
    await rejectDuplicateCredentials(tx, ref.org_id, adapter.id, input.environment, input.credentials)
    return tx`insert into provider_accounts ${tx(row)} returning *`
  })
  if (methods.includes('pix') && managedPixWebhookReady(adapter.id, input.environment)) {
    try {
      const url = serializeAccount(a, env.APP_URL).webhook_url
      if (!url) throw new Error('O endereço mTLS do webhook não está configurado.')
      await configurePixWebhook(adapter.id, { credentials: input.credentials, environment: input.environment }, url)
    } catch (e) {
      await sql`delete from provider_accounts where id = ${a.id} and org_id = ${ref.org_id}`
      const scopes = adapter.id === 'efi' ? 'webhook.read e webhook.write' : 'permissão para cadastrar webhook'
      throw new ApiError(422, 'provider_error', `Não conseguimos cadastrar o webhook Pix no ${adapter.name}. Confira se a integração permite ${scopes} e tente novamente. ${e instanceof ProviderError ? e.message : ''}`)
    }
  }
  return c.json(serializeAccount(a, env.APP_URL), 201)
})

providerRoutes.put('/provider-accounts/order', async (c) => {
  const input = await body(c, z.object({ environment: z.enum(['sandbox', 'production']), ids: z.array(z.string()).min(1) }))
  if (new Set(input.ids).size !== input.ids.length) throw badRequest('A lista contém contas repetidas.', 'ids')
  const orgId = c.get('auth').orgId
  await sql.begin(async (tx) => {
    const rows = await tx`select id from provider_accounts where org_id = ${orgId} and environment = ${input.environment} order by id for update`
    if (rows.length !== input.ids.length || rows.some((r) => !input.ids.includes(r.id))) throw badRequest('A lista de contas mudou. Atualize a página e tente novamente.', 'ids')
    for (const [index, accountId] of input.ids.entries()) {
      await tx`update provider_accounts set priority = ${index + 1} where id = ${accountId} and org_id = ${orgId}`
    }
  })
  return c.json({ data: input.ids })
})

providerRoutes.post('/provider-accounts/:id/fees/preview', async (c) => {
  const [account] = await sql`select * from provider_accounts where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!account) throw notFound('Conta')
  const provider = providers[account.provider]
  if (!provider?.fetchFees) throw badRequest('Essa conta não oferece consulta de taxas pela API.', 'provider')
  return c.json(await provider.fetchFees({ environment: account.environment, credentials: credentialsOf(account as any) }))
})

providerRoutes.patch('/provider-accounts/:id', async (c) => {
  const input = await body(c, z.object({
    label: z.string().min(1).max(80).optional(), enabled: z.boolean().optional(), priority: z.number().int().min(0).max(1000).optional(),
    methods: z.array(method).min(1).optional(), fees: fees.optional(), credentials: z.record(z.string(), z.string()).optional(), checkout: checkout.optional(),
    pix_automatic_status: pixAutomaticStatus.optional(),
  }))
  const [cur] = await sql`select * from provider_accounts where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!cur) throw notFound('Conta')
  const patch: Record<string, unknown> = {}
  let mergedCredentials: Record<string, string> | undefined
  const currentCredentials = credentialsOf(cur as any)
  if (input.label !== undefined) patch.label = input.label
  if (input.enabled !== undefined) patch.enabled = input.enabled
  if (input.priority !== undefined) patch.priority = input.priority
  if (input.methods) {
    patch.methods = sql.array(input.methods)
  }
  if (input.fees) { validateInstallmentFees(cur.provider, input.fees); patch.fees = sql.json(input.fees as any) }
  if (input.checkout) {
    if (input.checkout === 'provider' && !providers[cur.provider]?.capabilities?.hostedCheckout) throw checkoutError(providers[cur.provider]?.name ?? cur.provider)
    patch.checkout = input.checkout
  }
  if (input.pix_automatic_status) {
    if (!providers[cur.provider]?.pixAutomatic && input.pix_automatic_status !== 'unknown') throw badRequest(`${providers[cur.provider]?.name ?? cur.provider} não oferece Pix Automático.`, 'pix_automatic_status')
    patch.pix_automatic_status = providers[cur.provider]?.capabilities?.pixAutomaticAlways ? 'available' : input.pix_automatic_status
  }
  // merge so the dashboard can send only the fields that changed (secrets are never sent back)
  if (input.credentials) {
    mergedCredentials = { ...currentCredentials, ...Object.fromEntries(Object.entries(input.credentials).filter(([, v]) => v !== '')) }
    patch.credentials = accountCredentials.seal(cur as any, mergedCredentials)
  }
  if (input.methods) validateProviderMethods(cur.provider, input.methods, mergedCredentials ?? currentCredentials)
  const accountMethods = input.methods ?? cur.methods
  const webhookCredentials = mergedCredentials ?? currentCredentials
  if (accountMethods.includes('pix') && (mergedCredentials || input.methods) && managedPixWebhookReady(cur.provider, cur.environment)) {
    try {
      const url = serializeAccount({ ...cur, methods: accountMethods }, env.APP_URL).webhook_url
      if (!url) throw new Error('O endereço mTLS do webhook não está configurado.')
      await configurePixWebhook(cur.provider, { credentials: webhookCredentials, environment: cur.environment }, url)
    } catch (e) {
      throw new ApiError(422, 'provider_error', `Não conseguimos atualizar o webhook Pix no ${providers[cur.provider]?.name ?? cur.provider}. ${e instanceof ProviderError ? e.message : 'Tente novamente.'}`)
    }
  }
  if (!Object.keys(patch).length) return c.json(serializeAccount(cur, env.APP_URL))
  const before = coverage(await accountsOf(cur.org_id, cur.environment))
  const [a] = await sql.begin(async (tx) => {
    if (mergedCredentials) await rejectDuplicateCredentials(tx, cur.org_id, cur.provider, cur.environment, mergedCredentials, cur.id)
    return tx`update provider_accounts set ${tx(patch as any)} where id = ${cur.id} returning *`
  })
  // a fee, method or on/off change can leave small amounts with no account (or with no second one): said now, not at the first failed sale
  const warnings = coverageWarnings(before, coverage(await accountsOf(cur.org_id, cur.environment)))
  return c.json({ ...serializeAccount(a, env.APP_URL), warnings })
})

providerRoutes.post('/provider-accounts/:id/webhook/sync', async (c) => {
  const [account] = await sql`select * from provider_accounts where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!account) throw notFound('Conta')
  if (account.provider !== 'inter' && account.provider !== 'efi') throw badRequest('Esta conta não usa cadastro automático de webhook Pix.', 'provider')
  if (account.provider === 'efi' && !account.methods.includes('pix')) throw badRequest('Ative Pix nas formas aceitas para cadastrar os avisos da Efí.', 'methods')
  if (!managedPixWebhookReady(account.provider, account.environment)) throw badRequest(`A confirmação de Pix do ${providers[account.provider]?.name ?? account.provider} ainda está em modo de consulta. Configure o receptor mTLS desta instalação antes de cadastrar avisos.`, 'webhook')
  try {
    const url = serializeAccount(account, env.APP_URL).webhook_url
    if (!url) throw new Error('O endereço mTLS do webhook não está configurado.')
    await configurePixWebhook(account.provider, { credentials: credentialsOf(account as any), environment: account.environment }, url)
  } catch (e) {
    throw new ApiError(422, 'provider_error', `Não conseguimos cadastrar o webhook Pix no ${providers[account.provider]?.name ?? account.provider}. ${e instanceof ProviderError ? e.message : 'Tente novamente.'}`)
  }
  return c.json({ ok: true })
})

providerRoutes.get('/provider-accounts/:id/webhook/status', async (c) => {
  const [account] = await sql`select * from provider_accounts where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!account) throw notFound('Conta')
  if (account.provider !== 'inter' && account.provider !== 'efi') throw badRequest('Esta conta não usa cadastro automático de webhook Pix.', 'provider')
  if (account.provider === 'efi' && !account.methods.includes('pix')) return c.json({ ok: true, mode: 'push', registered: false, not_applicable: true })
  if (!managedPixWebhookReady(account.provider, account.environment)) return c.json({ ok: false, mode: 'polling', registered: false })
  try {
    const expected = serializeAccount(account, env.APP_URL).webhook_url
    if (!expected) return c.json({ ok: false, mode: 'polling', registered: false })
    const actual = await readPixWebhook(account.provider, { credentials: credentialsOf(account as any), environment: account.environment })
    return c.json({ ok: webhookMatches(account.provider, actual, expected), mode: 'push', registered: !!actual })
  } catch (e) {
    throw new ApiError(502, 'provider_error', `Não conseguimos consultar o webhook Pix no ${providers[account.provider]?.name ?? account.provider}. ${e instanceof ProviderError ? e.message : 'Tente novamente.'}`)
  }
})

providerRoutes.delete('/provider-accounts/:id', async (c) => {
  const [cur] = await sql`select org_id, environment from provider_accounts where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!cur) throw notFound('Conta')
  const before = coverage(await accountsOf(cur.org_id, cur.environment))
  const r = await sql`delete from provider_accounts where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!r.count) throw notFound('Conta')
  return c.json({ deleted: true, warnings: coverageWarnings(before, coverage(await accountsOf(cur.org_id, cur.environment))) })
})

providerRoutes.post('/provider-accounts/:id/verify', async (c) => {
  const [a] = await sql`select * from provider_accounts where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!a) throw notFound('Conta')
  const adapter = providers[a.provider]
  const started = Date.now()
  try {
    await adapter.verify?.({ credentials: credentialsOf(a as any), environment: a.environment })
    return c.json({ ok: true, latency_ms: Date.now() - started })
  } catch (e) {
    return c.json({ ok: false, code: e instanceof ProviderError ? e.code : 'unknown', error: e instanceof ProviderError ? describeError(e, adapter.name) : (e as Error).message, latency_ms: Date.now() - started })
  }
})

// ── Routing rules ─────────────────────────────────────────────
const ruleSchema = z.object({
  name: z.string().min(1).max(80),
  position: z.number().int().min(0).default(0),
  enabled: z.boolean().default(true),
  strategy: z.enum(['lowest_cost', 'priority', 'availability', 'approval', 'fixed']),
  conditions: z.object({
    methods: z.array(method).optional(), min_amount: z.number().int().min(0).optional(), max_amount: z.number().int().min(0).optional(),
    metadata: z.record(z.string(), z.string()).optional(),
  }).default({}),
  accounts: z.array(z.string()).default([]),
  failover: z.boolean().default(true),
})

providerRoutes.get('/routing-rules', async (c) => {
  const rows = await sql`select * from routing_rules where org_id = ${c.get('auth').orgId} order by position, created_at`
  return c.json({ data: rows.map((r) => ({ object: 'routing_rule', ...r, org_id: undefined })) })
})

providerRoutes.post('/routing-rules', async (c) => {
  const input = await body(c, ruleSchema)
  const [r] = await sql`insert into routing_rules ${sql({ id: id('rr'), org_id: c.get('auth').orgId, ...input, conditions: input.conditions as any })} returning *`
  return c.json({ object: 'routing_rule', ...r, org_id: undefined }, 201)
})

providerRoutes.patch('/routing-rules/:id', async (c) => {
  const input = await body(c, ruleSchema.partial())
  const patch: Record<string, unknown> = { ...input }
  if (input.conditions) patch.conditions = sql.json(input.conditions as any)
  if (input.accounts) patch.accounts = sql.array(input.accounts)
  for (const k of Object.keys(patch)) if (patch[k] === undefined) delete patch[k]
  if (!Object.keys(patch).length) throw badRequest('Nothing to update')
  const [r] = await sql`update routing_rules set ${sql(patch as any)} where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId} returning *`
  if (!r) throw notFound('Regra')
  return c.json({ object: 'routing_rule', ...r, org_id: undefined })
})

providerRoutes.delete('/routing-rules/:id', async (c) => {
  const r = await sql`delete from routing_rules where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId}`
  if (!r.count) throw notFound('Regra')
  return c.json({ deleted: true })
})

/** Dry-run: which provider would take this payment, and why */
providerRoutes.post('/routing/simulate', async (c) => {
  const input = await body(c, z.object({ method, amount: z.number().int().positive(), installments: z.number().int().min(1).max(21).default(1), metadata: z.record(z.string(), z.string()).default({}) }))
  const d = await decideRoute(c.get('auth').orgId, c.get('auth').mode, input.method, input.amount, input.metadata, input.method === 'card' ? input.installments : 1)
  return c.json({
    rule: d.rule, strategy: d.strategy, failover: d.failover, excluded: d.excluded,
    candidates: d.candidates.map((x, i) => ({
      rank: i + 1, account_id: x.account.id, provider: x.account.provider, label: x.account.label,
      estimated_fee: x.estimatedFee, net: input.amount - x.estimatedFee, priority: x.account.priority, health: x.health, approval_rate: x.approval ?? null,
    })),
  })
})
