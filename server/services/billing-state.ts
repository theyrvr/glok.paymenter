/**
 * Pure plan-lifecycle rules shared by the database service and its tests.
 * Dates from Postgres can be Date instances while calendar renewal dates are
 * strings, so normalize them here instead of making each caller guess.
 */
export type BillingLifecycle =
  | 'creating'
  | 'checkout_created'
  | 'scheduled'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'expired'
  | 'superseded'
  | 'failed'

export type BillingTerm = {
  source: 'asaas' | 'grant'
  status: BillingLifecycle
  starts_at: Date | string | null
  ends_at: Date | string | null
  next_charge_at: string | null
  grace_until: Date | string | null
  asaas_subscription_id?: string | null
}

export type RenewalAction = 'update_current' | 'update_scheduled' | 'open_checkout'

function instant(value: Date | string | null | undefined) {
  if (!value) return null
  const result = value instanceof Date ? value : new Date(value)
  return Number.isNaN(result.getTime()) ? null : result
}

function calendarStart(value: string) {
  return new Date(`${value}T00:00:00-03:00`)
}

/**
 * An entitlement can outlive recurring collection: a canceled term stays
 * usable through its end, and an overdue term stays usable through grace.
 */
export function hasBillingAccess(term: BillingTerm, now = new Date()) {
  const startsAt = instant(term.starts_at)
  const endsAt = instant(term.ends_at)
  if (startsAt && startsAt > now) return false
  if (endsAt && endsAt <= now) return false
  return term.status === 'active'
    || term.status === 'canceled'
    || (term.status === 'past_due' && (instant(term.grace_until)?.getTime() ?? 0) > now.getTime())
}

/** A hosted-card subscription has been paid or prepared for a later term. */
export function isFutureRecurringTerm(term: BillingTerm, now = new Date()) {
  if (term.source !== 'asaas') return false
  const startsAt = instant(term.starts_at)
  return term.status === 'scheduled'
    || (term.status === 'active' && !!startsAt && startsAt > now)
    || (term.status === 'past_due' && !!startsAt && startsAt > now)
}

/** Where a new recurring term begins after an existing entitlement. */
export function nextBillingTermStart(current: Pick<BillingTerm, 'ends_at' | 'next_charge_at'> | null, now = new Date()) {
  return instant(current?.ends_at)
    ?? (current?.next_charge_at ? calendarStart(current.next_charge_at) : null)
    ?? now
}

/**
 * Reuse the same recurring authorization while it covers the current term;
 * otherwise open one checkout for a fresh future term. This is what prevents
 * parallel recurring subscriptions during upgrades and extensions.
 */
export function renewalAction(current: BillingTerm | null, scheduled: BillingTerm | null): RenewalAction {
  if (current?.source === 'asaas' && (current.status === 'active' || current.status === 'past_due')) return 'update_current'
  if (scheduled?.asaas_subscription_id) return 'update_scheduled'
  return 'open_checkout'
}

/**
 * A plan change takes effect only on the paid renewal it was scheduled for.
 * Both the renewal date and its value must match; a prior payment must never
 * accidentally activate a future plan.
 */
export function paymentAppliesPendingPlan(input: {
  pendingPlan: string | null
  pendingInterval: string | null
  effectiveOn: string | null
  paymentDueDate: string | null
  paymentAmount: number | null
  expectedAmount: number | null
}) {
  return !!input.pendingPlan
    && !!input.pendingInterval
    && !!input.effectiveOn
    && !!input.paymentDueDate
    && input.paymentDueDate >= input.effectiveOn
    && input.paymentAmount !== null
    && input.expectedAmount !== null
    && input.paymentAmount === input.expectedAmount
}
