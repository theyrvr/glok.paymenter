import { z } from 'zod'
import { sql } from '../lib/db.js'
import { keyset, listOf, pageOf } from '../lib/page.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { describeError, getProvider, ProviderError, type AuthorizationStatus, type Frequency, type ProviderEvent } from '../providers/index.js'
import { emit, type EventType } from './events.js'
import { recordFailure, recordSuccess } from './health.js'
import { applyProviderUpdate, cleanTracking, contextFor, customerSchema, notificationUrl, paymentWithCustomer, trackingSchema, upsertCustomer } from './payments.js'
import { envForMode, estimateFee, type AccountRow, type Mode } from './routing.js'
import { serializeSubscription } from './serialize.js'

const FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'semiannually', 'annually'] as const
const today = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10) // São Paulo date

export const createSubscriptionSchema = z.object({
  /** pix_automatic: approved once in the bank app · card: a card saved in Sarah's vault, charged by Sarah on each cycle */
  method: z.enum(['pix_automatic', 'card']).default('pix_automatic'),
  card_id: z.string().startsWith('card_', 'O id do cartão começa com card_.').optional(),
  customer: customerSchema,
  frequency: z.enum(FREQUENCIES),
  /** Cents per cycle. Omit for a variable amount (you send the amount of each cycle). */
  amount: z.number().int().positive().max(100_000_000).optional(),
  /** Charged when the customer approves. Defaults to `amount`. */
  first_amount: z.number().int().positive().max(100_000_000).optional(),
  description: z.string().max(140).optional(),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a data no formato AAAA-MM-DD.').optional(),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a data no formato AAAA-MM-DD.').optional(),
  retry: z.boolean().default(true),
  metadata: z.record(z.string(), z.string()).default({}),
  provider_account_id: z.string().optional(),
  /** Where the subscription came from (utm_*, src, sck, click ids): copied to every cycle */
  tracking: trackingSchema.optional(),
}).refine((s) => s.amount || s.first_amount, { message: 'Informe o valor de cada cobrança (ou ao menos o da primeira).', path: ['amount'] })
  .refine((s) => s.method === 'card' || !!s.customer.document, { message: 'O Pix Automático precisa do CPF ou CNPJ do cliente.', path: ['customer', 'document'] })
  .refine((s) => s.method === 'card' || !s.card_id, { message: 'card_id é só para assinatura por cartão (method: card).', path: ['card_id'] })

export function addPeriod(date: string, f: Frequency, times = 1) {
  const d = new Date(`${date}T12:00:00Z`)
  if (f === 'weekly') d.setUTCDate(d.getUTCDate() + 7 * times)
  else d.setUTCMonth(d.getUTCMonth() + { monthly: 1, quarterly: 3, semiannually: 6, annually: 12 }[f] * times)
  return d.toISOString().slice(0, 10)
}

async function withCustomer(s: any) {
  const [c] = s.customer_id ? await sql`select * from customers where id = ${s.customer_id}` : []
  return serializeSubscription(s, c)
}

export async function getSubscription(orgId: string, subId: string) {
  const [s] = await sql`select * from subscriptions where id = ${subId} and org_id = ${orgId}`
  if (!s) throw notFound('Assinatura')
  return s
}

/** Accounts that can run a Pix Automático in this mode, cheapest Pix first. */
async function candidates(orgId: string, mode: Mode, accountId?: string) {
  const rows = await sql<AccountRow[]>`select * from provider_accounts where org_id = ${orgId} and environment = ${envForMode(mode)} and enabled order by priority, created_at`
  const able = rows.filter((a) => (accountId ? a.id === accountId : true) && getProvider(a.provider).pixAutomatic && a.methods.includes('pix') && a.pix_automatic_status !== 'unavailable')
  return able.sort((x, y) => Number(y.pix_automatic_status === 'available') - Number(x.pix_automatic_status === 'available') || estimateFee(x, 'pix', 10000) - estimateFee(y, 'pix', 10000) || x.priority - y.priority)
}

