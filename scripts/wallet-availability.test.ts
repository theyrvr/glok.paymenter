import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Hono } from 'hono'
import { ApiError } from '../server/lib/errors.js'
import { requireWalletAvailable } from '../server/services/wallet-availability.js'

test('wallet operations are unavailable without affecting connected accounts or cancellation', async () => {
  const app = new Hono()
  app.onError((error, c) => c.json({ code: error instanceof ApiError ? error.extra.code : 'error' }, error instanceof ApiError ? error.status : 500))
  app.use('/wallet', requireWalletAvailable)
  app.use('/wallet/*', requireWalletAvailable)
  app.all('*', (c) => c.text('allowed'))
  for (const [method, path] of [
    ['GET', '/wallet'],
    ['POST', '/wallet'],
    ['GET', '/wallet/balance?refresh=true'],
    ['POST', '/wallet/payouts'],
    ['POST', '/wallet/billing/checkout'],
    ['GET', '/wallet/billing/cancel'],
  ]) {
    const response = await app.request(path, { method })
    assert.equal(response.status, 503, `${method} ${path}`)
  }
  assert.equal((await app.request('/wallet/billing/cancel', { method: 'POST' })).status, 200)
  assert.equal((await app.request('/provider-accounts', { method: 'POST' })).status, 200)
  assert.equal((await app.request('/payments', { method: 'POST' })).status, 200)
})
