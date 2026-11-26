import assert from 'node:assert/strict'
import test from 'node:test'
import {
  hasBillingAccess,
  isFutureRecurringTerm,
  nextBillingTermStart,
  paymentAppliesPendingPlan,
  renewalAction,
  type BillingTerm,
} from '../server/services/billing-state.js'

const now = new Date('2026-11-24T15:00:00.000Z')
const term = (overrides: Partial<BillingTerm> = {}): BillingTerm => ({
  source: 'asaas',
  status: 'active',
  starts_at: '2026-11-01T03:00:00.000Z',
  ends_at: null,
  next_charge_at: '2026-12-01',
  grace_until: null,
  asaas_subscription_id: 'sub_example',
  ...overrides,
})

test('access survives a paid term, cancellation and grace, but not expiration', () => {
  assert.equal(hasBillingAccess(term(), now), true)
  assert.equal(hasBillingAccess(term({ status: 'canceled', ends_at: '2026-12-01T03:00:00.000Z' }), now), true)
  assert.equal(hasBillingAccess(term({ status: 'past_due', grace_until: '2026-11-25T15:00:00.000Z' }), now), true)

  assert.equal(hasBillingAccess(term({ status: 'scheduled', starts_at: '2026-12-01T03:00:00.000Z' }), now), false)
  assert.equal(hasBillingAccess(term({ status: 'canceled', ends_at: '2026-11-24T15:00:00.000Z' }), now), false)
  assert.equal(hasBillingAccess(term({ status: 'past_due', grace_until: '2026-11-24T15:00:00.000Z' }), now), false)
})

test('extensions reuse a live recurring authorization and schedule a fresh term after grants, cancellation or expiration', () => {
  assert.equal(renewalAction(term(), null), 'update_current')
  assert.equal(renewalAction(term({ status: 'past_due' }), null), 'update_current')
  assert.equal(renewalAction(term({ source: 'grant' }), null), 'open_checkout')
  assert.equal(renewalAction(term({ status: 'canceled' }), null), 'open_checkout')
  assert.equal(renewalAction(null, null), 'open_checkout')

  const future = term({ status: 'scheduled', starts_at: '2026-12-01T03:00:00.000Z' })
  assert.equal(isFutureRecurringTerm(future, now), true)
  assert.equal(renewalAction(null, future), 'update_scheduled')
  assert.equal(isFutureRecurringTerm(term({ status: 'past_due' }), now), false)

  assert.equal(
    nextBillingTermStart(term({ ends_at: '2027-11-24T15:00:00.000Z' }), now).toISOString(),
    '2027-11-24T15:00:00.000Z',
  )
  assert.equal(
    nextBillingTermStart(term({ ends_at: null, next_charge_at: '2026-12-01' }), now).toISOString(),
    '2026-12-01T03:00:00.000Z',
  )
})

test('a scheduled annual plan becomes current only when its matching renewal is confirmed', () => {
  const pending = {
    pendingPlan: 'fluxo',
    pendingInterval: 'annual',
    effectiveOn: '2026-12-01',
    paymentDueDate: '2026-12-01',
    expectedAmount: 300_000,
  }
  assert.equal(paymentAppliesPendingPlan({ ...pending, paymentAmount: 300_000 }), true)
  assert.equal(paymentAppliesPendingPlan({ ...pending, paymentAmount: 25_000 }), false)
  assert.equal(paymentAppliesPendingPlan({ ...pending, paymentDueDate: '2026-11-01', paymentAmount: 300_000 }), false)
  assert.equal(paymentAppliesPendingPlan({ ...pending, paymentAmount: null }), false)
})