// Only a feature-specific denial changes account eligibility. A generic 401/403 can mean bad keys.
function recurringNotAllowed(error: ProviderError) {
  if (error.code === 'account_not_enabled') return true
  const feature = /pix.?autom[aá]tico|pix.?recurr|recurring|recorr[eê]n/i.test(error.message)
  const denied = /n[aã]o.{0,30}(habilitad|liberad|permitid|autorizad|dispon[ií]vel)|not.{0,30}(enabled|available|allowed|authorized)|sem (permiss[aã]o|acesso)|permission denied|feature not enabled/i.test(error.message)
  return [400, 403, 422].includes(error.status ?? 0) && feature && denied
}

/**
 * Create the authorization at the first account that supports Pix Automático. The response carries the QR code
 * the customer scans: it pays the first cycle and approves the next ones in one step (BCB "jornada 3").
 */
export async function createSubscription(orgId: string, mode: Mode, input: z.infer<typeof createSubscriptionSchema>) {
  if (input.method === 'card') return createCardSubscription(orgId, mode, input)
  const accounts = await candidates(orgId, mode, input.provider_account_id)
  if (!accounts.length) {
    throw new ApiError(400, 'invalid_request', input.provider_account_id
      ? 'Essa conta não está disponível para Pix Automático. Confira se o recurso está liberado em Contas conectadas.'
      : `Nenhuma conta conectada${mode === 'test' ? ' no modo de teste' : ''} está disponível para Pix Automático. Confira as contas em Contas conectadas.`, { code: 'account_not_enabled' })
  }
  const start = input.start_date ?? today()
  if (start < today()) throw badRequest('A data de início não pode estar no passado.', 'start_date')
  const customer = await upsertCustomer(orgId, mode, input.customer)
  const subId = id('sub')
  const firstAmount = input.first_amount ?? input.amount!

  let lastError = 'Nenhuma conta conseguiu criar o Pix Automático.'
  let attempted = false
  let accessDenied = false
  for (const account of accounts) {
    const adapter = getProvider(account.provider)
    const address = input.customer.address
    if (adapter.capabilities?.pixAutomaticRequires?.includes('address') && !(address?.zip && address.street && address.number && address.city && address.state)) {
      lastError = `${adapter.name} precisa do endereço completo do cliente para Pix Automático.`
      if (input.provider_account_id) throw badRequest(lastError, 'customer.address')
      continue
    }
    attempted = true
    const started = Date.now()
    try {
      const auth = await adapter.pixAutomatic!.createAuthorization(contextFor(account), {
        reference: subId, customer: input.customer, frequency: input.frequency, amount: input.amount ?? null, firstAmount,
        description: input.description, startDate: start, endDate: input.end_date, retry: input.retry, notificationUrl: notificationUrl(account),
      })
      await recordSuccess(account.id, Date.now() - started)
      const row = {
        id: subId, org_id: orgId, mode, status: auth.status, customer_id: customer.id, description: input.description ?? null,
        amount: input.amount ?? null, first_amount: firstAmount, frequency: input.frequency, start_date: start, end_date: input.end_date ?? null,
        next_charge_date: addPeriod(start, input.frequency), retry: input.retry, provider: account.provider, provider_account_id: account.id,
        provider_authorization_id: auth.providerAuthorizationId, qr_code: auth.qrCode ?? null, qr_code_base64: auth.qrCodeBase64 ?? null,
        approval_url: auth.url ?? null, metadata: input.metadata as any, tracking: cleanTracking(input.tracking) as any,
      }
      const [s] = await sql`insert into subscriptions ${sql(row)} returning *`
      // The authorization is already live; a status-label update must never trigger another provider attempt.
      if (account.pix_automatic_status !== 'available') await sql`update provider_accounts set pix_automatic_status = 'available' where id = ${account.id}`.catch(() => null)
      const out = await withCustomer(s)
      await emit(orgId, 'subscription.created', out, { provider: account.provider })
      return out
    } catch (e) {
      const err = e instanceof ProviderError ? e : new ProviderError(account.provider, (e as Error).message, false)
      lastError = describeError(err, adapter.name)
      if (recurringNotAllowed(err)) {
        accessDenied = true
        lastError = `${adapter.name} não liberou Pix Automático para esta conta. Peça a liberação e atualize a conta em Contas conectadas.`
        await sql`update provider_accounts set pix_automatic_status = 'unavailable' where id = ${account.id}`
        if (input.provider_account_id) throw new ApiError(400, 'provider_error', lastError, { code: 'account_not_enabled' })
        continue
      }
      if (err.retriable) { await recordFailure(account.id); continue }
      throw new ApiError(err.status === 401 || err.status === 403 ? 502 : 400, 'provider_error', lastError, { code: err.code })
    }
  }
  if (!attempted) throw badRequest(lastError, 'customer.address')
  if (accessDenied) throw new ApiError(400, 'provider_error', lastError, { code: 'account_not_enabled' })
  throw new ApiError(502, 'provider_error', lastError, { code: 'provider_unavailable' })
}

