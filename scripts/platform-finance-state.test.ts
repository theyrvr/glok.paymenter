import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_ASAAS_FEE_BPS,
  canPrepareNfse,
  centsOf,
  mergePlatformBillingStatus,
  platformBillingAmounts,
  platformBillingDisputeTransition,
  platformBillingPaymentStatus,
} from '../server/services/platform-finance-state.js'

test('the platform planning fee defaults to 1.99%, not the 0.99% Pix rate', () => {
  assert.equal(DEFAULT_ASAAS_FEE_BPS, 199)
  assert.deepEqual(platformBillingAmounts({ gross: 10_000 }), {
    fee: 199,
    net: 9_801,
    fee_source: 'configured',
  })
  assert.deepEqual(platformBillingAmounts({ gross: 25_000 }), {
    fee: 498,
    net: 24_502,
    fee_source: 'configured',
  })
})

test('reported processor net amounts replace the planning estimate when they are usable', () => {
  assert.deepEqual(platformBillingAmounts({ gross: 10_000, reportedNet: 9_670 }), {
    fee: 330,
    net: 9_670,
    fee_source: 'reported',
  })
  assert.deepEqual(platformBillingAmounts({ gross: 10_000, reportedNet: 10_001 }), {
    fee: 199,
    net: 9_801,
    fee_source: 'configured',
  })
})

test('currency values and late billing webhooks are normalized without undoing a refund', () => {
  assert.equal(centsOf('25,50'), 2550)
  assert.equal(centsOf(25.5), 2550)
  assert.equal(centsOf('not money'), null)
  assert.equal(platformBillingPaymentStatus('PAYMENT_RECEIVED'), 'received')
  assert.equal(platformBillingPaymentStatus('PAYMENT_REFUNDED'), 'refunded')
  assert.equal(mergePlatformBillingStatus('refunded', 'received'), 'refunded')
  assert.equal(canPrepareNfse('confirmed'), true)
  assert.equal(canPrepareNfse('refunded'), false)
})

test('chargeback review follows documented events without treating ordinary refunds as disputes', () => {
  assert.equal(platformBillingDisputeTransition(null, 'PAYMENT_REFUNDED'), null)
  assert.equal(platformBillingDisputeTransition(null, 'PAYMENT_CHARGEBACK_REQUESTED'), 'open')
  assert.equal(platformBillingDisputeTransition('open', 'PAYMENT_CHARGEBACK_DISPUTE'), 'under_review')
  assert.equal(platformBillingDisputeTransition('under_review', 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL'), 'awaiting_reversal')
  assert.equal(platformBillingDisputeTransition('awaiting_reversal', 'PAYMENT_RECEIVED'), 'closed')
  assert.equal(platformBillingDisputeTransition('under_review', 'PAYMENT_REFUNDED'), 'lost')
  assert.equal(platformBillingDisputeTransition('closed', 'PAYMENT_CHARGEBACK_REQUESTED'), null)
})
