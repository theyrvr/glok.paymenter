// @ts-nocheck -- Mocks Node's overloaded https.request to exercise the Efí Pix adapter without credentials.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import { test } from 'node:test'

test('Efí CobV creates, retrieves, cancels, refunds, and resolves webhook identifiers separately from Cob', async () => {
  const original = https.request
  const calls: any[] = []
  const reference = 'pay_cobv_test'
  const txid = createHash('sha256').update(reference).digest('hex').slice(0, 32)
  const immediateReference = 'pay_cob_test'
  const immediateTxid = createHash('sha256').update(immediateReference).digest('hex').slice(0, 32)
  let failCobvPutOnce = true
  const charge = { txid, status: 'ATIVA', pixCopiaECola: '000201...COBV', calendario: { dataDeVencimento: '2026-11-10', validadeAposVencimento: 0 },
    loc: { id: 123 }, pix: [{ endToEndId: 'E2E123', horario: '2026-11-01T12:00:00Z' }] }
  const immediateCharge = { txid: immediateTxid, status: 'ATIVA', pixCopiaECola: '000201...COB' }
  try {
    https.request = ((options: any, callback: any) => {
      const req = new EventEmitter() as any
      let payload = ''
      req.write = (chunk: string) => { payload += chunk }
      req.end = (chunk?: string) => {
        if (chunk) payload += chunk
        calls.push({ options, payload })
        let statusCode = 200
        let result: any = null
        if (options.path === '/oauth/token') result = { access_token: 'efi-pix-token', expires_in: 3600 }
        else if (options.path === `/v2/cobv/${txid}` && options.method === 'PUT' && failCobvPutOnce) { statusCode = 503; failCobvPutOnce = false }
        else if (options.path === `/v2/cobv/${txid}`) result = charge
        else if (options.path === `/v2/cob/${immediateTxid}`) result = immediateCharge
        else if (options.path === '/v2/loc/123/qrcode') result = { qrcode: charge.pixCopiaECola, imagemQrcode: 'data:image/png;base64,cG5n' }
        else if (options.path === `/v2/cob/${txid}`) statusCode = 404
        else if (options.path.startsWith('/v2/pix/E2E123/devolucao/')) result = { status: 'DEVOLVIDO' }
        else statusCode = 404
        queueMicrotask(() => {
          const res = new EventEmitter() as any
          res.statusCode = statusCode
          callback(res)
          if (result) res.emit('data', Buffer.from(JSON.stringify(result)))
          res.emit('end')
        })
      }
      return req
    }) as any
    syncBuiltinESMExports()
    const { efi } = await import('../server/providers/efi.js')
    const ctx = { environment: 'sandbox', credentials: { client_id: 'efi-cobv-test', client_secret: 'secret', certificate: Buffer.from('test-p12').toString('base64'), pix_key: 'pix-key' } }
    const created = await efi.create(ctx, { reference, method: 'pix', amount: 499, currency: 'BRL', customer: { name: 'Maria Silva' }, pix_due_date: '2026-11-10', notificationUrl: 'https://example.test/hook', idempotencyKey: 'idem', returnUrl: 'https://example.test/pay' })
    assert.equal(created.providerPaymentId, `pixv:${txid}`)
    assert.equal(created.nextAction.due_date, '2026-11-10')
    assert.ok(calls.some((call) => call.options.path === `/v2/cobv/${txid}` && call.options.method === 'PUT' && JSON.parse(call.payload).calendario.validadeAposVencimento === 0))
    assert.ok(calls.some((call) => call.options.path === `/v2/cobv/${txid}` && call.options.method === 'GET'))
    const immediate = await efi.create(ctx, { reference: immediateReference, method: 'pix', amount: 499, currency: 'BRL', customer: { name: 'Maria Silva' }, notificationUrl: 'https://example.test/hook', idempotencyKey: 'idem-immediate', returnUrl: 'https://example.test/pay' })
    assert.equal(immediate.providerPaymentId, `pix:${immediateTxid}`)
    assert.ok(calls.some((call) => call.options.path === `/v2/cob/${immediateTxid}` && call.options.method === 'PUT'))
    assert.equal((await efi.retrieve(ctx, created.providerPaymentId)).providerPaymentId, `pixv:${txid}`)
    const event = await efi.parseWebhook(ctx, { headers: {}, body: JSON.stringify({ pix: [{ txid }] }), query: {}, webhookSecret: 'unused' })
    assert.equal(event.providerPaymentId, `pixv:${txid}`)
    await efi.cancel(ctx, created.providerPaymentId, 'pix')
    assert.ok(calls.some((call) => call.options.path === `/v2/cobv/${txid}` && call.options.method === 'PATCH'))
    const refund = await efi.refund(ctx, created.providerPaymentId, 499, 'pix')
    assert.equal(refund.status, 'succeeded')
  } finally {
    https.request = original
    syncBuiltinESMExports()
  }
})