const STATUS_EVENT: Partial<Record<AuthorizationStatus, EventType>> = {
  active: 'subscription.activated', canceled: 'subscription.canceled', refused: 'subscription.refused', expired: 'subscription.expired',
}

/** A provider said the authorization changed (approved in the bank app, refused, canceled by the payer...). */
export async function applyAuthorizationUpdate(account: AccountRow, auth: NonNullable<ProviderEvent['authorization']>, raw?: unknown) {
  const [s] = await sql`select * from subscriptions where provider_account_id = ${account.id} and provider_authorization_id = ${auth.providerAuthorizationId}`
  if (!s || s.status === auth.status) return s
  const [u] = await sql`update subscriptions set status = ${auth.status}, canceled_at = ${auth.status === 'canceled' ? new Date() : s.canceled_at},
    updated_at = now() where id = ${s.id} returning *`
  if (STATUS_EVENT[auth.status]) await emit(s.org_id, STATUS_EVENT[auth.status]!, await withCustomer(u), { provider: account.provider, raw })
  return u
}

/** A cycle created by the provider itself (Woovi) shows up as a regular Pix payment in Sarah. */
export async function recordRecurringCharge(account: AccountRow, ev: ProviderEvent) {
  const rc = ev.recurringCharge!
  const [s] = await sql`select * from subscriptions where provider_account_id = ${account.id} and provider_authorization_id = ${rc.providerAuthorizationId}`
  if (!s) return null
  const [existing] = await sql`select * from payments where provider_account_id = ${account.id} and provider_payment_id = ${rc.payment.providerPaymentId}`
  if (existing) return applyProviderUpdate(existing, { status: rc.payment.status, paidAt: rc.payment.paidAt, endToEndId: rc.payment.endToEndId, raw: ev.raw })
  const fee = estimateFee(account, 'pix', rc.amount)
  const row = {
    id: id('pay'), org_id: s.org_id, mode: s.mode, method: 'pix', status: rc.payment.status, amount: rc.amount, currency: 'BRL',
    description: s.description ?? 'Pix Automático', customer_id: s.customer_id, metadata: s.metadata, tracking: s.tracking ?? null, provider: account.provider,
    provider_account_id: account.id, provider_payment_id: rc.payment.providerPaymentId, subscription_id: s.id, fee, net: rc.amount - fee,
    next_action: { type: 'none' } as any, paid_at: rc.payment.paidAt ? new Date(rc.payment.paidAt) : null, end_to_end_id: rc.payment.endToEndId ?? null,
  }
  const [p] = await sql`insert into payments ${sql(row)} returning *`
  const out = await paymentWithCustomer(p)
  await emit(s.org_id, 'payment.created', out, { paymentId: p.id, provider: account.provider })
  if (p.status === 'succeeded') await emit(s.org_id, 'payment.succeeded', out, { paymentId: p.id, provider: account.provider })
  await sql`update subscriptions set next_charge_date = ${addPeriod(s.next_charge_date ?? s.start_date, s.frequency)}, updated_at = now() where id = ${s.id} and next_charge_date <= ${today()}`
  return p
}

