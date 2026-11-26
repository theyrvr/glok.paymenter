/**
 * The plans sold for Sarah itself. They are deliberately separate from a merchant's
 * payment subscriptions (`subscriptions`): this controls access to the platform.
 */
export type BillingPlan = 'impulso' | 'fluxo' | 'escala'
export type BillingInterval = 'monthly' | 'annual'
export type BillingFeature =
  | 'payments'
  | 'connections'
  | 'routing'
  | 'recurring'
  | 'webhooks'
  | 'integrations'
  | 'reconciliation'
  | 'subaccounts'
  | 'oauth'
  | 'protection'

type Plan = {
  id: BillingPlan
  name: string
  /** Cents for one monthly cycle. */
  amount: number
  description: string
  features: readonly string[]
  featured?: boolean
}

const INTERVALS = {
  monthly: { cycle: 'MONTHLY', label: 'Mensal', unit: 'mês', multiplier: 1 },
  annual: { cycle: 'YEARLY', label: 'Anual', unit: 'ano', multiplier: 12 },
} as const

export const BILLING_PLANS: Record<BillingPlan, Plan> = {
  impulso: {
    id: 'impulso',
    name: 'Impulso',
    amount: 10_000,
    description: 'Para começar a receber com clareza.',
    features: ['Cobranças por Pix, cartão e boleto', 'Links de pagamento e clientes', 'Contas conectadas e painel de vendas'],
  },
  fluxo: {
    id: 'fluxo',
    name: 'Fluxo',
    amount: 25_000,
    description: 'Para quem já vende todos os dias.',
    featured: true,
    features: ['Tudo do Impulso', 'Assinaturas no cartão e roteamento', 'Webhooks, integrações e conferência'],
  },
  escala: {
    id: 'escala',
    name: 'Escala',
    amount: 50_000,
    description: 'Para uma operação que não pode parar.',
    features: ['Tudo do Fluxo', 'Subcontas, split e apps OAuth', 'Proteção avançada e automações'],
  },
}

const FEATURES: Record<BillingPlan, readonly BillingFeature[]> = {
  impulso: ['payments', 'connections'],
  fluxo: ['payments', 'connections', 'routing', 'recurring', 'webhooks', 'integrations', 'reconciliation'],
  escala: ['payments', 'connections', 'routing', 'recurring', 'webhooks', 'integrations', 'reconciliation', 'subaccounts', 'oauth', 'protection'],
}

export const isBillingPlan = (value: string): value is BillingPlan => Object.hasOwn(BILLING_PLANS, value)
export const isBillingInterval = (value: string): value is BillingInterval => Object.hasOwn(INTERVALS, value)
export const planIncludes = (plan: BillingPlan, feature: BillingFeature) => FEATURES[plan].includes(feature)
export const billingAmount = (plan: BillingPlan, interval: BillingInterval) => BILLING_PLANS[plan].amount * INTERVALS[interval].multiplier
export const billingIntervalLabel = (interval: BillingInterval) => INTERVALS[interval].label
export const billingIntervalUnit = (interval: BillingInterval) => INTERVALS[interval].unit
export const billingProviderCycle = (interval: BillingInterval) => INTERVALS[interval].cycle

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
