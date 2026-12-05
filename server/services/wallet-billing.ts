import { env } from '../env.js'
import { ApiError, badRequest } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { forget, memo } from '../lib/memo.js'
import { sql } from '../lib/db.js'
import { safeEqual } from '../lib/crypto.js'
import { http, ProviderError } from '../providers/types.js'
import { envForMode, type Mode } from './routing.js'

/**
 * Carteira has a small, fixed subscription of its own. It intentionally does
 * not use billing_subscriptions. It may explicitly share the platform's Asaas
 * merchant account, but a plan payment must never activate a BaaS account,
 * and a BaaS webhook must never affect a platform plan.
 */
export const WALLET_MONTHLY_AMOUNT = 1_300

type WalletBillingStatus = 'creating' | 'checkout_created' | 'scheduled' | 'active' | 'past_due' | 'canceled' | 'expired' | 'superseded' | 'failed'

type WalletBillingAsaas = {
  apiKey: string
  webhookToken: string
  expectedEmail: string
  environment: 'sandbox' | 'production'
}

type WalletSubscriptionRow = {
  id: string
  org_id: string
  status: WalletBillingStatus
  amount: number | bigint
  asaas_checkout_id: string | null
  asaas_subscription_id: string | null
  checkout_url: string | null
  external_reference: string | null
  starts_at: Date | string | null
  ends_at: Date | string | null
  next_charge_at: string | null
  grace_until: Date | string | null
  canceled_at: Date | string | null
  checkout_expires_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
}

type RemoteSubscription = {
  id?: unknown
  status?: unknown
  nextDueDate?: unknown
  externalReference?: unknown
  checkoutSession?: unknown
}

const string = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null
const date = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null

function asaasBase(environment: WalletBillingAsaas['environment']) {
  return environment === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3'
}

export function walletBillingAsaas(mode?: Mode): WalletBillingAsaas | null {
  const config = env.WALLET_BILLING_ASAAS
  return mode && config?.environment !== envForMode(mode) ? null : config
}

async function request(config: WalletBillingAsaas, path: string, init: RequestInit = {}) {
  return http('asaas', `${asaasBase(config.environment)}${path}`, {
    ...init,
    headers: {
      access_token: config.apiKey,
      'Content-Type': 'application/json',
      'User-Agent': 'suypay-wallet-billing/1.0',
      ...init.headers,
    },
  })
}

/**
 * A copied key must not silently turn into charges on a different account.
 * The e-mail is compared in memory and is never persisted here.
 */
async function verifyAccount(config: WalletBillingAsaas) {
  try {
    const account = await request(config, '/myAccount/commercialInfo/') as { email?: unknown }
    if (string(account.email)?.toLowerCase() !== config.expectedEmail) {
      throw new ApiError(503, 'api_error', 'A configuração de cobrança da Carteira não pôde ser validada. Nenhum checkout foi aberto.')
    }
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof ProviderError) {
      throw new ApiError(503, 'api_error', 'Não foi possível validar a cobrança da Carteira. Nenhum checkout foi aberto.')
    }
    throw error
  }
}

function brazilDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function endOfCalendarDate(value: string | null) {
  return value ? new Date(`${value}T23:59:59-03:00`) : new Date()
}

function instant(value: Date | string | null | undefined) {
  if (!value) return null
  const result = value instanceof Date ? value : new Date(value)
  return Number.isNaN(result.getTime()) ? null : result
}

/** A paid, canceled-through-term, or still-in-grace subscription authorizes a wallet. */
export function hasWalletEntitlement(row: Pick<WalletSubscriptionRow, 'status' | 'starts_at' | 'ends_at' | 'grace_until'>, now = new Date()) {
  const starts = instant(row.starts_at)
  const ends = instant(row.ends_at)
  if (starts && starts > now) return false
  if (ends && ends <= now) return false
  return row.status === 'active'
    || row.status === 'canceled'
    || (row.status === 'past_due' && (instant(row.grace_until)?.getTime() ?? 0) > now.getTime())
}