export const chargeSchema = z.object({
  amount: z.number().int().positive().max(100_000_000).optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a data no formato AAAA-MM-DD.').optional(),
  description: z.string().max(140).optional(),
})

/**
 * Charge one cycle of an active Pix Automático (providers where we create the cycles: Asaas).
 * The rules of Pix Automático ask for the instruction 2 to 10 days before the due date.
 */
export async function chargeSubscription(orgId: string, subId: string, input: z.infer<typeof chargeSchema>) {
  const s = await getSubscription(orgId, subId)
  if (s.method === 'card') return chargeCardCycle(s, input)
  if (s.status !== 'active') throw badRequest('Esse Pix Automático ainda não foi aprovado pelo cliente, ou já foi encerrado.')
  const [a] = await sql<AccountRow[]>`select * from provider_accounts where id = ${s.provider_account_id}`
  if (!a) throw badRequest('A conta deste Pix Automático foi desconectada.')
  const adapter = getProvider(a.provider)
  if (!adapter.pixAutomatic?.chargeCycle) throw badRequest(`Na ${adapter.name}, as cobranças de cada ciclo são criadas sozinhas na data certa.`)
  const amount = input.amount ?? (s.amount != null ? Number(s.amount) : null)
  if (!amount) throw badRequest('Esse Pix Automático tem valor variável: informe o valor da cobrança.', 'amount')
  const due = input.due_date ?? s.next_charge_date ?? addPeriod(today(), 'weekly')
  const dueAt = new Date(`${due}T12:00:00Z`)
  let businessDays = 0
  for (let d = new Date(`${today()}T12:00:00Z`); d < dueAt && businessDays <= 10; d.setUTCDate(d.getUTCDate() + 1)) {
    const next = new Date(d.getTime() + 86400_000)
    if (next.getUTCDay() !== 0 && next.getUTCDay() !== 6) businessDays++
  }
  if (!Number.isFinite(dueAt.getTime()) || businessDays < 2 || businessDays > 10) throw badRequest('O vencimento precisa ficar entre 2 e 10 dias úteis a partir de hoje.', 'due_date')

  const [c] = await sql`select * from customers where id = ${s.customer_id}`
  const paymentId = id('pay')
  const fee = estimateFee(a, 'pix', amount)
  await sql`insert into payments ${sql({
    id: paymentId, org_id: orgId, mode: s.mode, method: 'pix', status: 'processing', amount, currency: 'BRL', description: input.description ?? s.description ?? 'Pix Automático',
    customer_id: s.customer_id, metadata: s.metadata, tracking: s.tracking ?? null, subscription_id: s.id, provider: a.provider, provider_account_id: a.id, expires_at: new Date(`${due}T23:59:59-03:00`),
  })}`
  try {
    const res = await adapter.pixAutomatic.chargeCycle(contextFor(a), s.provider_authorization_id, {
      reference: paymentId, amount, dueDate: due, description: input.description ?? s.description,
      customer: { name: c.name, email: c.email, document: c.document, phone: c.phone, address: c.address },
    })
    const [p] = await sql`update payments set status = ${res.status}, provider_payment_id = ${res.providerPaymentId}, fee = ${res.fee ?? fee}, net = ${amount - (res.fee ?? fee)},
      next_action = ${sql.json({ type: 'none' })}, updated_at = now() where id = ${paymentId} returning *`
    await sql`update subscriptions set next_charge_date = ${addPeriod(due, s.frequency)}, updated_at = now() where id = ${s.id}`
    const out = await paymentWithCustomer(p)
    await emit(orgId, 'payment.created', out, { paymentId, provider: a.provider })
    return out
  } catch (e) {
    const err = e instanceof ProviderError ? e : new ProviderError(a.provider, (e as Error).message, false)
    const msg = describeError(err, adapter.name)
    const [p] = await sql`update payments set status = 'failed', failure_reason = ${msg}, failure_code = ${err.code}, updated_at = now() where id = ${paymentId} returning *`
    const out = await paymentWithCustomer(p)
    await emit(orgId, 'payment.failed', out, { paymentId, provider: a.provider })
    return out
  }
}

