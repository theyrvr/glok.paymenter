import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PLATFORM_CHECKOUT_PAUSED } from '../server/services/payment-availability.js'
import { walletBaasReadiness } from '../server/services/wallet-baas.js'

test('platform checkout and wallet BaaS remain unavailable even when configured', () => {
  const values: Record<string, string> = {
    WALLET_ASAAS_API_KEY: 'test-only-key',
    WALLET_ASAAS_WEBHOOK_TOKEN: 'x'.repeat(32),
    WALLET_ASAAS_ACCOUNT_EMAIL: 'test@example.invalid',
    WALLET_ASAAS_ENVIRONMENT: 'sandbox',
    WALLET_ASAAS_BAAS_ENABLED: 'true',
    WALLET_ASAAS_OPERATION_READY: 'true',
  }
  const before = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]))
  try {
    Object.assign(process.env, values)
    assert.equal(PLATFORM_CHECKOUT_PAUSED, true)
    const readiness = walletBaasReadiness('test')
    assert.equal(readiness.ready, false)
    assert.match(readiness.reasons.join(' '), /temporariamente indisponível/)
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
