import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError } from '../server/lib/errors.js'
import { ProviderError } from '../server/providers/types.js'
import { summarizeWalletAnticipationSimulation, walletAnticipationEligibilityError } from '../server/services/wallet-anticipation-summary.js'

const payment = {
  id: 'pay_local',
  provider_payment_id: 'pay_asaas',
  amount: 8_000,
}

test('Asaas anticipation simulation keeps the provider conditions in cents without creating an anticipation', () => {
  assert.deepEqual(summarizeWalletAnticipationSimulation({
    payment: 'pay_asaas',
    anticipationDate: '2026-11-27',
    dueDate: '2026-12-03',
    fee: 2.33,
    anticipationDays: 6,
    netValue: 73.68,
    totalValue: 80,
    value: 76.01,
    isDocumentationRequired: false,
  }, payment), {
    payment_id: 'pay_local',
    provider_payment_id: 'pay_asaas',
    total_amount: 8_000,
    net_amount: 7_368,
    value: 7_601,
    fee: 233,
    anticipation_days: 6,
    anticipation_date: '2026-11-27',
    due_date: '2026-12-03',
    documentation_required: false,
    requested: false,
  })
})

test('malformed or mismatched simulation responses cannot be shown as an eligible receivable', () => {
  assert.equal(summarizeWalletAnticipationSimulation({
    payment: 'pay_other',
    isDocumentationRequired: false,
  }, payment), null)
  assert.equal(summarizeWalletAnticipationSimulation({
    payment: 'pay_asaas',
    totalValue: 'not money',
    isDocumentationRequired: false,
  }, payment), null)
  assert.equal(summarizeWalletAnticipationSimulation({
    payment: 'pay_asaas',
    dueDate: '2026-13-40',
    isDocumentationRequired: false,
  }, payment), null)
  assert.equal(summarizeWalletAnticipationSimulation({
    payment: 'pay_asaas',
    isDocumentationRequired: 'false',
  }, payment), null)
  assert.equal(summarizeWalletAnticipationSimulation({
    payment: 'pay_asaas',
    isDocumentationRequired: false,
  }, payment), null)
})

test('an unavailable simulation is actionable without exposing the provider reply', () => {
  const error = walletAnticipationEligibilityError(new ProviderError('asaas', 'payment not eligible', false, 400))
  assert.ok(error instanceof ApiError)
  assert.equal(error.status, 409)
  assert.equal(error.type, 'conflict')
  assert.equal(error.extra.code, 'anticipation_simulation_unavailable')
  assert.doesNotMatch(error.message, /payment not eligible/)
  assert.equal(walletAnticipationEligibilityError(new ProviderError('asaas', 'timeout', true, 504)), null)
})
