// @ts-nocheck -- Node's experimental module mock replaces the database and providers with local fakes.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mock, test } from 'node:test'

// If a mock is missing, attempts to connect still cannot reach any real service.
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test'
process.env.REDIS_URL = 'redis://127.0.0.1:1'
process.env.WEBHOOK_MTLS_URL_EFI_SANDBOX = 'https://hooks.example'
process.env.WEBHOOK_INGRESS_SECRET_EFI_SANDBOX = 'x'.repeat(32)

const imported = (path: string) => new URL(path, import.meta.url).href
const account = { id: 'pa_test', org_id: 'org_test', provider: 'efi', environment: 'sandbox' }
const messages: string[] = []
const updated: string[] = []
let failTxid = ''
const redis = { set: async () => 'OK' }
const sql = async (strings: TemplateStringsArray, ...values: any[]) => {
  const query = strings.join('?')
  if (query.includes('from provider_accounts')) return values[0] === account.id && values[1] === account.provider ? [account] : []
  if (query.includes('from payments')) return values[1] === 'unknown' ? [] : [{ id: values[1], org_id: account.org_id }]
  throw new Error('Unexpected test query')
}
class ProviderError extends Error { status?: number }

mock.module(imported('../server/lib/db.ts'), { namedExports: { sql } })
mock.module(imported('../server/lib/redis.ts'), { namedExports: { redis: () => redis } })
mock.module(imported('../server/lib/secrets.ts'), { namedExports: {
  tokenOf: () => 'account-token', secretOf: () => '', endpointSecret: { seal: () => '' },
} })
mock.module(imported('../server/providers/index.ts'), { namedExports: {
  ProviderError, logLine: () => 'provider error', getProvider: () => ({ parseWebhook: async (_ctx: any, wh: any) => {
    messages.push(wh.body)
    const txid = JSON.parse(wh.body).pix?.[0]?.txid
    if (txid && txid === failTxid) throw new Error('test provider unavailable')
    return txid ? { providerPaymentId: txid, status: 'succeeded' } : null
  } }),
} })
mock.module(imported('../server/services/events.ts'), { namedExports: { deliver: async () => {}, emit: async () => {}, EVENT_TYPES: [] } })
mock.module(imported('../server/services/disputes.ts'), { namedExports: { upsertDispute: async () => {} } })
mock.module(imported('../server/services/payments.ts'), { namedExports: {
  contextFor: () => ({}), applyProviderUpdate: async (payment: any) => { updated.push(payment.id) },
} })
mock.module(imported('../server/services/subscriptions.ts'), { namedExports: { applyAuthorizationUpdate: async () => {}, recordRecurringCharge: async () => {} } })
mock.module(imported('../server/services/payouts.ts'), { namedExports: { applyPayoutEvent: async () => {} } })
mock.module(imported('../server/services/subaccounts.ts'), { namedExports: { applySubaccountEvent: async () => {} } })

const { inbound } = await import('../server/routes/webhooks.js')

test('signed Efí batch validates the original body and updates every payment', async () => {
  const path = '/efi/pa_test/pix?token=account-token&ignorar='
  const raw = '{ "pix": [{"txid":"one"}, {"txid":"two"}] }'
  const timestamp = String(Date.now())
  const signature = createHmac('sha256', process.env.WEBHOOK_INGRESS_SECRET_EFI_SANDBOX!)
    .update(`${timestamp}\n${path}\n${raw}`).digest('hex')
  const request = (signature: string) => new Request(`https://api.example${path}`, { method: 'POST', body: raw,
    headers: { 'content-type': 'application/json', 'x-suypay-ingress-time': timestamp, 'x-suypay-ingress-signature': signature } })
  assert.equal((await inbound.fetch(request('0'.repeat(64)))).status, 401)
  assert.equal(messages.length, 0)
  const response = await inbound.fetch(request(signature))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { received: true })
  assert.deepEqual(messages.map((value) => JSON.parse(value).pix[0].txid), ['one', 'two'])
  assert.deepEqual(updated, ['one', 'two'])
})

test('Inter sandbox processes later messages even when a Pix is not a SuyPay payment', async () => {
  messages.length = 0; updated.length = 0
  account.provider = 'inter'
  const raw = '{ "pix": [{"txid":"unknown"}, {"txid":"known"}] }'
  const response = await inbound.fetch(new Request('https://api.example/inter/pa_test?token=account-token', { method: 'POST', body: raw }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { received: true, matched: false })
  assert.deepEqual(messages.map((value) => JSON.parse(value).pix[0].txid), ['unknown', 'known'])
  assert.deepEqual(updated, ['known'])
})

test('an adapter failure is not acknowledged as a successful batch', async () => {
  messages.length = 0; updated.length = 0; failTxid = 'two'
  try {
    const raw = '{ "pix": [{"txid":"one"}, {"txid":"two"}] }'
    const response = await inbound.fetch(new Request('https://api.example/inter/pa_test?token=account-token', { method: 'POST', body: raw }))
    assert.equal(response.status, 500)
    assert.deepEqual(updated, ['one'])
  } finally { failTxid = '' }
})