const serialize = (row: WalletSubscriptionRow | null) => {
  if (!row) return null
  return {
    id: row.id,
    amount: WALLET_MONTHLY_AMOUNT,
    interval: 'monthly' as const,
    status: row.status,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    next_charge_at: row.next_charge_at,
    grace_until: row.grace_until,
    canceled_at: row.canceled_at,
    can_cancel: ['active', 'past_due'].includes(row.status) && !!row.asaas_subscription_id,
  }
}

/** The one subscription which presently grants the company a Carteira entitlement. */
export async function currentWalletSubscription(orgId: string) {
  return memo(`wallet-billing:${orgId}`, 15_000, async () => {
    const [row] = await sql<WalletSubscriptionRow[]>`
      select * from wallet_subscriptions
      where org_id = ${orgId}
        and (
          status = 'active'
          or (status = 'past_due' and grace_until > now())
          or (status = 'canceled' and ends_at > now())
        )
        and (starts_at is null or starts_at <= now())
        and (ends_at is null or ends_at > now())
      order by starts_at desc nulls last, created_at desc
      limit 1`
    return row && hasWalletEntitlement(row) ? row : null
  })
}

export const forgetWalletBilling = (orgId: string) => forget(`wallet-billing:${orgId}`)

export async function walletBillingEntitled(orgId: string) {
  return !!(await currentWalletSubscription(orgId))
}

/**
 * A hosted checkout can be paid before its first recurring payment reaches the
 * webhook. It is not an entitlement yet, but it must keep its durable slot so
 * a return to the panel cannot open another recurring authorization.
 */
async function pendingWalletSubscription(orgId: string) {
  const [row] = await sql<WalletSubscriptionRow[]>`
    select * from wallet_subscriptions
    where org_id = ${orgId} and status in ('scheduled', 'past_due')
    order by updated_at desc, created_at desc
    limit 1`
  return row ?? null
}

async function openCheckout(orgId: string) {
  await sql`
    update wallet_subscriptions set status = 'expired', updated_at = now()
    where org_id = ${orgId}
      and status in ('creating', 'checkout_created')
      and checkout_expires_at < now()`
  const [row] = await sql<WalletSubscriptionRow[]>`
    select * from wallet_subscriptions
    where org_id = ${orgId} and status in ('creating', 'checkout_created')
    order by created_at desc limit 1`
  return row ?? null
}

function callbackUrls() {
  // The checkout callback contains no organization identifier. The browser
  // restores its organization locally; a webhook is the only entitlement path.
  const base = env.panelUrl('/wallet-return')
  const urlFor = (checkout: string) => {
    const url = new URL(base)
    url.searchParams.set('checkout', checkout)
    return url.toString()
  }
  return { successUrl: urlFor('success'), cancelUrl: urlFor('canceled'), expiredUrl: urlFor('expired') }
}

function checkoutPayload(reference: string, nextDueDate: string) {
  return {
    billingTypes: ['CREDIT_CARD'],
    chargeTypes: ['RECURRENT'],
    minutesToExpire: 60,
    externalReference: reference,
    callback: callbackUrls(),
    items: [{
      name: 'Sarah · Assinatura da Carteira',
      description: 'Acesso mensal ao recurso Carteira na plataforma Sarah',
      quantity: 1,
      value: WALLET_MONTHLY_AMOUNT / 100,
    }],
    subscription: { cycle: 'MONTHLY', nextDueDate },
  }
}

function validCheckoutUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && (url.hostname === 'asaas.com' || url.hostname.endsWith('.asaas.com'))
  } catch {
    return false
  }
}

function requestMayHaveSucceeded(error: unknown) {
  return error instanceof ProviderError && (error.status === undefined || error.status === 408 || error.status >= 500)
}

export async function walletBillingSnapshot(orgId: string, mode: Mode, includeCheckout = false) {
  const config = walletBillingAsaas(mode)
  const [current, pending, open] = await Promise.all([
    currentWalletSubscription(orgId),
    pendingWalletSubscription(orgId),
    includeCheckout && config ? openCheckout(orgId) : null,
  ])
  const subscription = current ?? pending
  return {
    amount: WALLET_MONTHLY_AMOUNT,
    interval: 'monthly' as const,
    subscription: serialize(subscription),
    checkout_ready: !!config,
    ...(open ? {
      pending_checkout: {
        checkout_url: open.checkout_url,
        expires_at: open.checkout_expires_at,
      },
    } : {}),
  }
}

