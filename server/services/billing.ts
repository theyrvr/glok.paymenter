import { env } from '../env.js'
import { ApiError, badRequest } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { forget, memo } from '../lib/memo.js'
import { sql } from '../lib/db.js'
import { safeEqual } from '../lib/crypto.js'
import { http, ProviderError } from '../providers/types.js'
import {
  BILLING_PLANS,
  asaasPlanCheckout,
  asaasPlanSubscriptionUpdate,
  billingAmount,
  billingIntervalLabel,
  billingIntervalUnit,
  isBillingInterval,
  isBillingPlan,
  planIncludes,
  type BillingFeature,
  type BillingInterval,
  type BillingPlan,
} from './billing-plans.js'
import {
  hasBillingAccess,
  isFutureRecurringTerm,
  nextBillingTermStart,
  paymentAppliesPendingPlan,
  renewalAction,
  type BillingTerm,
} from './billing-state.js'
import { recordPlatformBillingWebhookEvent, recordPlatformFiscalWebhookEvent } from './platform-finance.js'
import { PLATFORM_CHECKOUT_PAUSED } from './payment-availability.js'

type BillingStatus = 'creating' | 'checkout_created' | 'scheduled' | 'active' | 'past_due' | 'canceled' | 'expired' | 'superseded' | 'failed'
type BillingRow = BillingTerm & {
  id: string
  org_id: string
  plan: BillingPlan
  plan_interval: BillingInterval
  pending_plan: BillingPlan | null
  pending_plan_interval: BillingInterval | null
  pending_effective_on: string | null
  asaas_checkout_id: string | null
  checkout_url: string | null
  external_reference: string | null
  canceled_at: Date | string | null
  checkout_expires_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
}

type BillingAsaas = {
  apiKey: string
  webhookToken: string
  expectedEmail: string
  environment: 'production' | 'sandbox'
}

type RemoteSubscription = {
  id?: unknown
  status?: unknown
  nextDueDate?: unknown
  externalReference?: unknown
  checkoutSession?: unknown
}

const statusForRemote = (status: unknown): Extract<BillingStatus, 'active' | 'canceled'> | null => {
  if (status === 'ACTIVE') return 'active'
  if (status === 'INACTIVE' || status === 'EXPIRED') return 'canceled'
  return null
}

const string = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null
const date = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null
const cents = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) : null
const BILLING_EVENTS = new Set([
  'CHECKOUT_PAID', 'CHECKOUT_CANCELED', 'CHECKOUT_EXPIRED',
  'SUBSCRIPTION_CREATED', 'SUBSCRIPTION_UPDATED', 'SUBSCRIPTION_INACTIVATED', 'SUBSCRIPTION_DELETED',
  'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS',
])
const PLATFORM_FINANCE_EVENTS = new Set([
  'PAYMENT_CREATED', 'PAYMENT_AWAITING_RISK_ANALYSIS', 'PAYMENT_AUTHORIZED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS', 'PAYMENT_REFUNDED',
  'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE',
  'PAYMENT_AWAITING_CHARGEBACK_REVERSAL', 'PAYMENT_RESTORED',
  'INVOICE_CREATED', 'INVOICE_UPDATED', 'INVOICE_SYNCHRONIZED', 'INVOICE_AUTHORIZED', 'INVOICE_PROCESSING_CANCELLATION',
  'INVOICE_CANCELED', 'INVOICE_CANCELLATION_DENIED', 'INVOICE_ERROR',
])

function brazilDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function endOfCalendarDate(value: string | null) {
  return value ? new Date(`${value}T23:59:59-03:00`) : new Date()
}

function intervalOf(value: string | null | undefined): BillingInterval {
  return value && isBillingInterval(value) ? value : 'monthly'
}

function asaasBase(environment: BillingAsaas['environment']) {
  return environment === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3'
}

/** The billing account is a dedicated deployment secret, never a merchant connection. */
export async function billingAsaas(): Promise<BillingAsaas | null> {
  return env.BILLING_ASAAS
}

async function asaasRequest(config: BillingAsaas, path: string, init: RequestInit = {}) {
  return http('asaas', `${asaasBase(config.environment)}${path}`, {
    ...init,
    headers: {
      access_token: config.apiKey,
      'Content-Type': 'application/json',
      'User-Agent': 'sarah-billing/1.0',
      ...init.headers,
    },
  })
}

