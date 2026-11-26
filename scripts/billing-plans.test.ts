import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  BILLING_PLANS,
  asaasPlanCheckout,
  asaasPlanSubscriptionUpdate,
  billingAmount,
  billingProviderCycle,
  planIncludes,
} from '../server/services/billing-plans.js'

const callback = {
  successUrl: 'https://dash.example/billing-return?checkout=success',
  cancelUrl: 'https://dash.example/billing-return?checkout=canceled',
  expiredUrl: 'https://dash.example/billing-return?checkout=expired',
}

test('the platform checkout is card-only and supports monthly or annual terms', () => {
  const monthly = asaasPlanCheckout({
    plan: 'fluxo',
    interval: 'monthly',
    reference: 'billref_example',
    nextDueDate: '2026-11-24',
    callback,
  })
  const annual = asaasPlanCheckout({
    plan: 'fluxo',
    interval: 'annual',
    reference: 'billref_example_annual',
    nextDueDate: '2027-11-24',
    callback,
  })
  assert.deepEqual(monthly.billingTypes, ['CREDIT_CARD'])
  assert.deepEqual(monthly.chargeTypes, ['RECURRENT'])
  assert.equal(monthly.items[0].value, 250)
  assert.equal(monthly.subscription.cycle, 'MONTHLY')
  assert.equal(annual.items[0].value, 3000)
  assert.equal(annual.subscription.cycle, 'YEARLY')
  assert.equal('customerData' in annual, false)
  assert.equal('customer' in annual, false)
  assert.doesNotMatch(JSON.stringify(annual), /address|postalCode|cpfCnpj|company|location|number|slug|acme/i)
})

test('an existing card subscription changes only its next renewal', () => {
  const payload = asaasPlanSubscriptionUpdate({
    plan: 'escala',
    interval: 'annual',
    nextDueDate: '2027-01-31',
  })
  assert.deepEqual(payload, {
    value: 6000,
    cycle: 'YEARLY',
    nextDueDate: '2027-01-31',
    description: 'Plano Escala · Anual',
    updatePendingPayments: true,
  })
})

test('the plans form a feature hierarchy and annual prices are twelve monthly cycles', () => {
  assert.equal(BILLING_PLANS.impulso.amount, 10_000)
  assert.equal(BILLING_PLANS.fluxo.amount, 25_000)
  assert.equal(BILLING_PLANS.escala.amount, 50_000)
  assert.equal(billingAmount('impulso', 'annual'), 120_000)
  assert.equal(billingAmount('fluxo', 'annual'), 300_000)
  assert.equal(billingAmount('escala', 'annual'), 600_000)
  assert.equal(billingProviderCycle('monthly'), 'MONTHLY')
  assert.equal(billingProviderCycle('annual'), 'YEARLY')
  assert.equal(planIncludes('impulso', 'payments'), true)
  assert.equal(planIncludes('impulso', 'recurring'), false)
  assert.equal(planIncludes('fluxo', 'recurring'), true)
  assert.equal(planIncludes('fluxo', 'subaccounts'), false)
  assert.equal(planIncludes('escala', 'subaccounts'), true)
})

test('the plan panel keeps internal billing infrastructure out of its copy', () => {
  const panel = readFileSync(new URL('../apps/web/src/pages/app/Billing.tsx', import.meta.url), 'utf8')
  const callback = readFileSync(new URL('../apps/web/src/App.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(panel, /asaas/i)
  assert.doesNotMatch(callback, /asaas/i)
})
