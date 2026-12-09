/**
 * Bridge to the single product-plan source in `shared/plans.ts`.
 * Components must import plans and prices from here; never copy amounts or
 * benefit lists into the landing, dashboard or admin.
 */
export {
  BILLING_FEATURES,
  BILLING_INTERVALS,
  BILLING_PLAN_ORDER,
  BILLING_PLANS,
  billingAmount,
  billingIntervalLabel,
  billingIntervalUnit,
  isBillingInterval,
  isBillingPlan,
  planFeatures,
  planIncludes,
} from '../../../../shared/plans'
export type { BillingFeature, BillingInterval, BillingPlan, Plan } from '../../../../shared/plans'