export async function cancelSubscription(orgId: string, subId: string) {
  const s = await getSubscription(orgId, subId)
  if (['canceled', 'refused', 'expired'].includes(s.status)) throw badRequest('Essa assinatura já está encerrada.')
  // a card subscription lives only in Sarah: nothing to cancel at the accounts
  const [a] = s.method === 'card' ? [] : await sql<AccountRow[]>`select * from provider_accounts where id = ${s.provider_account_id}`
  if (a) {
    const adapter = getProvider(a.provider)
    try {
      await adapter.pixAutomatic!.cancelAuthorization(contextFor(a), s.provider_authorization_id)
    } catch (e) {
      if (e instanceof ProviderError && e.code !== 'not_found') throw new ApiError(502, 'provider_error', describeError(e, adapter.name), { code: e.code })
    }
  }
  const [u] = await sql`update subscriptions set status = 'canceled', canceled_at = now(), updated_at = now() where id = ${s.id} returning *`
  // a card subscription still waiting for its card: the link where the customer would type it stops working too
  if (s.method === 'card' && s.status === 'pending') await sql`update payments set status = 'canceled', updated_at = now() where subscription_id = ${s.id} and status = 'requires_method'`
  const out = await withCustomer(u)
  await emit(orgId, 'subscription.canceled', out, { provider: s.provider })
  return out
}

export async function subscriptionDetail(orgId: string, subId: string) {
  const s = await getSubscription(orgId, subId)
  const payments = await sql`select id, status, amount, paid_at, failure_reason, created_at, expires_at from payments where subscription_id = ${s.id} order by created_at desc limit 50`
  return { ...(await withCustomer(s)), payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })) }
}

export async function listSubscriptions(orgId: string, mode: Mode, q: Record<string, string>) {
  const pg = pageOf(q, { def: 50 })
  const rows = await sql`
    select s.*, cu.name as customer_name, cu.email as customer_email from subscriptions s left join customers cu on cu.id = s.customer_id
    where s.org_id = ${orgId} and s.mode = ${mode} ${q.status ? sql`and s.status = ${q.status}` : sql``}
      ${keyset(pg, 'subscriptions', 's')}
    order by s.created_at desc, s.id desc limit ${pg.limit + 1} offset ${pg.offset}`
  return listOf(rows, pg, (s) => ({ ...serializeSubscription(s), customer: { id: s.customer_id, name: s.customer_name, email: s.customer_email } }))
}

/**
 * Daily: create the next cycle of every active fixed-amount Pix Automático whose due date is 3 days away,
 * on providers where Sarah creates the cycles. Runs from the reconciliation cron.
 */
export async function runDueCycles() {
  const horizon = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10)
  const cards = await runCardCycles()
  const due = await sql`
    select s.id, s.org_id, s.provider from subscriptions s
    where s.method = 'pix_automatic' and s.status = 'active' and s.amount is not null and s.next_charge_date <= ${horizon}
      and (s.end_date is null or s.next_charge_date <= s.end_date)
      and not exists (select 1 from payments p where p.subscription_id = s.id and p.created_at > now() - interval '2 days')
    limit 200`
  let created = 0
  for (const s of due) {
    if (!getProvider(s.provider).pixAutomatic?.chargeCycle) continue
    try {
      const sub = await getSubscription(s.org_id, s.id)
      // a late cycle is pushed to the earliest date the rules allow
      await chargeSubscription(s.org_id, s.id, { due_date: sub.next_charge_date > horizon ? sub.next_charge_date : horizon })
      created++
    } catch (e) {
      console.error(`[cycles ${s.id}]`, (e as Error).message)
    }
  }
  return { due: due.length, created, cards }
}

