import assert from 'node:assert/strict'
import test from 'node:test'
import { env } from '../server/env.js'
import { walletBaasReadiness } from '../server/services/wallet-baas.js'

const keys = [
  'BILLING_ASAAS_API_KEY',
  'BILLING_ASAAS_ACCOUNT_EMAIL',
  'BILLING_ASAAS_WEBHOOK_TOKEN',
  'BILLING_ASAAS_ENVIRONMENT',
  'WALLET_ASAAS_API_KEY',
  'WALLET_ASAAS_ACCOUNT_EMAIL',
  'WALLET_ASAAS_WEBHOOK_TOKEN',
  'WALLET_ASAAS_ENVIRONMENT',
  'WALLET_ASAAS_BAAS_ENABLED',
  'WALLET_ASAAS_OPERATION_READY',
  'WALLET_ASAAS_DISCLOSURE_URL',
  'WALLET_ASAAS_SEAL_URL',
  'WALLET_BILLING_ASAAS_USE_PLATFORM_ACCOUNT',
  'WALLET_BILLING_ASAAS_API_KEY',
  'WALLET_BILLING_ASAAS_ACCOUNT_EMAIL',
  'WALLET_BILLING_ASAAS_WEBHOOK_TOKEN',
  'WALLET_BILLING_ASAAS_ENVIRONMENT',
] as const

function replaceEnvironment(values: Partial<Record<typeof keys[number], string>>) {
  const previous = new Map(keys.map((key) => [key, process.env[key]]))
  for (const key of keys) delete process.env[key]
  Object.assign(process.env, values)
  return () => {
    for (const key of keys) {
      const value = previous.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

const walletConfig = {
  WALLET_ASAAS_API_KEY: 'wallet-key',
  WALLET_ASAAS_ACCOUNT_EMAIL: 'wallet@example.test',
  WALLET_ASAAS_WEBHOOK_TOKEN: 'w'.repeat(32),
  WALLET_ASAAS_BAAS_ENABLED: 'true',
  WALLET_ASAAS_OPERATION_READY: 'true',
}

test('live Carteira requires both the reviewed disclosure and a personalized Asaas seal', () => {
  const restore = replaceEnvironment({
    ...walletConfig,
    WALLET_ASAAS_ENVIRONMENT: 'production',
    WALLET_ASAAS_DISCLOSURE_URL: 'https://example.test/carteira',
  })
  try {
    for (const seal of [
      '',
      'https://baas.asaas.com/selos/oficial.svg',
      'https://baas.asaas.com/selos/oficial.svg?id=XXXX',
      'https://baas.asaas.com.example.test/selos/oficial.svg?id=123',
      'http://baas.asaas.com/selos/oficial.svg?id=123',
    ]) {
      process.env.WALLET_ASAAS_SEAL_URL = seal
      assert.equal(walletBaasReadiness('live').ready, false)
      assert.equal(walletBaasReadiness('live').seal_url, null)
    }
    const officialShape = 'https://baas.asaas.com/selos/oficial.svg?id=123'
    process.env.WALLET_ASAAS_SEAL_URL = officialShape
    assert.equal(walletBaasReadiness('live').ready, true)
    assert.equal(walletBaasReadiness('live').seal_url, officialShape)
    delete process.env.WALLET_ASAAS_DISCLOSURE_URL
    assert.equal(walletBaasReadiness('live').ready, false)
  } finally {
    restore()
  }
})

test('sandbox Carteira remains available for testing without production disclosures', () => {
  const restore = replaceEnvironment({ ...walletConfig, WALLET_ASAAS_ENVIRONMENT: 'sandbox' })
  try {
    assert.equal(walletBaasReadiness('test').ready, true)
    assert.equal(walletBaasReadiness('live').ready, false)
  } finally {
    restore()
  }
})

test('Carteira billing can explicitly use the verified platform billing account with its own webhook token', () => {
  const restore = replaceEnvironment({
    BILLING_ASAAS_API_KEY: 'platform-key',
    BILLING_ASAAS_ACCOUNT_EMAIL: 'finance@example.test',
    BILLING_ASAAS_WEBHOOK_TOKEN: 'p'.repeat(32),
    BILLING_ASAAS_ENVIRONMENT: 'production',
    WALLET_BILLING_ASAAS_USE_PLATFORM_ACCOUNT: 'true',
    WALLET_BILLING_ASAAS_WEBHOOK_TOKEN: 'w'.repeat(32),
  })
  try {
    assert.deepEqual(env.WALLET_BILLING_ASAAS, {
      apiKey: 'platform-key',
      webhookToken: 'w'.repeat(32),
      expectedEmail: 'finance@example.test',
      environment: 'production',
    })
  } finally {
    restore()
  }
})

test('shared Carteira billing remains unavailable without its own webhook token', () => {
  const restore = replaceEnvironment({
    BILLING_ASAAS_API_KEY: 'platform-key',
    BILLING_ASAAS_ACCOUNT_EMAIL: 'finance@example.test',
    BILLING_ASAAS_WEBHOOK_TOKEN: 'p'.repeat(32),
    WALLET_BILLING_ASAAS_USE_PLATFORM_ACCOUNT: 'true',
  })
  try {
    assert.equal(env.WALLET_BILLING_ASAAS, null)
  } finally {
    restore()
  }
})
