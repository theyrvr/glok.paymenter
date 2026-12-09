#!/usr/bin/env node
// Run one instance per gateway/CA. TLS terminates here; the API only accepts a signed forward.
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'

const provider = process.env.WEBHOOK_PROVIDER
const upstream = process.env.WEBHOOK_UPSTREAM_URL
const secret = process.env.WEBHOOK_INGRESS_SECRET
const port = Number(process.env.PORT ?? 8443)
const bindHost = process.env.WEBHOOK_BIND_HOST || '0.0.0.0'
if (!provider || !['inter', 'efi'].includes(provider) || !upstream || !secret || secret.length < 32 || !Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('Set WEBHOOK_PROVIDER, WEBHOOK_UPSTREAM_URL, WEBHOOK_INGRESS_SECRET (32+ chars), and a valid PORT')
const targetBase = new URL(upstream)
if (targetBase.protocol !== 'https:' && !(targetBase.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(targetBase.hostname)))
  throw new Error('WEBHOOK_UPSTREAM_URL must use HTTPS (HTTP is allowed only for localhost)')
const tls = {
  cert: readFileSync(process.env.TLS_CERT_FILE ?? ''),
  key: readFileSync(process.env.TLS_KEY_FILE ?? ''),
  ca: readFileSync(process.env.WEBHOOK_CLIENT_CA_FILE ?? ''),
  requestCert: true,
  rejectUnauthorized: true,
  minVersion: 'TLSv1.2',
}

createServer(tls, async (req, res) => {
  const fail = (code) => { res.writeHead(code); res.end() }
  if (!req.socket.authorized) return fail(401)
  const path = new URL(req.url ?? '/', 'https://ingress.invalid')
  const allowedPath = provider === 'efi'
    ? /^\/webhooks\/efi\/pa_[a-zA-Z0-9_-]+\/pix$/
    : /^\/webhooks\/inter\/pa_[a-zA-Z0-9_-]+$/
  if (req.method !== 'POST' || !allowedPath.test(path.pathname) || !path.searchParams.get('token')) return fail(404)
  const chunks = []
  let size = 0
  try {
    for await (const chunk of req) {
      size += chunk.length
      if (size > 1024 * 1024) return fail(413)
      chunks.push(chunk)
    }
    const payload = Buffer.concat(chunks)
    const target = new URL(`${targetBase.pathname.replace(/\/$/, '')}${path.pathname}${path.search}`, targetBase)
    const timestamp = String(Date.now())
    // server/index.ts maps api.<domain>/webhooks to /api/webhooks before Hono sees it.
    const internalPath = `/api${path.pathname}${path.search}`
    const signature = createHmac('sha256', secret).update(`${timestamp}\n${internalPath}\n`).update(payload).digest('hex')
    const response = await fetch(target, {
      method: 'POST', body: payload,
      headers: {
        'content-type': req.headers['content-type'] ?? 'application/json',
        'x-suypay-ingress-time': timestamp,
        'x-suypay-ingress-signature': signature,
      },
      signal: AbortSignal.timeout(20_000), redirect: 'manual',
    })
    res.writeHead(response.status, { 'content-type': response.headers.get('content-type') ?? 'application/json' })
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch (error) {
    console.error('Webhook ingress forward failed:', error)
    fail(502)
  }
}).listen(port, bindHost, () => console.log(`mTLS webhook ingress for ${provider} listening on ${bindHost}:${port}`))