/** Test mode only: the customer "approves" a sandbox Pix Automático and pays the first cycle. */
export async function simulateApproval(orgId: string, subId: string) {
  const s = await getSubscription(orgId, subId)
  if (s.method === 'card') throw badRequest('Assinatura por cartão não tem aprovação para simular: a primeira cobrança já aprova.')
  if (s.mode !== 'test' || s.provider !== 'sandbox') throw badRequest('Só dá para simular na conta de teste.')
  if (s.status !== 'pending') throw badRequest('Esse Pix Automático não está esperando aprovação.')
  const [a] = await sql<AccountRow[]>`select * from provider_accounts where id = ${s.provider_account_id}`
  const amount = Number(s.first_amount)
  const fee = estimateFee(a, 'pix', amount)
  const [p] = await sql`insert into payments ${sql({
    id: id('pay'), org_id: orgId, mode: 'test', method: 'pix', status: 'succeeded', amount, currency: 'BRL', description: s.description ?? 'Pix Automático',
    customer_id: s.customer_id, metadata: s.metadata, subscription_id: s.id, provider: 'sandbox', provider_account_id: a.id,
    provider_payment_id: `sbx_first_${s.id}`, fee, net: amount - fee, next_action: { type: 'none' } as any, paid_at: new Date(),
  })} returning *`
  await emit(orgId, 'payment.succeeded', await paymentWithCustomer(p), { paymentId: p.id, provider: 'sandbox' })
  return applyAuthorizationUpdate(a, { providerAuthorizationId: s.provider_authorization_id, status: 'active' }, { simulated: true }).then(withCustomer)
}

// ── Assinatura por cartão ─────────────────────────────────────
// The card stays in Sarah's vault and Sarah charges each cycle itself, through routing: any account that takes
// vault cards can charge it, and a cycle fails over to another account like any payment. The first charge is made
// with the buyer present (CVC still in the vault); the cycles go as merchant-initiated recurring charges.

/** One try plus three retries, two days apart (the same as the banks do for Pix Automático) */
const CARD_ATTEMPTS = 4