/**
 * A copied API key must never quietly turn into charges on another account.
 * No commercial data is retained or returned; the e-mail is only compared in memory.
 */
async function verifyBillingAsaasAccount(config: BillingAsaas) {
  let account: { email?: unknown }
  try {
    account = await asaasRequest(config, '/myAccount/commercialInfo/')
  } catch (error) {
    if (error instanceof ProviderError) {
      throw new ApiError(503, 'api_error', 'Não foi possível validar a configuração de cobrança da plataforma. Nenhum checkout foi aberto.')
    }
    throw error
  }
  if (string(account.email)?.toLowerCase() !== config.expectedEmail) {
    throw new ApiError(503, 'api_error', 'A configuração de cobrança da plataforma não pôde ser validada. Nenhum checkout foi aberto.')
  }
}

const serialize = (row: BillingRow | null) => {
  if (!row) return null
  const interval = intervalOf(row.plan_interval)
  const pendingPlan = row.pending_plan && isBillingPlan(row.pending_plan) ? row.pending_plan : null
  const pendingInterval = row.pending_plan_interval && isBillingInterval(row.pending_plan_interval) ? row.pending_plan_interval : null
  return {
    id: row.id,
    plan: row.plan,
    plan_name: BILLING_PLANS[row.plan].name,
    interval,
    amount: billingAmount(row.plan, interval),
    status: row.status,
    // Do not disclose the internal processor in the dashboard API.
    source: row.source === 'grant' ? 'grant' : 'subscription',
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    next_charge_at: row.next_charge_at,
    grace_until: row.grace_until,
    canceled_at: row.canceled_at,
    pending: pendingPlan && pendingInterval && row.pending_effective_on ? {
      plan: pendingPlan,
      plan_name: BILLING_PLANS[pendingPlan].name,
      interval: pendingInterval,
      amount: billingAmount(pendingPlan, pendingInterval),
      effective_on: row.pending_effective_on,
    } : null,
    // A CHECKOUT_PAID event may arrive a moment before SUBSCRIPTION_CREATED.
    // Do not offer cancellation until we have the remote subscription id.
    can_cancel: row.source === 'asaas' && ['active', 'past_due'].includes(row.status) && !!row.asaas_subscription_id,
  }
}

/** The subscription which presently authorizes the company to use paid capabilities. */
export async function currentBilling(orgId: string): Promise<BillingRow | null> {
  return memo(`billing:${orgId}`, 15_000, async () => {
    const [row] = await sql<BillingRow[]>`
      select * from billing_subscriptions
      where org_id = ${orgId}
        and (
          status = 'active'
          or (status = 'past_due' and grace_until > now())
          or (status = 'canceled' and ends_at > now())
        )
        and (starts_at is null or starts_at <= now())
        and (ends_at is null or ends_at > now())
      -- A current Escala courtesy always wins over a paid plan, so the promised
      -- year is not accidentally reduced if an older subscription exists.
      order by (source = 'grant') desc, starts_at desc nulls last, created_at desc
      limit 1`
    return row && hasBillingAccess(row) ? row : null
  })
}

/** A prepared recurring term that must be reused instead of duplicated. */
async function scheduledBilling(orgId: string): Promise<BillingRow | null> {
  const [row] = await sql<BillingRow[]>`
    select * from billing_subscriptions
    where org_id = ${orgId} and source = 'asaas'
      and (
        status = 'scheduled'
        or (status = 'active' and starts_at > now())
        or (status = 'past_due' and starts_at > now())
      )
    order by starts_at asc nulls last, created_at desc
    limit 1`
  return row && isFutureRecurringTerm(row) ? row : null
}

/**
 * A grace period that has elapsed is not an entitlement. Retire its remote
 * recurrence before opening a new hosted checkout so a retrying old card can
 * never coexist with the new authorization.
 */
async function expiredRecurringBilling(orgId: string): Promise<BillingRow | null> {
  const [row] = await sql<BillingRow[]>`
    select * from billing_subscriptions
    where org_id = ${orgId} and source = 'asaas' and status = 'past_due'
      and (starts_at is null or starts_at <= now())
      and (grace_until is null or grace_until <= now())
    order by updated_at desc, created_at desc
    limit 1`
  return row ?? null
}

