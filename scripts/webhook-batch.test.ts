import assert from 'node:assert/strict'
import { test } from 'node:test'
import { processWebhookMessages, splitPixWebhookBody } from '../server/services/webhook-batch.js'

test('Efí and Inter Pix notifications retain every receipt and the surrounding fields', () => {
  const raw = JSON.stringify({ pix: [{ txid: 'one', value: '1.00' }, { txid: 'two', value: '2.00' }], other: { nested: true } })
  for (const provider of ['efi', 'inter']) {
    const messages = splitPixWebhookBody(provider, raw).map((message) => JSON.parse(message))
    assert.deepEqual(messages, [
      { pix: [{ txid: 'one', value: '1.00' }], other: { nested: true } },
      { pix: [{ txid: 'two', value: '2.00' }], other: { nested: true } },
    ])
  }
})

test('other providers, registration probes and malformed messages keep their exact original body', () => {
  const samples = ['not json', '', 'null', '[]', '{ "pix": [] }', '{ "pix": [{"txid":"only"}] }', '{ "notification": "probe" }']
  for (const provider of ['efi', 'inter']) for (const raw of samples) assert.deepEqual(splitPixWebhookBody(provider, raw), [raw])
  const signed = '{ "pix": [{"txid":"one"}, {"txid":"two"}] }'
  assert.deepEqual(splitPixWebhookBody('stripe', signed), [signed])
})

test('processes every message and preserves ignored and unmatched outcomes', async () => {
  const seen: string[] = []
  const raw = JSON.stringify({ pix: [{ txid: 'one' }, { txid: 'two' }, { txid: 'three' }] })
  const result = await processWebhookMessages('efi', raw, async (message) => {
    const txid = JSON.parse(message).pix[0].txid
    seen.push(txid)
    return txid === 'one' ? 'ignored' : txid === 'two' ? 'unmatched' : 'processed'
  })
  assert.deepEqual(seen, ['one', 'two', 'three'])
  assert.deepEqual(result, { processed: true, unmatched: true })
  assert.deepEqual(await processWebhookMessages('inter', '{}', async () => 'ignored'), { processed: false, unmatched: false })
})

test('a failed message prevents successful acknowledgement', async () => {
  const seen: string[] = []
  const raw = JSON.stringify({ pix: [{ txid: 'one' }, { txid: 'two' }, { txid: 'three' }] })
  await assert.rejects(processWebhookMessages('inter', raw, async (message) => {
    const txid = JSON.parse(message).pix[0].txid
    seen.push(txid)
    if (txid === 'two') throw new Error('provider unavailable')
    return 'processed'
  }), /provider unavailable/)
  assert.deepEqual(seen, ['one', 'two'])
})
