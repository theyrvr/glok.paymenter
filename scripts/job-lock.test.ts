import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JobAlreadyRunningError, withJobLock, type BeginLock, type LockTransaction } from '../server/services/job-lock.js'

test('jobs acquire a shared transaction lock, reject overlap and release it on error', async () => {
  const held = new Set<string>()
  const begin: BeginLock = async (fn) => {
    let owned: string | undefined
    const tx: LockTransaction = async (_strings, ...values) => {
      if (!values.length) return [{ locked: true }]
      const key = values.join(':')
      if (held.has(key)) return [{ locked: false }]
      held.add(key); owned = key
      return [{ locked: true }]
    }
    try { return await fn(tx) } finally { if (owned) held.delete(owned) }
  }
  let ready!: () => void
  let release!: () => void
  const started = new Promise<void>((resolve) => { ready = resolve })
  const wait = new Promise<void>((resolve) => { release = resolve })
  const first = withJobLock(begin, 'reconcile', async () => { ready(); await wait; return 'done' })
  await started
  let called = false
  await assert.rejects(withJobLock(begin, 'reconcile', async () => { called = true }), JobAlreadyRunningError)
  assert.equal(called, false)
  assert.equal(await withJobLock(begin, 'webhooks', async () => 'different job'), 'different job')
  release()
  assert.equal(await first, 'done')
  await assert.rejects(withJobLock(begin, 'reconcile', async () => { throw new Error('failed') }), /failed/)
  assert.equal(await withJobLock(begin, 'reconcile', async () => 'retried'), 'retried')
})