export const forgetBilling = (orgId: string) => forget(`billing:${orgId}`)

export async function requireBillingFeature(orgId: string, feature: BillingFeature) {
  const current = await currentBilling(orgId)
  if (!current) {
    throw new ApiError(403, 'permission', 'Esta empresa precisa de um plano ativo. Escolha um em Configuração › Plano.', { code: 'plan_required' })
  }
  if (!planIncludes(current.plan, feature)) {
    throw new ApiError(403, 'permission', `O plano ${BILLING_PLANS[current.plan].name} não inclui este recurso. Escolha um plano maior em Configuração › Plano.`, { code: 'plan_required' })
  }
  return current
}

async function openCheckout(orgId: string) {
  await sql`
    update billing_subscriptions set status = 'expired', updated_at = now()
    where org_id = ${orgId}
      and status in ('creating', 'checkout_created')
      and checkout_expires_at < now()`
  const [row] = await sql<BillingRow[]>`
    select * from billing_subscriptions
    where org_id = ${orgId} and status in ('creating', 'checkout_created')
    order by created_at desc limit 1`
  return row ?? null
}

function callbackUrls() {
  // The callback is generic, so it does not disclose company data to the
  // hosted checkout. The browser restores its company locally; webhooks, not
  // this redirect, authorize a plan.
  const base = env.panelUrl('/billing-return')
  const withStatus = (checkout: string) => {
    const url = new URL(base)
    url.searchParams.set('checkout', checkout)
    return url.toString()
  }
  return { successUrl: withStatus('success'), cancelUrl: withStatus('canceled'), expiredUrl: withStatus('expired') }
}

function validAsaasCheckoutUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && (url.hostname === 'asaas.com' || url.hostname.endsWith('.asaas.com'))
  } catch {
    return false
  }
}

/**
 * A transport failure can happen after the provider accepted the checkout.
 * Preserve the durable slot in that case: a second request could create a
 * second card subscription. A definitive 4xx response is safe to release.
 */
function checkoutRequestMayHaveSucceeded(error: unknown) {
  return error instanceof ProviderError && (error.status === undefined || error.status === 408 || error.status >= 500)
}

async function remoteNextDueDate(config: BillingAsaas, row: BillingRow) {
  try {
    const remote = await asaasRequest(config, `/subscriptions/${encodeURIComponent(row.asaas_subscription_id!)}`) as RemoteSubscription
    const due = date(remote.nextDueDate) ?? row.next_charge_at
    if (!due) throw new ApiError(409, 'conflict', 'Ainda estamos confirmando a próxima renovação. Atualize a página em alguns segundos.')
    return due
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof ProviderError) {
      throw new ApiError(502, 'provider_error', 'Não foi possível preparar a próxima renovação agora. Tente novamente em alguns minutos.')
    }
    throw error
  }
}

async function updateRemoteSubscription(config: BillingAsaas, row: BillingRow, plan: BillingPlan, interval: BillingInterval) {
  if (!row.asaas_subscription_id) {
    throw new ApiError(409, 'conflict', 'A assinatura ainda está sendo confirmada. Atualize a página em alguns segundos.')
  }
  const due = await remoteNextDueDate(config, row)
  try {
    const remote = await asaasRequest(config, `/subscriptions/${encodeURIComponent(row.asaas_subscription_id)}`, {
      method: 'PUT',
      body: JSON.stringify(asaasPlanSubscriptionUpdate({ plan, interval, nextDueDate: due })),
    }) as RemoteSubscription
    return date(remote.nextDueDate) ?? due
  } catch (error) {
    if (error instanceof ProviderError) {
      throw new ApiError(502, 'provider_error', 'Não foi possível atualizar a próxima renovação agora. Tente novamente em alguns minutos.')
    }
    throw error
  }
}

async function scheduleCurrentBilling(input: { orgId: string; plan: BillingPlan; interval: BillingInterval }, current: BillingRow, config: BillingAsaas) {
  const effectiveOn = await updateRemoteSubscription(config, current, input.plan, input.interval)
  await sql`
    update billing_subscriptions
    set pending_plan = ${input.plan}, pending_plan_interval = ${input.interval},
        pending_effective_on = ${effectiveOn}, next_charge_at = ${effectiveOn}, updated_at = now()
    where id = ${current.id}`
  forgetBilling(input.orgId)
  return { scheduled: true, effective_at: effectiveOn }
}

