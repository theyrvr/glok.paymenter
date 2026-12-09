/**
 * The plans sold for Sarah itself. They are deliberately separate from a merchant's
 * payment subscriptions (`subscriptions`): this controls access to the platform.
 *
 * The plan data lives in `shared/plans.ts` so the site and the panel read the same
 * prices, descriptions and limits. This module adds the Asaas payloads only.
 */
import {
  BILLING_PLANS,
  billingAmount,
  billingIntervalLabel,
  billingProviderCycle,
  type BillingInterval,
  type BillingPlan,
} from '../../shared/plans.js'

export * from '../../shared/plans.js'

type CheckoutInput = {
  plan: BillingPlan
  interval: BillingInterval
  reference: string
  nextDueDate: string
  callback: { successUrl: string; cancelUrl: string; expiredUrl: string }
}

type SubscriptionUpdateInput = Pick<CheckoutInput, 'plan' | 'interval' | 'nextDueDate'>

function planDescription(plan: BillingPlan, interval: BillingInterval) {
  return `Plano ${BILLING_PLANS[plan].name} · ${billingIntervalLabel(interval)}`
}

/**
 * Keep this payload intentionally sparse. In particular, no `customerData`,
 * address, postal code, company number, or local information is sent to the
 * hosted checkout. It collects only what it needs from the payer itself.
 */
export function asaasPlanCheckout(input: CheckoutInput) {
  return {
    billingTypes: ['CREDIT_CARD'],
    chargeTypes: ['RECURRENT'],
    minutesToExpire: 60,
    externalReference: input.reference,
    callback: input.callback,
    items: [{
      name: `Plano ${BILLING_PLANS[input.plan].name}`,
      description: planDescription(input.plan, input.interval),
      quantity: 1,
      value: billingAmount(input.plan, input.interval) / 100,
    }],
    subscription: {
      cycle: billingProviderCycle(input.interval),
      nextDueDate: input.nextDueDate,
    },
  }
}

/**
 * Changes only the next renewal of an already authorized card subscription.
 * Pending charges are updated as well, otherwise providers may keep an old
 * charge generated ahead of its due date.
 */
export function asaasPlanSubscriptionUpdate(input: SubscriptionUpdateInput) {
  return {
    value: billingAmount(input.plan, input.interval) / 100,
    cycle: billingProviderCycle(input.interval),
    nextDueDate: input.nextDueDate,
    description: planDescription(input.plan, input.interval),
    updatePendingPayments: true,
  }
}
