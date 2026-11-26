import assert from 'node:assert/strict'
import test from 'node:test'
import { env } from '../server/env.js'

const keys = ['APP_URL', 'ADMIN_URL', 'NODE_ENV', 'VERCEL'] as const

function withEnv(values: Partial<Record<typeof keys[number], string | undefined>>, run: () => void) {
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]])) as Record<typeof keys[number], string | undefined>
  try {
    for (const key of keys) {
      const value = values[key]
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    run()
  } finally {
    for (const key of keys) {
      const value = previous[key]
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

test('the private administration origin is exact and never falls back to the shared app host', () => {
  withEnv({ APP_URL: 'https://www.example.test', ADMIN_URL: undefined, NODE_ENV: 'production', VERCEL: undefined }, () => {
    assert.equal(env.ADMIN_URL, 'https://admin.example.test')
    assert.equal(env.isAdminHost('admin.example.test'), true)
    assert.equal(env.isAdminHost('www.example.test'), false)
    assert.equal(env.isAdminHost('evil.admin.example.test'), false)
    assert.equal(env.isAdminOrigin('https://admin.example.test'), true)
    assert.equal(env.isAdminOrigin('https://admin.example.test.evil.invalid'), false)
  })
})

test('previews without a dedicated administration origin do not expose the administration API', () => {
  withEnv({ APP_URL: 'https://preview-project.vercel.app', ADMIN_URL: undefined, NODE_ENV: 'production', VERCEL: '1' }, () => {
    assert.equal(env.ADMIN_URL, null)
    assert.equal(env.isAdminHost('preview-project.vercel.app'), false)
    assert.equal(env.isAdminOrigin('https://preview-project.vercel.app'), false)
  })
})

test('localhost development retains a distinct host and port for administration', () => {
  withEnv({ APP_URL: 'http://localhost:5173', ADMIN_URL: undefined, NODE_ENV: 'development', VERCEL: undefined }, () => {
    assert.equal(env.ADMIN_URL, 'http://admin.localhost:5173')
    assert.equal(env.isAdminHost('admin.localhost:5173'), true)
    assert.equal(env.isAdminHost('admin.localhost'), false)
    assert.equal(env.isAdminOrigin('http://admin.localhost:5173'), true)
  })
})