async function updateScheduledBilling(input: { orgId: string; plan: BillingPlan; interval: BillingInterval }, scheduled: BillingRow, config: BillingAsaas) {
  const effectiveOn = await updateRemoteSubscription(config, scheduled, input.plan, input.interval)
  await sql`
    update billing_subscriptions
    set plan = ${input.plan}, plan_interval = ${input.interval}, next_charge_at = ${effectiveOn}, updated_at = now()
    where id = ${scheduled.id}`
  forgetBilling(input.orgId)
  return { scheduled: true, effective_at: effectiveOn }
}

async function retireExpiredRecurringBilling(config: BillingAsaas, row: BillingRow) {
  if (row.asaas_subscription_id) {
    try {
      await asaasRequest(config, `/subscriptions/${encodeURIComponent(row.asaas_subscription_id)}`, { method: 'DELETE' })
    } catch (error) {
      // A missing remote subscription is already safe to replace. Any other
      // uncertainty must keep the old local row intact and block a duplicate.
      if (!(error instanceof ProviderError && error.status === 404)) {
        throw new ApiError(502, 'provider_error', 'Não foi possível encerrar a assinatura anterior agora. Tente novamente em alguns minutos.')
      }
    }
  }
  await sql`
    update billing_subscriptions
    set status = 'superseded', pending_plan = null, pending_plan_interval = null,
        pending_effective_on = null, updated_at = now()
    where id = ${row.id}`
  forgetBilling(row.org_id)
}

export async function billingSnapshot(orgId: string, includeCheckout = false) {
  const [current, scheduled, open, config] = await Promise.all([currentBilling(orgId), scheduledBilling(orgId), openCheckout(orgId), billingAsaas()])
  return {
    plans: Object.values(BILLING_PLANS).map((plan) => ({ ...plan, annual_amount: billingAmount(plan.id, 'annual') })),
    subscription: serialize(current),
    scheduled_subscription: serialize(scheduled),
    checkout_ready: !!config && !PLATFORM_CHECKOUT_PAUSED,
    ...(includeCheckout && open && !PLATFORM_CHECKOUT_PAUSED ? {
      pending_checkout: {
        plan: open.plan,
        interval: intervalOf(open.plan_interval),
        starts_at: open.starts_at,
        checkout_url: open.checkout_url,
        expires_at: open.checkout_expires_at,
      },
    } : {}),
  }
}

