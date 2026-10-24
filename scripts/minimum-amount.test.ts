import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coverage, coverageWarnings, estimateFee, minimumAmount, neverAccepts } from '../server/services/routing.js'

test('the provider minimum applies when the fee leaves money below it', () => {
  assert.deepEqual(minimumAmount({ provider: 'asaas', fees: { pix: { pct: 0, fixed: 199 } } }, 'pix'), { amount: 500, source: 'provider' })
})

test('a fee larger than the provider minimum raises the minimum to the first amount that leaves a cent', () => {
  const account = { provider: 'asaas', fees: { boleto: { pct: 0, fixed: 699 } } }
  const m = minimumAmount(account, 'boleto')
  assert.deepEqual(m, { amount: 700, source: 'fee' })
  assert.equal(m.amount - estimateFee(account, 'boleto', m.amount), 1)
  assert.equal(m.amount - 1 - estimateFee(account, 'boleto', m.amount - 1), 0)
})

test('percentage fees with a floor, like Woovi', () => {
  const m = minimumAmount({ provider: 'woovi', fees: {} }, 'pix')
  assert.deepEqual(m, { amount: 51, source: 'fee' })
})

test('a negotiated minimum replaces the provider one, but never goes under the fee', () => {
  assert.deepEqual(minimumAmount({ provider: 'asaas', fees: { pix: { pct: 0, fixed: 99, minimum_amount: 200 } } }, 'pix'), { amount: 200, source: 'account' })
  assert.deepEqual(minimumAmount({ provider: 'asaas', fees: { pix: { pct: 0, fixed: 99, minimum_amount: 50 } } }, 'pix'), { amount: 100, source: 'fee' })
})

test('installments multiply the minimum installment', () => {
  assert.deepEqual(minimumAmount({ provider: 'pagbank', fees: {} }, 'card', 6), { amount: 3000, source: 'installment' })
  assert.deepEqual(minimumAmount({ provider: 'pagbank', fees: {} }, 'card', 1), { amount: 100, source: 'provider' })
})

test('a fee of 100% or more never leaves anything', () => {
  assert.ok(neverAccepts(minimumAmount({ provider: 'inter', fees: { pix: { pct: 100, fixed: 0 } } }, 'pix')))
})

test('coverage finds the smallest amount and where failover starts, and warns when a change raises it', () => {
  const inter = { id: 'pa_1', label: 'Inter', provider: 'inter', methods: ['pix' as const], enabled: true, fees: { pix: { pct: 0.9, fixed: 0, min: 10, max: 150 } } }
  const asaas = { id: 'pa_2', label: 'Asaas', provider: 'asaas', methods: ['pix' as const], enabled: true, fees: { pix: { pct: 0, fixed: 199 } } }
  const before = coverage([inter, asaas])
  assert.equal(before.pix.minimum, 11)
  assert.equal(before.pix.failover_from, 500)
  assert.equal(before.card.minimum, null)
  const after = coverage([{ ...inter, enabled: false }, asaas])
  assert.equal(after.pix.minimum, 500)
  assert.equal(coverageWarnings(before, after).length, 1)
  assert.match(coverageWarnings(before, after)[0], /R\$ 5,00/)
  assert.deepEqual(coverageWarnings(before, before), [])
})
