import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ProviderTokenCache } from '../server/providers/token-cache.js'

test('concurrent token requests share one call and never extend short expiry', async () => {
  let now = 0
  let calls = 0
  const cache = new ProviderTokenCache(10, () => now)
  const load = async () => ({ value: `token-${++calls}`, expiresIn: 10 })
  assert.deepEqual(await Promise.all([cache.get('account', load), cache.get('account', load)]), ['token-1', 'token-1'])
  now = 8999
  assert.equal(await cache.get('account', load), 'token-1')
  now = 9000
  assert.equal(await cache.get('account', load), 'token-2')
})

test('failed requests can retry, account keys are isolated and entries are bounded', async () => {
  const cache = new ProviderTokenCache(1)
  let calls = 0
  await assert.rejects(cache.get('a', async () => { throw new Error('unavailable') }))
  const load = async () => ({ value: `token-${++calls}`, expiresIn: 60 })
  assert.equal(await cache.get('a', load), 'token-1')
  assert.equal(await cache.get('b', load), 'token-2')
  assert.equal(await cache.get('a', load), 'token-3')
})