export async function startBillingCheckout(input: { orgId: string; userId: string; plan: BillingPlan; interval: BillingInterval }) {
  if (PLATFORM_CHECKOUT_PAUSED) throw new ApiError(503, 'api_error', 'A contratação de planos está temporariamente indisponível.', { code: 'billing_temporarily_unavailable' })
  const config = await billingAsaas()
  if (!config) throw new ApiError(503, 'api_error', 'A cobrança dos planos ainda não está configurada. Tente novamente mais tarde.')

  const [current, scheduled, existing, expired] = await Promise.all([
    currentBilling(input.orgId),
    scheduledBilling(input.orgId),
    openCheckout(input.orgId),
    expiredRecurringBilling(input.orgId),
  ])
  if (existing) {
    if (existing.checkout_url) return { checkout_url: existing.checkout_url, reused: true }
    throw new ApiError(409, 'conflict', 'O checkout já está sendo preparado. Atualize esta página em alguns segundos.')
  }

  await verifyBillingAsaasAccount(config)
  const action = renewalAction(current, scheduled)
  if (action === 'update_current' && current) {
    return scheduleCurrentBilling(input, current, config)
  }
  if (action === 'update_scheduled' && scheduled) {
    return updateScheduledBilling(input, scheduled, config)
  }
  if (scheduled) {
    throw new ApiError(409, 'conflict', 'A próxima renovação ainda está sendo preparada. Atualize a página em alguns segundos.')
  }
  if (expired) await retireExpiredRecurringBilling(config, expired)

  const startsAt = nextBillingTermStart(current)
  const nextDueDate = brazilDate(startsAt)
  const row = {
    id: id('bsub'),
    org_id: input.orgId,
    plan: input.plan,
    plan_interval: input.interval,
    source: 'asaas' as const,
    status: 'creating' as const,
    external_reference: id('billref'),
    created_by: input.userId,
    starts_at: startsAt,
    next_charge_at: nextDueDate,
    // Keep the slot for the full remote lifetime. If the process dies after
    // the provider accepts the request but before the link is saved, another
    // click must not create a second card subscription.
    checkout_expires_at: new Date(Date.now() + 60 * 60_000),
  }
  try {
    await sql`insert into billing_subscriptions ${sql(row)}`
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      const other = await openCheckout(input.orgId)
      if (other?.checkout_url) return { checkout_url: other.checkout_url, reused: true }
      throw new ApiError(409, 'conflict', 'O checkout já está sendo preparado. Atualize esta página em alguns segundos.')
    }
    throw error
  }

  let remote: { id?: unknown; link?: unknown }
  try {
    remote = await asaasRequest(config, '/checkouts', {
      method: 'POST',
      body: JSON.stringify(asaasPlanCheckout({
        plan: input.plan,
        interval: input.interval,
        reference: row.external_reference,
        nextDueDate,
        callback: callbackUrls(),
      })),
    }) as { id?: unknown; link?: unknown }
  } catch (error) {
    if (checkoutRequestMayHaveSucceeded(error)) {
      throw new ApiError(503, 'api_error', 'Não foi possível confirmar a abertura do checkout. Para evitar uma cobrança duplicada, esta tentativa ficou reservada por uma hora.')
    }
    await sql`update billing_subscriptions set status = 'failed', updated_at = now() where id = ${row.id}`
    if (error instanceof ProviderError) {
      throw new ApiError(502, 'provider_error', 'Não foi possível abrir o checkout agora. Confira a configuração de cobrança e tente novamente.')
    }
    throw new ApiError(502, 'provider_error', 'Não foi possível abrir o checkout agora. Tente novamente.')
  }

  const checkoutId = string(remote.id)
  const checkoutUrl = string(remote.link)
  if (!checkoutId || !validAsaasCheckoutUrl(checkoutUrl)) {
    // The provider may have accepted the checkout even if it replied in an
    // unexpected shape. Retain the lock instead of risking a duplicate charge.
    throw new ApiError(503, 'api_error', 'O checkout foi recebido, mas ainda não pode ser exibido. Aguarde uma hora antes de tentar novamente.')
  }
  try {
    await sql`
      update billing_subscriptions
      set status = 'checkout_created', asaas_checkout_id = ${checkoutId}, checkout_url = ${checkoutUrl},
          checkout_expires_at = now() + interval '60 minutes', updated_at = now()
      where id = ${row.id}`
    return { checkout_url: checkoutUrl, reused: false }
  } catch {
    // Do not mark this as failed: the provider already accepted the checkout.
    // Leaving the durable slot open is safer than creating a second charge.
    throw new ApiError(503, 'api_error', 'O checkout foi recebido, mas ainda não pode ser exibido. Aguarde uma hora antes de tentar novamente.')
  }
}

export async function cancelBillingSubscription(orgId: string) {
  const current = await currentBilling(orgId)
  if (!current || current.source !== 'asaas' || !current.asaas_subscription_id) {
    throw badRequest('Não há uma assinatura recorrente para cancelar.')
  }
  const config = await billingAsaas()
  if (!config) throw new ApiError(503, 'api_error', 'A cobrança por cartão não está configurada agora. Tente novamente mais tarde.')
  let remoteNextDueDate: string | null = null
  try {
    // DELETE only confirms removal. Read the current cycle first so cancellation
    // keeps access through the paid period even if our webhook copy is stale.
    const remote = await asaasRequest(config, `/subscriptions/${encodeURIComponent(current.asaas_subscription_id)}`) as RemoteSubscription
    remoteNextDueDate = date(remote.nextDueDate)
  } catch (error) {
    if (!(error instanceof ProviderError && error.status === 404)) {
      throw new ApiError(502, 'provider_error', 'Não foi possível consultar a assinatura agora. Tente novamente.')
    }
  }
  try {
    await asaasRequest(config, `/subscriptions/${encodeURIComponent(current.asaas_subscription_id)}`, { method: 'DELETE' })
  } catch (error) {
    if (!(error instanceof ProviderError && error.status === 404)) {
      throw new ApiError(502, 'provider_error', 'Não foi possível cancelar a assinatura agora. Tente novamente.')
    }
  }
  const endsAt = endOfCalendarDate(remoteNextDueDate ?? current.next_charge_at)
  const [updated] = await sql<BillingRow[]>`
    update billing_subscriptions
    set status = 'canceled', canceled_at = now(), ends_at = ${endsAt},
        pending_plan = null, pending_plan_interval = null, pending_effective_on = null, updated_at = now()
    where id = ${current.id} returning *`
  forgetBilling(orgId)
  return serialize(updated)
}

