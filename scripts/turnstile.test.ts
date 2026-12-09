import assert from 'node:assert/strict'
import { verifyTurnstile } from '../server/lib/turnstile.js'

async function main() {
  const originalFetch = globalThis.fetch
  const secret = process.env.TURNSTILE_SECRET_KEY
  const hosts = process.env.TURNSTILE_HOSTNAMES
  try {
    delete process.env.TURNSTILE_SECRET_KEY
    assert.equal(await verifyTurnstile('token', 'login'), false)
    process.env.TURNSTILE_SECRET_KEY = 'test-secret'
    process.env.TURNSTILE_HOSTNAMES = 'dash.example.com, www.example.com'
    let result: unknown = { success: true, hostname: 'dash.example.com', action: 'login' }
    globalThis.fetch = async () => new Response(JSON.stringify(result), { status: 200 })
    assert.equal(await verifyTurnstile('token', 'login'), true)
    result = { success: true, hostname: 'evil.example.com', action: 'login' }
    assert.equal(await verifyTurnstile('token', 'login'), false)
    result = { success: true, hostname: 'dash.example.com', action: 'signup' }
    assert.equal(await verifyTurnstile('token', 'login'), false)
    result = { success: false, hostname: 'dash.example.com', action: 'login' }
    assert.equal(await verifyTurnstile('token', 'login'), false)
    globalThis.fetch = async () => { throw new Error('unavailable') }
    assert.equal(await verifyTurnstile('token', 'login'), false)
    assert.equal(await verifyTurnstile('', 'login'), false)
    console.log('Turnstile: validação isolada OK')
  } finally {
    globalThis.fetch = originalFetch
    if (secret === undefined) delete process.env.TURNSTILE_SECRET_KEY
    else process.env.TURNSTILE_SECRET_KEY = secret
    if (hosts === undefined) delete process.env.TURNSTILE_HOSTNAMES
    else process.env.TURNSTILE_HOSTNAMES = hosts
  }
}

void main()
