import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allowedTokenOrigin } from './origin.js'

test('token origin works directly and behind a TLS-terminating tunnel without trusting headers', () => {
  assert.equal(allowedTokenOrigin('https://vault.sarah.rest/v1/tokens', 'https://vault.sarah.rest'), true)
  assert.equal(allowedTokenOrigin('http://vault.sarah.rest/v1/tokens', 'https://vault.sarah.rest'), false)
  assert.equal(allowedTokenOrigin('http://vault.sarah.rest/v1/tokens', 'https://vault.sarah.rest', 'https://vault.sarah.rest'), true)
  assert.equal(allowedTokenOrigin('http://vault.sarah.rest/v1/tokens', 'https://evil.invalid', 'https://vault.sarah.rest'), false)
  assert.equal(allowedTokenOrigin('http://localhost:8788/v1/tokens', 'http://localhost:8788'), true)
  assert.equal(allowedTokenOrigin('http://localhost:8788/v1/tokens', 'http://localhost:8788', 'invalid'), false)
  assert.equal(allowedTokenOrigin('http://localhost:8788/v1/tokens', undefined), true)
})