export async function startWalletBillingCheckout(input: { orgId: string; userId: string; mode: Mode }) {
  const config = walletBillingAsaas(input.mode)
  if (!config) throw new ApiError(503, 'api_error', 'A assinatura da Carteira ainda não está disponível neste modo.')

  const [current, pending, existing] = await Promise.all([
    currentWalletSubscription(input.orgId),
    pendingWalletSubscription(input.orgId),
    openCheckout(input.orgId),
  ])
  if (current) return { active: true }
  if (pending) return { pending: true }
  if (existing) {
    if (existing.checkout_url) return { checkout_url: existing.checkout_url, reused: true }
    throw new ApiError(409, 'conflict', 'O checkout da Carteira já está sendo preparado. Atualize a página em alguns segundos.')
  }

  await verifyAccount(config)
  const row = {
    id: id('wsub'),
    org_id: input.orgId,
    status: 'creating' as const,
    amount: WALLET_MONTHLY_AMOUNT,
    external_reference: id('walletbill'),
    created_by: input.userId,
    starts_at: new Date(),
    next_charge_at: brazilDate(),
    // Retain this durable lock on uncertain responses. A second click must not
    // create another recurring card authorization.
    checkout_expires_at: new Date(Date.now() + 60 * 60_000),
  }
  try {
    await sql`insert into wallet_subscriptions ${sql(row)}`
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      const pending = await pendingWalletSubscription(input.orgId)
      if (pending) return { pending: true }
      const other = await openCheckout(input.orgId)
      if (other?.checkout_url) return { checkout_url: other.checkout_url, reused: true }
      throw new ApiError(409, 'conflict', 'O checkout da Carteira já está sendo preparado. Atualize a página em alguns segundos.')
    }
    throw error
  }

  let remote: { id?: unknown; link?: unknown }
  try {
    remote = await request(config, '/checkouts', {
      method: 'POST',
      body: JSON.stringify(checkoutPayload(row.external_reference, row.next_charge_at)),
    }) as { id?: unknown; link?: unknown }
  } catch (error) {
    if (requestMayHaveSucceeded(error)) {
      throw new ApiError(503, 'api_error', 'Não foi possível confirmar a abertura do checkout. Para evitar uma cobrança duplicada, esta tentativa ficou reservada por uma hora.')
    }
    await sql`update wallet_subscriptions set status = 'failed', updated_at = now() where id = ${row.id}`
    if (error instanceof ProviderError) {
      throw new ApiError(502, 'provider_error', 'Não foi possível abrir o checkout da Carteira agora. Confira a configuração e tente novamente.')
    }
    throw new ApiError(502, 'provider_error', 'Não foi possível abrir o checkout da Carteira agora. Tente novamente.')
  }

  const checkoutId = string(remote.id)
  const checkoutUrl = string(remote.link)
  if (!checkoutId || !validCheckoutUrl(checkoutUrl)) {
    // It may have been accepted even if the response shape changed. Holding the
    // slot is safer than opening a second subscription.
    throw new ApiError(503, 'api_error', 'O checkout foi recebido, mas ainda não pode ser exibido. Aguarde uma hora antes de tentar novamente.')
  }
  await sql`
    update wallet_subscriptions
    set status = 'checkout_created', asaas_checkout_id = ${checkoutId}, checkout_url = ${checkoutUrl},
        checkout_expires_at = now() + interval '60 minutes', updated_at = now()
    where id = ${row.id}`
  return { checkout_url: checkoutUrl, reused: false }
}