async function createCardSubscription(orgId: string, mode: Mode, input: z.infer<typeof createSubscriptionSchema>) {
  const { getCard } = await import('./cards.js')
  const card = input.card_id ? await getCard(orgId, mode, input.card_id) : null
  const start = input.start_date ?? today()
  if (start < today()) throw badRequest('A data de início não pode estar no passado.', 'start_date')
  if (input.end_date && input.end_date < start) throw badRequest('O fim não pode vir antes do início.', 'end_date')
  if (!card && start !== today()) throw badRequest('Sem card_id, o cliente cadastra o cartão pagando o primeiro ciclo: a assinatura começa hoje.', 'start_date')
  if (input.provider_account_id) {
    const [a] = await sql<AccountRow[]>`select * from provider_accounts where id = ${input.provider_account_id} and org_id = ${orgId} and environment = ${envForMode(mode)} and enabled`
    if (!a || !getProvider(a.provider).capabilities?.vaultCard) throw badRequest('Essa conta não recebe cartão salvo na Sarah.', 'provider_account_id')
  }
  const customer = await upsertCustomer(orgId, mode, input.customer)
  if (card?.customer_id && card.customer_id !== customer.id) throw badRequest('Esse cartão é de outro cliente.', 'card_id')
  const chargeNow = start === today()
  const row = {
    id: id('sub'), org_id: orgId, mode, method: 'card', card_id: card?.id ?? null, status: chargeNow ? 'pending' : 'active', customer_id: customer.id,
    description: input.description ?? null, amount: input.amount ?? null, first_amount: input.first_amount ?? input.amount!, frequency: input.frequency,
    start_date: start, end_date: input.end_date ?? null, next_charge_date: chargeNow ? addPeriod(start, input.frequency) : start, retry: input.retry,
    provider: null, provider_account_id: input.provider_account_id ?? null, metadata: input.metadata as any, tracking: cleanTracking(input.tracking) as any,
  }
  const [s] = await sql`insert into subscriptions ${sql(row)} returning *`
  if (!card) {
    // No card yet: the customer types it on a card-only payment link (into the vault, never here). Paying the first
    // cycle saves the card on the subscription (routes/public.ts) and activates it; the next cycles charge it alone.
    const { createPayment } = await import('./payments.js')
    try {
      const link = await createPayment(orgId, mode, {
        amount: Number(s.first_amount), currency: 'BRL', description: s.description ?? 'Assinatura', metadata: s.metadata ?? {},
        customer: input.customer, payment_methods: ['card'], provider_account_id: s.provider_account_id ?? undefined, tracking: s.tracking ?? undefined,
      } as any, `sub:${s.id}:link`, undefined, { subscriptionId: s.id })
      const [u] = await sql`update subscriptions set approval_url = ${link.payment_url ?? null} where id = ${s.id} returning *`
      const out = await withCustomer(u)
      await emit(orgId, 'subscription.created', out)
      return { ...out, latest_payment: link }
    } catch (e) {
      await sql`delete from subscriptions where id = ${s.id}`
      throw e
    }
  }
  await emit(orgId, 'subscription.created', await withCustomer(s))
  if (!chargeNow) {
    await emit(orgId, 'subscription.activated', await withCustomer(s))
    return withCustomer(s)
  }
  // with the buyer present: the CVC is still in the vault, so every account that takes vault cards can be tried
  const payment = await chargeCard(s, Number(s.first_amount), 'customer', `sub:${s.id}:first`)
  const [fresh] = await sql`select * from subscriptions where id = ${s.id}`
  return { ...(await withCustomer(fresh)), latest_payment: payment }
}

async function chargeCard(s: any, amount: number, initiator: 'customer' | 'merchant', idempotencyKey: string, description?: string) {
  const { createPayment, paymentWithCustomer } = await import('./payments.js')
  // the same cycle asked again (two cron runs) gets its payment back and is not counted a second time
  const [replay] = await sql`select * from payments where org_id = ${s.org_id} and idempotency_key = ${idempotencyKey}`
  if (replay) return paymentWithCustomer(replay)
  const [c] = await sql`select * from customers where id = ${s.customer_id}`
  const p = await createPayment(s.org_id, s.mode, {
    method: 'card', amount, currency: 'BRL', description: description ?? s.description ?? 'Assinatura', metadata: s.metadata ?? {},
    customer: { name: c.name, email: c.email ?? undefined, document: c.document ?? undefined, phone: c.phone ?? undefined, address: c.address ?? undefined },
    card: { id: s.card_id }, provider_account_id: s.provider_account_id ?? undefined, tracking: s.tracking ?? undefined,
  }, idempotencyKey, undefined, { subscriptionId: s.id, cardUse: { initiator, recurring: true } })
  await settleCardCycle({ id: p.id, status: p.status, subscription_id: s.id })
  return p
}

