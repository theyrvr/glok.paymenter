import { I } from './icons'
import { money } from '../lib/format'
import {
  BILLING_FEATURES,
  BILLING_PLAN_ORDER,
  BILLING_PLANS,
  billingAmount,
  planIncludes,
  type BillingFeature,
  type BillingInterval,
  type BillingPlan,
} from '../lib/plans'

type PlanCta = { href: string; label: string }

/**
 * The public plan columns. Prices and benefits come from `shared/plans.ts`, the
 * same source the panel uses. No annual discount is implied: the yearly price is
 * exactly twelve monthly cycles.
 */
const DEFAULT_FEATURED = BILLING_PLAN_ORDER.find((id) => BILLING_PLANS[id].featured) ?? null

export function PlanColumns({ interval = 'monthly', ctaFor, featured = DEFAULT_FEATURED }: {
  interval?: BillingInterval
  ctaFor: (plan: BillingPlan) => PlanCta
  featured?: BillingPlan | null
}) {
  return (
    <div className="price-plans">
      {BILLING_PLAN_ORDER.map((id) => {
        const plan = BILLING_PLANS[id]
        const amount = billingAmount(id, interval)
        const cta = ctaFor(id)
        return (
          <article key={id} className={`price-plan ${featured === id ? 'is-featured' : ''}`} aria-labelledby={`plan-${id}`}>
            <header className="price-plan-head">
              <div>
                <h3 id={`plan-${id}`}>{plan.name}</h3>
                <p>{plan.description}</p>
              </div>
              {featured === id && <span className="price-flag">Recomendado</span>}
            </header>
            <p className="price-value">
              <span className="num">{money(amount)}</span>
              <small>por {interval === 'annual' ? 'ano' : 'mês'}</small>
            </p>
            <p className="price-cycle">
              {interval === 'annual' ? '12 meses pagos de uma vez.' : 'Renovação mensal. Cancele quando quiser.'}
            </p>
            <ul className="price-features">
              {plan.features.map((feature) => <li key={feature}><I.check width={16} />{feature}</li>)}
            </ul>
            <a href={cta.href} className={`btn ${featured === id ? 'btn-primary' : 'btn-secondary'} btn-lg btn-block`}>{cta.label}</a>
          </article>
        )
      })}
    </div>
  )
}

// The order is the source object's order, so a new feature appears here without a second list.
const FEATURE_ORDER = Object.keys(BILLING_FEATURES) as BillingFeature[]

/** What each plan includes, in the panel's own feature vocabulary. No invented limits. */
export function PlanComparison() {
  return (
    <div className="price-compare-wrap">
      <table className="price-compare">
        <caption className="sr-only">O que cada plano inclui</caption>
        <thead>
          <tr>
            <th scope="col">Recurso</th>
            {BILLING_PLAN_ORDER.map((id) => <th key={id} scope="col">{BILLING_PLANS[id].name}</th>)}
          </tr>
        </thead>
        <tbody>
          {FEATURE_ORDER.map((feature) => {
            const item = BILLING_FEATURES[feature]
            return (
              <tr key={feature}>
                <th scope="row"><strong>{item.label}</strong><small>{item.detail}</small></th>
                {BILLING_PLAN_ORDER.map((id) => {
                  const included = planIncludes(id, feature)
                  return (
                    <td key={id} className={included ? 'is-in' : 'is-out'}>
                      {included ? <I.check width={17} aria-hidden /> : <I.minus width={17} aria-hidden />}
                      <span className="sr-only">{included ? `Incluído no ${BILLING_PLANS[id].name}` : `Não incluído no ${BILLING_PLANS[id].name}`}</span>
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
