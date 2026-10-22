import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { request } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const openssl = (...args) => execFileSync('openssl', args, { stdio: 'ignore' })
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
const close = (server) => new Promise((resolve) => server.close(resolve))

test('mTLS ingress rejects missing/wrong clients and signs an authorized forward', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'suypay-mtls-'))
  let upstream
  let ingress
  try {
    const file = (name) => join(dir, name)
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', file('ca.key'), '-out', file('ca.crt'), '-days', '1', '-subj', '/CN=Webhook Test CA')
    openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', file('server.key'), '-out', file('server.csr'), '-subj', '/CN=localhost')
    openssl('x509', '-req', '-in', file('server.csr'), '-CA', file('ca.crt'), '-CAkey', file('ca.key'), '-CAcreateserial', '-out', file('server.crt'), '-days', '1')
    openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', file('client.key'), '-out', file('client.csr'), '-subj', '/CN=authorized')
    openssl('x509', '-req', '-in', file('client.csr'), '-CA', file('ca.crt'), '-CAkey', file('ca.key'), '-CAcreateserial', '-out', file('client.crt'), '-days', '1')
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', file('rogue.key'), '-out', file('rogue.crt'), '-days', '1', '-subj', '/CN=rogue')

    const secret = 'a'.repeat(64)
    const seen = []
    upstream = createServer(async (req, res) => {
      const parts = []
      for await (const part of req) parts.push(part)
      const body = Buffer.concat(parts)
      seen.push({ url: req.url, body: body.toString(), headers: req.headers })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"received":true}')
    })
    const upstreamPort = await listen(upstream)
    const probe = createServer()
    const ingressPort = await listen(probe)
    await close(probe)
    ingress = spawn(process.execPath, ['scripts/webhook-mtls-ingress.mjs'], {
      cwd: new URL('..', import.meta.url),
      env: { ...process.env, WEBHOOK_PROVIDER: 'inter', WEBHOOK_UPSTREAM_URL: `http://127.0.0.1:${upstreamPort}/api`, WEBHOOK_INGRESS_SECRET: secret,
        TLS_CERT_FILE: file('server.crt'), TLS_KEY_FILE: file('server.key'), WEBHOOK_CLIENT_CA_FILE: file('ca.crt'), PORT: String(ingressPort) },
      stdio: 'ignore',
    })
    const send = (cert, key) => new Promise((resolve) => {
      const req = request({ host: '127.0.0.1', servername: 'localhost', port: ingressPort, path: '/webhooks/inter/pa_abc?token=private', method: 'POST',
        ca: readFileSync(file('ca.crt')), cert: cert && readFileSync(file(cert)), key: key && readFileSync(file(key)),
        headers: { 'content-type': 'application/json' } }, (res) => {
        res.resume(); res.on('end', () => resolve({ status: res.statusCode }))
      })
      req.on('error', (error) => resolve({ error: error.code }))
      req.end('{"pix":[]}')
    })
    let ready = false
    for (let i = 0; i < 40; i++) {
      if (ingress.exitCode !== null) throw new Error('ingress exited before listening')
      const result = await send()
      if (result.error !== 'ECONNREFUSED') { ready = true; break }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    assert.ok(ready)
    assert.ok((await send()).error, 'client without certificate must fail TLS')
    assert.ok((await send('rogue.crt', 'rogue.key')).error, 'client signed by another CA must fail TLS')
    assert.equal((await send('client.crt', 'client.key')).status, 200)
    assert.equal(seen.length, 1)
    assert.equal(seen[0].url, '/api/webhooks/inter/pa_abc?token=private')
    const timestamp = seen[0].headers['x-suypay-ingress-time']
    assert.ok(Math.abs(Date.now() - Number(timestamp)) < 60_000)
    assert.equal(seen[0].headers['x-suypay-ingress-signature'], createHmac('sha256', secret)
      .update(`${timestamp}\n${seen[0].url}\n${seen[0].body}`).digest('hex'))
  } finally {
    ingress?.kill()
    if (upstream) await close(upstream)
    rmSync(dir, { recursive: true, force: true })
  }
})
