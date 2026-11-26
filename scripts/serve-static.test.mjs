import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createStaticService } from './serve-static.mjs'

let root, api, web, checkout, docs, admin, streamClosed
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
const close = (server) => new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()))
// Node's fetch may replace a supplied Host header; use http.request to exercise virtual hosts.
const requestAs = (url, host, options = {}) => new Promise((resolve, reject) => {
  const req = request(url, { method: options.method || 'GET', headers: { ...options.headers, host } }, (res) => {
    const chunks = []
    res.on('data', (chunk) => chunks.push(chunk))
    res.on('end', () => {
      const body = Buffer.concat(chunks).toString()
      resolve({ status: res.statusCode, headers: { get: (name) => res.headers[name.toLowerCase()] ?? null }, json: async () => JSON.parse(body), text: async () => body })
    })
  })
  req.on('error', reject)
  req.end(options.body)
})
let webUrl, checkoutUrl, docsUrl, adminUrl

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'suypay-static-test-'))
  await mkdir(join(root, 'assets'))
  await writeFile(join(root, 'index.html'), '<html>shell</html>')
  await writeFile(join(root, 'robots-private.txt'), 'User-agent: *\nDisallow: /\n')
  await writeFile(join(root, 'guide.md'), '# Guide')
  await writeFile(join(root, 'assets', 'app-hash.js'), 'console.log(1)')
  api = createServer((req, res) => {
    if (req.url === '/api/v1/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(': connected\n\n')
      res.on('close', () => streamClosed?.())
      return
    }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ url: req.url, method: req.method, host: req.headers['x-forwarded-host'], upstreamHost: req.headers.host }))
  })
  const apiPort = await listen(api)
  web = createStaticService('web', { root, apiPort, appUrl: 'https://www.suypay.com' })
  checkout = createStaticService('checkout', { root, apiPort })
  docs = createStaticService('docs', { root, apiPort })
  admin = createStaticService('admin', { root, apiPort })
  webUrl = `http://127.0.0.1:${await listen(web)}`
  checkoutUrl = `http://127.0.0.1:${await listen(checkout)}`
  docsUrl = `http://127.0.0.1:${await listen(docs)}`
  adminUrl = `http://127.0.0.1:${await listen(admin)}`
})
after(async () => {
  await Promise.all([close(web), close(checkout), close(docs), close(admin), close(api)])
  await rm(root, { recursive: true, force: true })
})

test('preserves API proxy, method, query and trusted forwarded host', async () => {
  const r = await requestAs(`${webUrl}/api/webhooks/old?a=1`, 'www.suypay.com', { method: 'POST', headers: { 'x-forwarded-host': 'evil.invalid' }, body: 'test' })
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), {
    url: '/api/webhooks/old?a=1',
    method: 'POST',
    host: 'www.suypay.com',
    upstreamHost: 'www.suypay.com',
  })
})

test('closes the upstream event stream when the browser disconnects', async () => {
  const closed = new Promise((resolve) => { streamClosed = resolve })
  await new Promise((resolve, reject) => {
    const req = request(`${webUrl}/api/v1/stream`, (res) => {
      res.once('data', () => { res.destroy(); resolve() })
    })
    req.on('error', reject)
    req.end()
  })
  await Promise.race([closed, new Promise((_, reject) => setTimeout(() => reject(new Error('upstream stream stayed open')), 3000))])
})

test('uses SPA fallback but does not serve HTML for missing assets', async () => {
  assert.equal(await (await fetch(`${checkoutUrl}/suy_123`)).text(), '<html>shell</html>')
  assert.equal((await fetch(`${checkoutUrl}/assets/missing.js`)).status, 404)
  const asset = await fetch(`${checkoutUrl}/assets/app-hash.js`)
  assert.match(asset.headers.get('cache-control'), /immutable/)
})

test('private hosts and routes retain security headers; checkout remains embeddable', async () => {
  const dash = await requestAs(`${webUrl}/acme`, 'dash.suypay.com')
  assert.equal(dash.headers.get('x-frame-options'), 'DENY')
  assert.match(dash.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.match(dash.headers.get('x-robots-tag'), /noindex/)
  const pay = await requestAs(`${checkoutUrl}/suy_123`, 'checkout.suypay.com')
  assert.equal(pay.headers.get('x-frame-options'), null)
  assert.match(pay.headers.get('x-robots-tag'), /noindex/)
  const robots = await fetch(`${checkoutUrl}/robots.txt`, { redirect: 'manual' })
  assert.equal(robots.status, 307)
  assert.equal(robots.headers.get('location'), '/robots-private.txt')
  const staff = await requestAs(`${adminUrl}/`, 'admin.suypay.com')
  assert.equal(staff.headers.get('x-frame-options'), 'DENY')
  assert.match(staff.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.match(staff.headers.get('x-robots-tag'), /noindex/)
  const adminRobots = await fetch(`${adminUrl}/robots.txt`, { redirect: 'manual' })
  assert.equal(adminRobots.status, 307)
  assert.equal(adminRobots.headers.get('location'), '/robots-private.txt')
  const adminApi = await requestAs(`${adminUrl}/api/admin/auth/identity`, 'admin.suypay.com')
  assert.equal((await adminApi.json()).upstreamHost, 'admin.suypay.com')
})

test('redirects only configured site hosts and preserves path and query', async () => {
  const apex = await requestAs(`${webUrl}/qualquer?a=1`, 'suypay.com')
  assert.equal(apex.status, 308)
  assert.equal(apex.headers.get('location'), 'https://www.suypay.com/qualquer?a=1')
  const panel = await requestAs(`${webUrl}/app/acme?x=1`, 'www.suypay.com')
  assert.equal(panel.headers.get('location'), 'https://dash.suypay.com/acme?x=1')
  const unknown = await requestAs(`${webUrl}/`, 'evil.invalid')
  assert.equal(unknown.status, 200)
})

test('serves Markdown with docs headers and rejects malformed paths', async () => {
  const md = await fetch(`${docsUrl}/guide.md`)
  assert.match(md.headers.get('content-type'), /text\/markdown/)
  assert.equal(md.headers.get('access-control-allow-origin'), '*')
  assert.equal(md.headers.get('x-robots-tag'), 'noindex')
  assert.equal((await fetch(`${docsUrl}/%00`)).status, 400)
  assert.equal((await fetch(`${docsUrl}/`, { method: 'POST' })).status, 405)
})
