import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { runCron } from './run-cron.mjs'

test('standalone scheduler dispatches jobs without HTTP and closes resources on success and failure', async () => {
  const seen = []
  const loaders = Object.fromEntries(['webhooks', 'reconcile', 'vault-purge', 'vault-cvc-purge'].map((name) => [name, async (job) => ({
    run: async () => { seen.push(job); if (job === 'reconcile') throw new Error('deliberate'); return { ok: true } },
    close: async () => { seen.push(`closed:${job}`) },
  })]))
  for (const name of ['webhooks', 'vault-purge', 'vault-cvc-purge']) assert.deepEqual(await runCron(name, loaders), { ok: true })
  await assert.rejects(runCron('reconcile', loaders), /deliberate/)
  await assert.rejects(runCron('__proto__', loaders), /Usage/)
  assert.deepEqual(seen, ['webhooks', 'closed:webhooks', 'vault-purge', 'closed:vault-purge', 'vault-cvc-purge', 'closed:vault-cvc-purge', 'reconcile', 'closed:reconcile'])
})

test('unknown jobs fail before connecting to any service, without printing environment secrets', async () => {
  const secret = 'test-cron-secret-not-a-credential'
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/run-cron.mjs', 'unknown'], { env: { PATH: process.env.PATH, CRON_SECRET: secret } })
    let output = ''
    child.stdout.on('data', (data) => { output += data })
    child.stderr.on('data', (data) => { output += data })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, output }))
  })
  assert.notEqual(result.code, 0)
  assert.ok(!result.output.includes(secret))
})

test('a cleanup failure does not hide the original job failure', async () => {
  const jobError = new Error('job failed')
  const closeError = new Error('cleanup failed')
  const loaders = { example: async () => ({
    run: async () => { throw jobError },
    close: async () => { throw closeError },
  }) }
  await assert.rejects(runCron('example', loaders), (error) => {
    assert.ok(error instanceof AggregateError)
    assert.deepEqual(error.errors, [jobError, closeError])
    return true
  })
})
