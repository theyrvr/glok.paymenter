// @ts-nocheck -- Mocks Node's overloaded https.request to exercise the adapter without Inter credentials.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { syncBuiltinESMExports } from 'node:module'
import { test } from 'node:test'

test('Inter webhook uses scoped OAuth and expired Pix is not offered for payment', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'inter-webhook-'))
  const original = https.request
  const calls: any[] = []
  let registered = ''
  let charge: any = null
  let dueCharge: any = null
  const dueReference = 'inter-cobv-create-test'
  const dueTxid = createHash('sha256').update(dueReference).digest('hex').slice(0, 32)
  let failDuePutOnce = true
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'client.key'), '-out', join(dir, 'client.crt'), '-days', '1', '-subj', '/CN=inter-test'], { stdio: 'ignore' })
    https.request = ((options: any, callback: any) => {
      const req = new EventEmitter() as any
      req.end = (body?: string) => {
        calls.push({ options, body })
        let statusCode = 200
        let result: any = null
        if (options.path === '/oauth/v2/token') result = { access_token: 'webhook-token', expires_in: 3600 }
        else if (options.path.startsWith('/pix/v2/cobv/')) {
          if (options.path === `/pix/v2/cobv/${dueCharge?.txid}` && options.method === 'PUT' && failDuePutOnce) { statusCode = 503; failDuePutOnce = false }
          else result = options.path === `/pix/v2/cobv/${dueCharge?.txid}` ? dueCharge : null
        }
        else if (options.path.startsWith('/pix/v2/cob/')) {
          if (options.path === `/pix/v2/cob/${charge?.txid}`) result = charge
          else statusCode = 404
        }
        else if (options.method === 'PUT') { registered = JSON.parse(body).webhookUrl; statusCode = 204 }
        else if (options.method === 'GET' && registered) result = { webhookUrl: registered }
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
    const { configureInterWebhook, readInterWebhook, inter } = await import('../server/providers/inter.js')
    const ctx = { environment: 'sandbox', credentials: { client_id: 'id', client_secret: 'secret', certificate: readFileSync(join(dir, 'client.crt'), 'utf8'), private_key: readFileSync(join(dir, 'client.key'), 'utf8'), pix_key: '+5511999999999', account: '123-4' } }
    assert.equal(await readInterWebhook(ctx), null)
    const url = 'https://hooks.example/webhooks/inter/pa_abc?token=private'
    await configureInterWebhook(ctx, url)
    assert.equal(await readInterWebhook(ctx), url)
    assert.equal(calls.filter((c) => c.options.path === '/oauth/v2/token').length, 1)
    assert.equal(new URLSearchParams(calls[0].body).get('scope'), 'webhook.read webhook.write')
    assert.deepEqual(calls.filter((c) => c.options.path.startsWith('/pix/v2/webhook/')).map((c) => c.options.method), ['GET', 'PUT', 'GET', 'GET'])
    assert.ok(calls.every((c) => c.options.hostname === 'cdpj-sandbox.partners.uatinter.co'))
    assert.ok(calls.filter((c) => c.options.method !== 'POST').every((c) => c.options.headers.Authorization === 'Bearer webhook-token'))
    assert.ok(calls.filter((c) => c.options.method !== 'POST').every((c) => c.options.headers['x-conta-corrente'] === '1234'))
    assert.ok(calls.some((c) => c.options.path === '/pix/v2/webhook/%2B5511999999999' && c.options.method === 'PUT' && JSON.parse(c.body).webhookUrl === url))
    charge = { txid: 'A'.repeat(32), status: 'ATIVA', pixCopiaECola: '000201...',
      calendario: { criacao: new Date(Date.now() - 2 * 3600_000).toISOString(), expiracao: 3600 } }
    const expired = await inter.retrieve(ctx, charge.txid)
    assert.equal(expired.status, 'canceled')
    assert.deepEqual(expired.nextAction, { type: 'none' })
    charge.status = 'CONCLUIDA'
    assert.equal((await inter.retrieve(ctx, charge.txid)).status, 'succeeded')
    dueCharge = { txid: dueTxid, status: 'ATIVA', pixCopiaECola: '000201...COBV', calendario: { dataDeVencimento: '2026-11-10', validadeAposVencimento: 0 } }
    const created = await inter.create(ctx, { reference: dueReference, method: 'pix', amount: 499, currency: 'BRL', customer: { name: 'Maria Silva' }, pix_due_date: '2026-11-10', notificationUrl: url, idempotencyKey: 'inter-cobv-test', returnUrl: url })
    assert.equal(created.providerPaymentId, `cobv:${dueTxid}`)
    assert.equal(calls.filter((c) => c.options.path === `/pix/v2/cobv/${dueTxid}` && c.options.method === 'PUT').length, 1)
    assert.ok(calls.some((c) => c.options.path === `/pix/v2/cobv/${dueTxid}` && c.options.method === 'GET'))
    const due = await inter.retrieve(ctx, `cobv:${dueCharge.txid}`)
    assert.equal(due.providerPaymentId, `cobv:${dueCharge.txid}`)
    assert.equal(due.nextAction.due_date, '2026-11-10')
    const event = await inter.parseWebhook(ctx, { headers: {}, body: JSON.stringify({ pix: [{ txid: dueCharge.txid }] }), query: {}, webhookSecret: 'unused' })
    assert.equal(event.providerPaymentId, `cobv:${dueCharge.txid}`)
    assert.ok(calls.some((c) => c.options.path === '/oauth/v2/token' && new URLSearchParams(c.body).get('scope') === 'cobv.write cobv.read'))
    await inter.cancel(ctx, `cobv:${dueCharge.txid}`, 'pix')
    assert.ok(calls.some((c) => c.options.path === `/pix/v2/cobv/${dueCharge.txid}` && c.options.method === 'PATCH'))
  } finally {
    https.request = original
    syncBuiltinESMExports()
    rmSync(dir, { recursive: true, force: true })
  }
})
