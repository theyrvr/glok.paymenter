import assert from 'node:assert/strict'
import test from 'node:test'
import { env } from '../server/env.js'

const keys = [
  'BILLING_ASAAS_API_KEY',
  'BILLING_ASAAS_ACCOUNT_EMAIL',
  'BILLING_ASAAS_WEBHOOK_TOKEN',
  'BILLING_ASAAS_ENVIRONMENT',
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
