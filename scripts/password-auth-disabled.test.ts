import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError } from '../server/lib/errors.js'
import { verifyPassword } from '../server/lib/password.js'

// Fake connection string: no database connection is opened by these tests.
process.env.DATABASE_URL = 'postgres://unused:unused@127.0.0.1:1/unused'
process.env.EMAIL_PASSWORD_AUTH_ENABLED = 'false'

test('password routes remain unavailable when the environment switch is disabled', async () => {
  const { passwordAuth } = await import('../server/routes/password-auth.js')
  passwordAuth.onError((error, c) => c.json({ error: error instanceof ApiError ? error.type : 'unexpected' }, error instanceof ApiError ? error.status : 500))
  for (const path of ['/register', '/login', '/verify', '/forgot', '/reset']) {
    const response = await passwordAuth.request(path, {
      method: 'POST',
      headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body: '{}',
    })
    assert.equal(response.status, 503, path)
  }
})

test('test-only factory cannot be created in production or Vercel', async () => {
  const { createPasswordAuthForTest } = await import('../server/routes/password-auth.js')
  const nodeEnv = process.env.NODE_ENV
  const vercel = process.env.VERCEL
  try {
    process.env.NODE_ENV = 'production'
    assert.throws(() => createPasswordAuthForTest({} as never))
    process.env.NODE_ENV = 'test'
    process.env.VERCEL = '1'
    assert.throws(() => createPasswordAuthForTest({} as never))
    delete process.env.VERCEL
    process.env.NODE_ENV = 'development'
    assert.throws(() => createPasswordAuthForTest({} as never))
  } finally {
    if (nodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = nodeEnv
    if (vercel === undefined) delete process.env.VERCEL
    else process.env.VERCEL = vercel
  }
})

test('malformed or unsupported hashes never verify', async () => {
  assert.equal(await verifyPassword('not-a-secret', 'pending'), false)
  assert.equal(await verifyPassword('not-a-secret', 'scrypt$999999999$8$1$00$00'), false)
  assert.equal(await verifyPassword('x'.repeat(1025), 'pending'), false)
})
