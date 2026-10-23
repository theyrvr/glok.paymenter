import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mtlsWebhookBase, verifyWebhookIngress, webhookIngressSignature, webhookMode } from '../server/lib/webhook-ingress.js'

test('forwarded webhook signature binds time, route, query and original body', () => {
  const secret = 'b'.repeat(64)
  const now = Date.now()
  const timestamp = String(now)
  const path = '/api/webhooks/inter/pa_abc?token=private'
  const body = '{"pix":[]}'
  const signature = webhookIngressSignature(secret, timestamp, path, body)
  assert.equal(verifyWebhookIngress(secret, timestamp, signature, path, body, now), true)
  assert.equal(verifyWebhookIngress(secret, timestamp, signature, path, '{"pix":[1]}', now), false)
  assert.equal(verifyWebhookIngress(secret, timestamp, signature, path.replace('pa_abc', 'pa_other'), body, now), false)
  assert.equal(verifyWebhookIngress(secret, timestamp, signature, path.replace('private', 'other'), body, now), false)
  assert.equal(verifyWebhookIngress(secret, String(now - 301_000), signature, path, body, now), false)
  assert.equal(verifyWebhookIngress(secret, timestamp, undefined, path, body, now), false)
})

test('mTLS address is scoped to a configured gateway in production', () => {
  const old = process.env.WEBHOOK_MTLS_URL_INTER
  try {
    process.env.WEBHOOK_MTLS_URL_INTER = 'https://hooks-inter.example/'
    assert.equal(mtlsWebhookBase('inter', 'production'), 'https://hooks-inter.example')
    assert.equal(mtlsWebhookBase('inter', 'sandbox'), null)
    assert.equal(mtlsWebhookBase('efi', 'production'), null)
    process.env.WEBHOOK_MTLS_URL_INTER = 'http://hooks-inter.example'
    assert.throws(() => mtlsWebhookBase('inter', 'production'))
  } finally {
    if (old === undefined) delete process.env.WEBHOOK_MTLS_URL_INTER
    else process.env.WEBHOOK_MTLS_URL_INTER = old
  }
})

test('Inter production uses bank queries unless a verified webhook receiver is complete', () => {
  const oldUrl = process.env.WEBHOOK_MTLS_URL_INTER
  const oldSecret = process.env.WEBHOOK_INGRESS_SECRET
  try {
    delete process.env.WEBHOOK_MTLS_URL_INTER
    delete process.env.WEBHOOK_INGRESS_SECRET
    assert.equal(webhookMode('inter', 'production'), 'polling')
    assert.equal(webhookMode('inter', 'sandbox'), 'push')
    assert.equal(webhookMode('stripe', 'production'), 'push')
    process.env.WEBHOOK_MTLS_URL_INTER = 'https://hooks.example'
    assert.equal(webhookMode('inter', 'production'), 'polling')
    process.env.WEBHOOK_INGRESS_SECRET = 'too-short'
    assert.equal(webhookMode('inter', 'production'), 'polling')
    process.env.WEBHOOK_INGRESS_SECRET = 'x'.repeat(32)
    assert.equal(webhookMode('inter', 'production'), 'push')
  } finally {
    if (oldUrl === undefined) delete process.env.WEBHOOK_MTLS_URL_INTER
    else process.env.WEBHOOK_MTLS_URL_INTER = oldUrl
    if (oldSecret === undefined) delete process.env.WEBHOOK_INGRESS_SECRET
    else process.env.WEBHOOK_INGRESS_SECRET = oldSecret
  }
})