export async function cancelWalletBillingSubscription(orgId: string) {
  const current = await currentWalletSubscription(orgId)
  if (!current?.asaas_subscription_id) throw badRequest('Não há uma assinatura recorrente da Carteira para cancelar.')
  const config = walletBillingAsaas()
  if (!config) throw new ApiError(503, 'api_error', 'A cobrança da Carteira não está configurada agora. Tente novamente mais tarde.')

  let nextDue: string | null = current.next_charge_at
  try {
    const remote = await request(config, `/subscriptions/${encodeURIComponent(current.asaas_subscription_id)}`) as RemoteSubscription
    nextDue = date(remote.nextDueDate) ?? nextDue
  } catch (error) {
    if (!(error instanceof ProviderError && error.status === 404)) {
      throw new ApiError(502, 'provider_error', 'Não foi possível consultar a assinatura da Carteira agora. Tente novamente.')
    }
  }
  try {
    await request(config, `/subscriptions/${encodeURIComponent(current.asaas_subscription_id)}`, { method: 'DELETE' })
  } catch (error) {
    if (!(error instanceof ProviderError && error.status === 404)) {
      throw new ApiError(502, 'provider_error', 'Não foi possível cancelar a assinatura da Carteira agora. Tente novamente.')
    }
  }
  const [updated] = await sql<WalletSubscriptionRow[]>`
    update wallet_subscriptions
    set status = 'canceled', canceled_at = now(), ends_at = ${endOfCalendarDate(nextDue)}, updated_at = now()
    where id = ${current.id} returning *`
  forgetWalletBilling(orgId)
  return serialize(updated)
}

const EVENTS = new Set([
  'CHECKOUT_PAID', 'CHECKOUT_CANCELED', 'CHECKOUT_EXPIRED',
  'SUBSCRIPTION_CREATED', 'SUBSCRIPTION_UPDATED', 'SUBSCRIPTION_INACTIVATED', 'SUBSCRIPTION_DELETED',
  'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS',
])

/**
 * Apply a verified Carteira-billing webhook. This inbox never stores the raw
 * provider body, as it can contain payer details unrelated to the wallet.
 */
