import assert from 'node:assert/strict'
import test from 'node:test'
import { isSale } from '../apps/web/src/lib/sound.js'
import { createSaleNoticeMatcher } from '../apps/web/src/lib/sale-notice.js'

test('a test notification uses the same sound as an approved sale', () => {
  assert.equal(isSale('test'), true)
  assert.equal(isSale('payment.succeeded'), true)
  assert.equal(isSale('subscription.activated'), true)
})

test('other notifications do not use the sale sound', () => {
  for (const kind of ['payment.refunded', 'dispute.created', 'app.update', '', undefined, null]) {
    assert.equal(isSale(kind), false)
  }
})

test('a push is not discarded merely because the live stream is connected', () => {
  const accept = createSaleNoticeMatcher()
  const sale = { kind: 'payment.succeeded', id: 'pay_1', org: 'org_1', mode: 'live' }
  assert.equal(accept('notification', sale, 1000), true)
  assert.equal(accept('stream', sale, 1100), false)
})

test('the stream and device notification announce the same sale only once in either order', () => {
  const accept = createSaleNoticeMatcher()
  const first = { kind: 'payment.succeeded', id: 'pay_1', org: 'org_1', mode: 'live' }
  const second = { kind: 'payment.succeeded', id: 'pay_2', org: 'org_1', mode: 'test' }
  assert.equal(accept('stream', first, 1000), true)
  assert.equal(accept('notification', first, 1100), false)
  assert.equal(accept('notification', second, 1200), true)
  assert.equal(accept('stream', second, 1300), false)
})

test('separate events and scopes are not suppressed, and unmatched notices expire', () => {
  const accept = createSaleNoticeMatcher(10_000)
  const sale = { kind: 'payment.succeeded', id: 'pay_1', org: 'org_1', mode: 'live' }
  assert.equal(accept('stream', sale, 1000), true)
  assert.equal(accept('stream', sale, 1100), true)
  assert.equal(accept('notification', { ...sale, org: 'org_2' }, 1200), true)
  assert.equal(accept('notification', { ...sale, mode: 'test' }, 1200), true)
  assert.equal(accept('notification', { ...sale, id: 'pay_2' }, 1200), true)
  assert.equal(accept('notification', { ...sale, kind: 'subscription.activated' }, 1200), true)
  assert.equal(accept('notification', sale, 20_000), true)
})

test('repeated same-source events can each be matched by the other source', () => {
  const accept = createSaleNoticeMatcher()
  const sale = { kind: 'payment.succeeded', id: 'pay_1', org: 'org_1', mode: 'live' }
  assert.equal(accept('stream', sale, 1000), true)
  assert.equal(accept('stream', sale, 1100), true)
  assert.equal(accept('notification', sale, 1200), false)
  assert.equal(accept('notification', sale, 1300), false)
  assert.equal(accept('notification', sale, 1400), true)
})

test('notices without enough identity to match are never discarded', () => {
  const accept = createSaleNoticeMatcher()
  const testNotice = { kind: 'test' }
  assert.equal(accept('stream', testNotice, 1000), true)
  assert.equal(accept('notification', testNotice, 1100), true)
})