/**
 * Apply a verified billing webhook. The event id and state update share a
 * transaction, so a redelivery cannot accidentally grant access twice.
 */
export async function receiveBillingAsaasWebhook(raw: string, token: string | undefined) {
  const config = await billingAsaas()
  if (!config || !safeEqual(token ?? '', config.webhookToken)) return { accepted: false, duplicate: false }

  let event: any
  try { event = JSON.parse(raw) } catch { throw badRequest('O webhook de cobrança não contém JSON válido.') }
  const eventId = string(event?.id)
  const eventName = string(event?.event)
  if (!eventId || !eventName || eventId.length > 255 || eventName.length > 100) throw badRequest('O webhook de cobrança não contém um evento válido.')
  // This account can have a broader webhook for other operational uses. Ignore
  // those events rather than retaining unrelated payer/payment metadata.
  if (!BILLING_EVENTS.has(eventName) && !PLATFORM_FINANCE_EVENTS.has(eventName)) return { accepted: true, duplicate: false, ignored: true }

  const affected = new Set<string>()
  let duplicate = false
  await sql.begin(async (tx) => {
    const [stored] = await tx`
      insert into billing_webhook_events (id, event) values (${eventId}, ${eventName})
      on conflict (id) do nothing returning id`
    if (!stored) { duplicate = true; return }

    const checkout = event.checkout && typeof event.checkout === 'object' ? event.checkout : null
    const subscription = event.subscription && typeof event.subscription === 'object' ? event.subscription : null
    const payment = event.payment && typeof event.payment === 'object' ? event.payment : null

    if (checkout && ['CHECKOUT_PAID', 'CHECKOUT_CANCELED', 'CHECKOUT_EXPIRED'].includes(eventName)) {
      const checkoutId = string(checkout.id)
      const externalReference = string(checkout.externalReference)
      if (checkoutId || externalReference) {
        const paid = eventName === 'CHECKOUT_PAID'
        const status: BillingStatus = paid ? 'active' : 'expired'
        const [row] = await tx<BillingRow[]>`
          update billing_subscriptions
          set asaas_checkout_id = coalesce(asaas_checkout_id, ${checkoutId}),
              status = ${status}, starts_at = case when ${paid} then coalesce(starts_at, now()) else starts_at end,
              updated_at = now()
          where (asaas_checkout_id = ${checkoutId} or external_reference = ${externalReference})
            and (
              status in ('creating', 'checkout_created')
              or (${paid} and status = 'scheduled')
            )
          returning *`
        if (row) affected.add(row.org_id)
      }
    }

    if (subscription && eventName.startsWith('SUBSCRIPTION_')) {
      const remoteId = string(subscription.id)
      const externalReference = string(subscription.externalReference)
      const checkoutId = string(subscription.checkoutSession)
      let row: BillingRow | undefined
      if (remoteId) [row] = await tx<BillingRow[]>`select * from billing_subscriptions where asaas_subscription_id = ${remoteId} limit 1`
      if (!row && externalReference) [row] = await tx<BillingRow[]>`select * from billing_subscriptions where external_reference = ${externalReference} limit 1`
      if (!row && checkoutId) [row] = await tx<BillingRow[]>`select * from billing_subscriptions where asaas_checkout_id = ${checkoutId} limit 1`
      if (row) {
        const lifecycleStatus = eventName === 'SUBSCRIPTION_DELETED' || eventName === 'SUBSCRIPTION_INACTIVATED'
          ? 'canceled'
          : statusForRemote(subscription.status)
        // Creation validates the card and configures its recurrence, but it is
        // not evidence of a paid first cycle. Payment events are the only path
        // that authorize a term.
        const becomesScheduled = lifecycleStatus === 'active' && ['creating', 'checkout_created'].includes(row.status)
        const status: BillingStatus = lifecycleStatus === 'canceled'
          ? 'canceled'
          : becomesScheduled
            ? 'scheduled'
            : row.status
        const endsAt = status === 'canceled' ? endOfCalendarDate(date(subscription.nextDueDate)) : null
        const [updated] = await tx<BillingRow[]>`
          update billing_subscriptions
          set asaas_subscription_id = coalesce(${remoteId}, asaas_subscription_id),
              status = ${status},
              starts_at = case when ${becomesScheduled} then coalesce(starts_at, now()) else starts_at end,
              next_charge_at = coalesce(${date(subscription.nextDueDate)}, next_charge_at),
              ends_at = case when ${status} = 'canceled' then coalesce(ends_at, ${endsAt}) else ends_at end,
              canceled_at = case when ${status} = 'canceled' then coalesce(canceled_at, now()) else canceled_at end,
              grace_until = case when ${status} = 'canceled' then null else grace_until end,
              updated_at = now()
          where id = ${row.id} returning *`
        if (updated) affected.add(updated.org_id)
      }
    }

    if (payment) {
      const remoteSubscriptionId = string(payment.subscription)
      if (remoteSubscriptionId) {
        if (['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED'].includes(eventName)) {
          const [row] = await tx<BillingRow[]>`
            select * from billing_subscriptions
            where asaas_subscription_id = ${remoteSubscriptionId}
              and status in ('scheduled', 'active', 'past_due')
            limit 1 for update`
          if (row) {
            const pendingPlan = row.pending_plan && isBillingPlan(row.pending_plan) ? row.pending_plan : null
            const pendingInterval = row.pending_plan_interval && isBillingInterval(row.pending_plan_interval) ? row.pending_plan_interval : null
            const paymentDueDate = date(payment.dueDate)
            const paymentAmount = cents(payment.value)
            const appliesPending = paymentAppliesPendingPlan({
              pendingPlan,
              pendingInterval,
              effectiveOn: row.pending_effective_on,
              paymentDueDate,
              paymentAmount,
              expectedAmount: pendingPlan && pendingInterval ? billingAmount(pendingPlan, pendingInterval) : null,
            })
            const [updated] = await tx<BillingRow[]>`
              update billing_subscriptions
              set plan = case when ${appliesPending} then pending_plan else plan end,
                  plan_interval = case when ${appliesPending} then pending_plan_interval else plan_interval end,
                  pending_plan = case when ${appliesPending} then null else pending_plan end,
                  pending_plan_interval = case when ${appliesPending} then null else pending_plan_interval end,
                  pending_effective_on = case when ${appliesPending} then null else pending_effective_on end,
                  status = 'active', grace_until = null, ends_at = null, updated_at = now()
              where id = ${row.id} returning *`
            if (updated) affected.add(updated.org_id)
          }
        }
        if (['PAYMENT_OVERDUE', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS'].includes(eventName)) {
          const [row] = await tx<BillingRow[]>`
            select * from billing_subscriptions
            where asaas_subscription_id = ${remoteSubscriptionId}
              and status in ('scheduled', 'active')
            limit 1 for update`
          if (row) {
            const graceUntil = row.status === 'scheduled' ? null : new Date(Date.now() + 7 * 86400_000)
            const [updated] = await tx<BillingRow[]>`
              update billing_subscriptions
              set status = 'past_due', grace_until = ${graceUntil}, updated_at = now()
              where id = ${row.id} returning *`
            if (updated) affected.add(updated.org_id)
          }
        }
      }
    }
  })
  affected.forEach(forgetBilling)
  // This projection is idempotent by Asaas payment/invoice IDs. Run it for a
  // redelivery too: if its previous attempt failed after the minimal webhook
  // inbox committed, the next delivery repairs the local ledger safely.
  if (PLATFORM_FINANCE_EVENTS.has(eventName)) {
    await recordPlatformBillingWebhookEvent(event)
    await recordPlatformFiscalWebhookEvent(event)
  }
  return { accepted: true, duplicate }
}

export {
  BILLING_PLANS,
  billingAmount,
  billingIntervalLabel,
  billingIntervalUnit,
  isBillingInterval,
  isBillingPlan,
  type BillingFeature,
  type BillingInterval,
  type BillingPlan,
}