export async function receiveWalletBillingAsaasWebhook(raw: string, token: string | undefined) {
  const config = walletBillingAsaas()
  if (!config || !safeEqual(token ?? '', config.webhookToken)) return { accepted: false, duplicate: false }

  let event: any
  try { event = JSON.parse(raw) } catch { throw badRequest('O webhook de cobrança da Carteira não contém JSON válido.') }
  const eventId = string(event?.id)
  const eventName = string(event?.event)
  if (!eventId || !eventName || eventId.length > 255 || eventName.length > 100) {
    throw badRequest('O webhook de cobrança da Carteira não contém um evento válido.')
  }
  if (!EVENTS.has(eventName)) return { accepted: true, duplicate: false, ignored: true }

  const affected = new Set<string>()
  let duplicate = false
  await sql.begin(async (tx) => {
    const [stored] = await tx`
      insert into wallet_billing_webhook_events (id, event) values (${eventId}, ${eventName})
      on conflict (id) do nothing returning id`
    if (!stored) {
      duplicate = true
      return
    }

    const checkout = event.checkout && typeof event.checkout === 'object' ? event.checkout : null
    const subscription = event.subscription && typeof event.subscription === 'object' ? event.subscription : null
    const payment = event.payment && typeof event.payment === 'object' ? event.payment : null

    if (checkout && ['CHECKOUT_PAID', 'CHECKOUT_CANCELED', 'CHECKOUT_EXPIRED'].includes(eventName)) {
      const checkoutId = string(checkout.id)
      const externalReference = string(checkout.externalReference)
      if (checkoutId || externalReference) {
        const status: WalletBillingStatus = eventName === 'CHECKOUT_PAID' ? 'scheduled' : 'expired'
        const [row] = await tx<WalletSubscriptionRow[]>`
          update wallet_subscriptions
          set asaas_checkout_id = coalesce(asaas_checkout_id, ${checkoutId}),
              status = ${status}, updated_at = now()
          where (asaas_checkout_id = ${checkoutId} or external_reference = ${externalReference})
            and status in ('creating', 'checkout_created', 'scheduled')
          returning *`
        if (row) affected.add(row.org_id)
      }
    }

    if (subscription && eventName.startsWith('SUBSCRIPTION_')) {
      const remoteId = string(subscription.id)
      const externalReference = string(subscription.externalReference)
      const checkoutId = string(subscription.checkoutSession)
      let row: WalletSubscriptionRow | undefined
      if (remoteId) [row] = await tx<WalletSubscriptionRow[]>`select * from wallet_subscriptions where asaas_subscription_id = ${remoteId} limit 1`
      if (!row && externalReference) [row] = await tx<WalletSubscriptionRow[]>`select * from wallet_subscriptions where external_reference = ${externalReference} limit 1`
      if (!row && checkoutId) [row] = await tx<WalletSubscriptionRow[]>`select * from wallet_subscriptions where asaas_checkout_id = ${checkoutId} limit 1`
      if (row) {
        const canceled = eventName === 'SUBSCRIPTION_DELETED' || eventName === 'SUBSCRIPTION_INACTIVATED'
          || subscription.status === 'INACTIVE' || subscription.status === 'EXPIRED'
        const status: WalletBillingStatus = canceled ? 'canceled'
          : ['creating', 'checkout_created'].includes(row.status) ? 'scheduled'
            : row.status
        const due = date(subscription.nextDueDate)
        const [updated] = await tx<WalletSubscriptionRow[]>`
          update wallet_subscriptions
          set asaas_subscription_id = coalesce(${remoteId}, asaas_subscription_id),
              status = ${status},
              next_charge_at = coalesce(${due}, next_charge_at),
              ends_at = case when ${status} = 'canceled' then coalesce(ends_at, ${endOfCalendarDate(due)}) else ends_at end,
              canceled_at = case when ${status} = 'canceled' then coalesce(canceled_at, now()) else canceled_at end,
              grace_until = case when ${status} = 'canceled' then null else grace_until end,
              updated_at = now()
          where id = ${row.id} returning *`
        if (updated) affected.add(updated.org_id)
      }
    }

    if (payment) {
      const remoteSubscriptionId = string(payment.subscription)
      const externalReference = string(payment.externalReference)
      if (remoteSubscriptionId || externalReference) {
        if (['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED'].includes(eventName)) {
          const [row] = await tx<WalletSubscriptionRow[]>`
            select * from wallet_subscriptions
            -- The checkout, subscription and first payment webhooks are
            -- independent deliveries. A confirmed first payment is
            -- authoritative even when it arrives before CHECKOUT_PAID or
            -- SUBSCRIPTION_CREATED, while the durable external reference
            -- still identifies its reserved checkout safely.
            where (asaas_subscription_id = ${remoteSubscriptionId} or external_reference = ${externalReference})
              and status in ('creating', 'checkout_created', 'scheduled', 'active', 'past_due')
            limit 1 for update`
          if (row) {
            const [updated] = await tx<WalletSubscriptionRow[]>`
              update wallet_subscriptions
              set asaas_subscription_id = coalesce(asaas_subscription_id, ${remoteSubscriptionId}),
                  status = 'active', starts_at = coalesce(starts_at, now()), grace_until = null,
                  ends_at = null, next_charge_at = coalesce(${date(payment.dueDate)}, next_charge_at), updated_at = now()
              where id = ${row.id} returning *`
            if (updated) affected.add(updated.org_id)
          }
        }
        if (['PAYMENT_OVERDUE', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS'].includes(eventName)) {
          const [row] = await tx<WalletSubscriptionRow[]>`
            select * from wallet_subscriptions
            where (asaas_subscription_id = ${remoteSubscriptionId} or external_reference = ${externalReference})
              and status in ('creating', 'checkout_created', 'scheduled', 'active')
            limit 1 for update`
          if (row) {
            const grace = row.status === 'scheduled' ? null : new Date(Date.now() + 7 * 86400_000)
            const [updated] = await tx<WalletSubscriptionRow[]>`
              update wallet_subscriptions
              set asaas_subscription_id = coalesce(asaas_subscription_id, ${remoteSubscriptionId}),
                  status = 'past_due', grace_until = ${grace}, updated_at = now()
              where id = ${row.id} returning *`
            if (updated) affected.add(updated.org_id)
          }
        }
      }
    }
  })
  affected.forEach(forgetWalletBilling)
  return { accepted: true, duplicate }
}
