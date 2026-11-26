import assert from 'node:assert/strict'
import { test } from 'node:test'

test('Vercel API cron paths remain present and require the cron secret', async () => {
  // Isolated dummy targets: the unauthenticated requests must not connect to a real service.
  process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test'
  process.env.REDIS_URL = 'redis://127.0.0.1:1'
  process.env.CRON_SECRET = 'not-a-real-secret'
  const { default: root } = await import('../server/index.js')
  for (const path of ['/api/cron/webhooks', '/api/cron/reconcile']) {
    const response = await root.fetch(new Request(`https://www.example.test${path}`))
    assert.equal(response.status, 401)
  }
})
