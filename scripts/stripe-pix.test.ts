import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stripe } from '../server/providers/stripe.js'

test('Stripe Pix works when the QR expiration is omitted', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ id: 'pi_test', status: 'requires_action',
      next_action: { pix_display_qr_code: { data: '000201...' } } }), { status: 200 })
    const payment = await stripe.retrieve({ environment: 'sandbox', credentials: { secret_key: 'sk_test_example' } }, 'pi_test')
    assert.deepEqual(payment.nextAction, { type: 'pix_qr', qr_code: '000201...', qr_code_base64: null, expires_at: null })
  } finally { globalThis.fetch = original }
})

test('Stripe Pix uses its hosted instructions when the QR text is absent', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ id: 'pi_test', status: 'requires_action',
      next_action: { pix_display_qr_code: { hosted_instructions_url: 'https://pay.stripe.com/example' } } }), { status: 200 })
    const payment = await stripe.retrieve({ environment: 'sandbox', credentials: { secret_key: 'sk_test_example' } }, 'pi_test')
    assert.deepEqual(payment.nextAction, { type: 'redirect', url: 'https://pay.stripe.com/example' })
  } finally { globalThis.fetch = original }
})

test('Stripe Pix rejects an incomplete action before showing an unpayable charge', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ id: 'pi_test', status: 'requires_action',
      next_action: { pix_display_qr_code: {} } }), { status: 200 })
    await assert.rejects(() => stripe.retrieve({ environment: 'sandbox', credentials: { secret_key: 'sk_test_example' } }, 'pi_test'),
      { code: 'provider_unavailable' })
  } finally { globalThis.fetch = original }
})
