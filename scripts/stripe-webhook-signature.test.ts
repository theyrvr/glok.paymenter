import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { test } from 'node:test'
import { stripe } from '../server/providers/stripe.js'

test('Stripe accepts any valid v1 during rotation and rejects invalid timestamps or signatures', async () => {
  const body = '{"data":{}}'
  const secret = 'test-webhook-secret'
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')
  const ctx = { environment: 'sandbox' as const, credentials: { webhook_secret: secret } }
  const message = (header: string) => ({ body, headers: { 'stripe-signature': header }, query: {}, webhookSecret: '' })
  assert.equal(await stripe.parseWebhook(ctx, message(`t=${timestamp},v1=${signature},v1=${'0'.repeat(64)},extra=ignored`)), null)
  assert.equal(await stripe.parseWebhook(ctx, message(`t=${timestamp},v1=${'0'.repeat(64)},v1=${signature}`)), null)
  await assert.rejects(stripe.parseWebhook(ctx, message(`t=abc,v1=${signature}`)))
  await assert.rejects(stripe.parseWebhook(ctx, message(`t=${timestamp},v1=${'0'.repeat(64)}`)))
  await assert.rejects(stripe.parseWebhook(ctx, message(`t=${timestamp},t=${timestamp},v1=${signature}`)))
})
