// @ts-nocheck -- Mocks Node's overloaded https.request to exercise the adapter without Inter credentials.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { syncBuiltinESMExports } from 'node:module'
import { test } from 'node:test'

test('Inter webhook uses scoped OAuth and the Pix v2 PUT/GET contracts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'inter-webhook-'))
  const original = https.request
  const calls: any[] = []
  let registered = ''
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'client.key'), '-out', join(dir, 'client.crt'), '-days', '1', '-subj', '/CN=inter-test'], { stdio: 'ignore' })
    https.request = ((options: any, callback: any) => {
      const req = new EventEmitter() as any
      req.end = (body?: string) => {
        calls.push({ options, body })
        let statusCode = 200
        let result: any = null
        if (options.path === '/oauth/v2/token') result = { access_token: 'webhook-token', expires_in: 3600 }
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
    const { configureInterWebhook, readInterWebhook } = await import('../server/providers/inter.js')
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
  } finally {
    https.request = original
    syncBuiltinESMExports()
    rmSync(dir, { recursive: true, force: true })
  }
})
