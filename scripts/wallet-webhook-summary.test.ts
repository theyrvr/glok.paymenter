import assert from 'node:assert/strict'
import test from 'node:test'
import { summarizeWalletWebhook } from '../server/services/wallet-webhook-summary.js'

test('Asaas balanceData PIX_INFRACTION opens a payment-linked MED candidate', () => {
  const summary = summarizeWalletWebhook({
    id: 'evt_balance',
    dateCreated: '2026-11-27T12:34:56.000Z',
    account: { id: 'acc_wallet' },
    balanceData: {
      value: 1234.56,
      type: 'PIX_INFRACTION',
      paymentId: 'pay_wallet',
    },
  }, 'BALANCE_VALUE_BLOCKED')

  assert.deepEqual(summary, {
    provider_event: 'BALANCE_VALUE_BLOCKED',
    provider_account_id: 'acc_wallet',
    provider_payment_id: 'pay_wallet',
    provider_transfer_id: null,
    amount: 123456,
    reason: 'PIX_INFRACTION',
    occurred_at: '2026-11-27T12:34:56.000Z',
  })
})

test('the prior balance shape remains readable without turning a generic hold into a MED', () => {
  const summary = summarizeWalletWebhook({
    account: { id: 'acc_wallet' },
    balance: { amount: '10,50', reason: 'judicial', paymentId: null },
  }, 'BALANCE_VALUE_BLOCKED')

  assert.equal(summary.amount, 1050)
  assert.equal(summary.reason, 'JUDICIAL')
  assert.equal(summary.provider_payment_id, null)
})