/** Charge the cycle of a card subscription now (also how a past_due subscription is brought back) */
async function chargeCardCycle(s: any, input: z.infer<typeof chargeSchema>) {
  if (!['active', 'past_due'].includes(s.status)) throw badRequest('Essa assinatura não está ativa.')
  if (!s.card_id) throw badRequest('O cartão desta assinatura foi apagado.')
  const [paid] = await sql`select 1 from payments where subscription_id = ${s.id} and status = 'succeeded' limit 1`
  const amount = input.amount ?? (paid ? (s.amount != null ? Number(s.amount) : null) : Number(s.first_amount))
  if (!amount) throw badRequest('Essa assinatura tem valor variável: informe o valor da cobrança.', 'amount')
  return chargeCard(s, amount, 'merchant', `sub:${s.id}:${s.next_charge_date}:${s.failed_attempts}:${Date.now()}`, input.description)
}

/**
 * A payment of a card subscription settled (right away, or later by webhook). Paid: the subscription moves to the
 * next cycle. Failed: the first charge refuses the subscription; a cycle counts an attempt, and at the limit (or
 * without retry) the subscription turns past_due until a charge goes through.
 */
export async function settleCardCycle(p: { id: string; status: string; subscription_id?: string | null }) {
  if (!p.subscription_id || !['succeeded', 'failed'].includes(p.status)) return
  // every update below only applies to the state it read: two settlements racing move the subscription once
  const [s] = await sql`select * from subscriptions where id = ${p.subscription_id} and method = 'card'`
  if (!s || ['canceled', 'refused', 'expired'].includes(s.status)) return
  let event: EventType | null = null
  let u: any
  if (p.status === 'succeeded') {
    // the first charge already set the next date at creation; a cycle moves it one period ahead
    const next = s.status === 'pending' ? s.next_charge_date : addPeriod(s.next_charge_date, s.frequency)
    const ended = !!s.end_date && next > s.end_date
    ;[u] = await sql`update subscriptions set status = ${ended ? 'expired' : 'active'}, next_charge_date = ${ended ? null : next}, failed_attempts = 0, updated_at = now()
      where id = ${s.id} and status = ${s.status} and next_charge_date is not distinct from ${s.next_charge_date} returning *`
    event = ended ? 'subscription.expired' : s.status !== 'active' ? 'subscription.activated' : null
  } else if (s.status === 'pending') {
    ;[u] = await sql`update subscriptions set status = 'refused', updated_at = now() where id = ${s.id} and status = 'pending' returning *`
    event = 'subscription.refused'
  } else {
    const attempts = s.failed_attempts + 1
    const pastDue = !s.retry || attempts >= CARD_ATTEMPTS
    ;[u] = await sql`update subscriptions set failed_attempts = ${attempts}, status = ${pastDue ? 'past_due' : s.status}, updated_at = now()
      where id = ${s.id} and failed_attempts = ${s.failed_attempts} returning *`
    event = pastDue && s.status !== 'past_due' ? 'subscription.past_due' : null
  }
  if (u && event) await emit(s.org_id, event, await withCustomer(u))
}

/** Daily: charge every card subscription whose cycle is due, and retry failed cycles two days apart */
async function runCardCycles() {
  const due = await sql`
    select s.* from subscriptions s
    where s.method = 'card' and s.status = 'active' and s.card_id is not null and s.next_charge_date <= ${today()}
      and (s.end_date is null or s.next_charge_date <= s.end_date)
      and (s.amount is not null or not exists (select 1 from payments p where p.subscription_id = s.id and p.status = 'succeeded'))
      and not exists (select 1 from payments p where p.subscription_id = s.id and (p.created_at > now() - interval '2 days' or p.status = 'processing'))
    limit 200`
  let charged = 0
  for (const s of due) {
    try {
      const [paid] = await sql`select 1 from payments where subscription_id = ${s.id} and status = 'succeeded' limit 1`
      await chargeCard(s, paid ? Number(s.amount) : Number(s.first_amount), 'merchant', `sub:${s.id}:${s.next_charge_date}:${s.failed_attempts}`)
      charged++
    } catch (e) {
      console.error(`[card cycle ${s.id}]`, (e as Error).message)
    }
  }
  return { due: due.length, charged }
}
