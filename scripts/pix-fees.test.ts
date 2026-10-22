import assert from 'node:assert/strict'
import { test } from 'node:test'
import { estimateFee } from '../server/services/routing.js'

const account = {
  provider: 'inter',
  fees: { pix: { pct: 0.9, fixed: 0, min: 10, max: 150, free_monthly: 30,
    with_due: { pct: 0.99, fixed: 0, min: 10, max: 199 } } },
}

test('Pix immediate and due QR fees respect separate floors and caps', () => {
  assert.equal(estimateFee(account, 'pix', 100), 10)
  assert.equal(estimateFee(account, 'pix', 10_000), 90)
  assert.equal(estimateFee(account, 'pix', 100_000), 150)
  assert.equal(estimateFee(account, 'pix', 100, 1, { pixType: 'with_due' }), 10)
  assert.equal(estimateFee(account, 'pix', 100_000, 1, { pixType: 'with_due' }), 199)
})

test('monthly allowance ends exactly after the configured number of receipts', () => {
  assert.equal(estimateFee(account, 'pix', 10_000, 1, { freeUsed: 29 }), 0)
  assert.equal(estimateFee(account, 'pix', 10_000, 1, { freeUsed: 30 }), 90)
  assert.equal(estimateFee(account, 'pix', 10_000, 1, { pixType: 'with_due', freeUsed: 29 }), 0)
  assert.equal(estimateFee(account, 'pix', 10_000, 1, { pixType: 'automatic', freeUsed: 0 }), 90)
})
