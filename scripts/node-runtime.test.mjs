import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { test } from 'node:test'

const isolatedEnv = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  DATABASE_URL: 'postgres://test:test@127.0.0.1:1/test',
  VAULT_DATABASE_URL: 'postgres://test:test@127.0.0.1:1/test',
  REDIS_URL: 'redis://127.0.0.1:1',
  API_PORT: '0',
  VAULT_PORT: '0',
  APP_URL: 'https://www.example.test',
  ADMIN_URL: 'https://admin.example.test',
}

async function start(file) {
  const child = spawn(process.execPath, [file], { env: isolatedEnv, stdio: ['ignore', 'pipe', 'pipe'] })
  const logs = []
  child.stdout.on('data', (chunk) => logs.push(chunk.toString()))
  child.stderr.on('data', (chunk) => logs.push(chunk.toString()))
  const port = await new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(() => { child.kill(); reject(new Error(`Timed out starting ${file}: ${output}`)) }, 30_000)
    const fail = (error) => { clearTimeout(timer); reject(error) }
    child.once('error', fail)
    child.once('exit', (code) => fail(new Error(`${file} exited before startup: ${code}; ${output}`)))
    child.stderr.on('data', (chunk) => { output += chunk })
    child.stdout.on('data', (chunk) => {
      output += chunk
      const found = output.match(/http:\/\/127\.0\.0\.1:(\d+)/)
      if (found) { clearTimeout(timer); resolve(Number(found[1])) }
    })
  })
  return { child, port, logs }
}

const stop = (child) => new Promise((resolve) => {
  child.once('exit', resolve)
  child.kill('SIGTERM')
})
const get = (port, path, host, method = 'GET') => new Promise((resolve, reject) => {
  const req = request({ hostname: '127.0.0.1', port, path, method, headers: { host } }, (res) => {
    const chunks = []
    res.on('data', (chunk) => chunks.push(chunk))
    res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString(), headers: res.headers }))
  })
  req.on('error', reject)
  req.end()
})

test('compiled API and vault start locally without a real database', async () => {
  const api = await start('dist/api/server/node.js')
  try {
    const robots = await get(api.port, '/robots.txt', 'api.suypay.com')
    assert.equal(robots.status, 200)
    assert.match(robots.body, /Disallow: \//)
    assert.match(robots.headers['x-robots-tag'], /noindex/)
    const adminIdentity = await get(api.port, '/api/admin/auth/identity', 'admin.example.test')
    assert.equal(adminIdentity.status, 200)
    assert.equal(adminIdentity.body, '{"authenticated":false}')
    assert.equal(adminIdentity.headers['x-frame-options'], 'DENY')
    assert.match(adminIdentity.headers['content-security-policy'], /frame-ancestors 'none'/)
    assert.equal((await get(api.port, '/api/admin/auth/identity', 'www.example.test')).status, 404)
    for (const path of ['/cron/webhooks', '/api/cron/webhooks', '/api/cron/reconcile']) {
      assert.equal((await get(api.port, path, 'api.suypay.com')).status, 404)
    }
    await get(api.port, '/api/nonexistent?token=test-private-query-value', 'api.suypay.com')
    await get(api.port, '/api/nonexistent/test-private-unknown-path', 'api.suypay.com')
    assert.equal((await get(api.port, '/api/invites/test-private-invite-token/accept', 'api.suypay.com', 'POST')).status, 401)
  } finally { await stop(api.child) }
  assert.ok(!api.logs.join('').includes('test-private-query-value'), 'query secrets must not be logged')
  assert.ok(!api.logs.join('').includes('test-private-unknown-path'), 'unknown paths must not be logged')
  assert.ok(!api.logs.join('').includes('test-private-invite-token'), 'invite tokens must not be logged')
  assert.match(api.logs.join(''), /\/api\/invites\/:token\/accept/, 'the registered route remains identifiable')

  // Starting the vault alone needs no database connection; no card/token endpoint is invoked.
  const vault = await start('dist/vault/node.js')
  try {
    assert.ok(vault.port > 0)
    assert.equal((await get(vault.port, '/cron/purge', 'vault.suypay.com')).status, 404)
  } finally { await stop(vault.child) }
})
