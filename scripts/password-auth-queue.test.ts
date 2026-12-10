import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { Sql } from 'postgres'
import {
  enqueuePasswordRequest, openPasswordRequest, processPasswordRequest, sealPasswordRequest,
  sealPasswordToken, openPasswordToken,
  postgresPasswordQueue, PASSWORD_QUEUE_CAPACITY,
  type PasswordQueueStore,
} from '../server/lib/password-auth-queue.js'
import { passwordDeliveryHandler, passwordRequestEligible, postgresPasswordEligibility, postgresPasswordPreparation } from '../server/lib/password-auth-delivery.js'
import { passwordMailLimits } from '../server/lib/password-auth-budget.js'
import { postgresPasswordMaintenance, queueAlert } from '../server/lib/password-auth-maintenance.js'

const key = randomBytes(32)

test('recovery eligibility rejects stale, unverified, missing and conflicting identities', () => {
  assert.equal(passwordRequestEligible('forgot', { verified: true, fresh: true }, false), true)
  assert.equal(passwordRequestEligible('forgot', { verified: true, fresh: false }, false), false)
  assert.equal(passwordRequestEligible('forgot', { verified: false, fresh: true }, false), false)
  assert.equal(passwordRequestEligible('forgot', null, false), false)
  assert.equal(passwordRequestEligible('forgot', { verified: true, fresh: true }, true), false)
  assert.equal(passwordRequestEligible('register', null, false), true)
  assert.equal(passwordRequestEligible('register', { verified: false, fresh: true }, true), false)
})

test('sequence fencing and queue retention are present in SQL', async () => {
  const [delivery, queue, route, migration] = await Promise.all([
    readFile(new URL('../server/lib/password-auth-delivery.ts', import.meta.url), 'utf8'),
    readFile(new URL('../server/lib/password-auth-queue.ts', import.meta.url), 'utf8'),
    readFile(new URL('../server/routes/password-auth.ts', import.meta.url), 'utf8'),
    readFile(new URL('../server/db/migrations/20261209-password-auth-queue.sql', import.meta.url), 'utf8'),
  ])
  assert.match(delivery, /password_reset_sequence < \$\{job\.request_sequence\}::bigint/g)
  assert.match(delivery, /pg_advisory_xact_lock[\s\S]*for update/)
  assert.match(route, /password_reset_sequence = nextval\('password_auth_event_seq'\)/)
  assert.match(route, /not exists \(select 1 from users u where lower\(btrim\(u\.email\)\) = ec\.email/)
  assert.match(migration, /request_sequence bigint NOT NULL DEFAULT nextval/)
  assert.doesNotMatch(queue, /where expires_at >/)
  assert.doesNotMatch(queue, /async purge\(/)
})

test('capacity check runs after transaction lock and fails closed without inserting', async () => {
  const statements: string[] = []
  let total = PASSWORD_QUEUE_CAPACITY - 1
  const sql = Object.assign(async (parts: TemplateStringsArray) => {
    const statement = parts.join('?').replace(/\s+/g, ' ').trim()
    statements.push(statement)
    return statement.startsWith('select count(') ? [{ total }] : []
  }, { async begin(fn: (tx: unknown) => Promise<unknown>) { return fn(sql) } }) as unknown as Sql
  const store = postgresPasswordQueue(sql)
  await store.insert('job', 'ciphertext', 'a@example.test')
  assert.match(statements[0], /set transaction isolation level read committed/)
  assert.match(statements[1], /pg_advisory_xact_lock/)
  assert.match(statements[2], /password-auth-queue-capacity-v1/)
  assert.match(statements[3], /select count/)
  assert.match(statements[4], /insert into password_auth_queue/)
  statements.length = 0
  total = PASSWORD_QUEUE_CAPACITY
  await assert.rejects(store.insert('job', 'ciphertext', 'a@example.test'))
  assert.equal(statements.length, 4)
})

test('maintenance only selects terminal unleased old failures and serializes budget cleanup', async () => {
  const statements: string[] = []
  const sql = Object.assign(async (parts: TemplateStringsArray) => {
    const statement = parts.join('?').replace(/\s+/g, ' ').trim()
    statements.push(statement)
    return statement.startsWith('select count(') ? [{ total: 8000, failed: 1 }] : []
  }, { async begin(fn: (tx: unknown) => Promise<unknown>) { return fn(sql) } }) as unknown as Sql
  const maintenance = postgresPasswordMaintenance(sql)
  await maintenance.markAbandoned()
  assert.match(statements[0], /\(attempts = 5 or preflight_failures = 5\) and failed_at is null/)
  assert.match(statements[0], /leased_until is null or leased_until < clock_timestamp/)
  const stats = await maintenance.stats()
  assert.equal(stats.failed, 1)
  assert.match(queueAlert(stats)!, /failed=1/)
  assert.equal(queueAlert({ total: 1, failed: 0 }), null)
  assert.ok(queueAlert({ total: 8000, failed: 0 }))
  await maintenance.purgeFailed()
  assert.match(statements[2], /failed_at < clock_timestamp\(\) - interval '7 days'/)
  assert.match(statements[2], /\(attempts = 5 or preflight_failures = 5\) and lease is null and leased_until is null/)
  assert.match(statements[2], /for update skip locked limit 100/)
  await maintenance.purgeBudget()
  assert.match(statements[3], /password-auth-mail-budget-v1/)
  assert.match(statements[4], /interval '2 days'/)
  assert.match(statements[4], /interval '2 months'/)
  await maintenance.purgeTokens()
  assert.match(statements[5], /expires_at <= clock_timestamp\(\) or consumed_at is not null/)
  assert.match(statements[5], /for update skip locked limit 100/)
})

test('lease expiry during address lock prevents eligibility and all preparation writes', async () => {
  const statements: string[] = []
  const sql = Object.assign(async (parts: TemplateStringsArray) => {
    const text = parts.join('?').replace(/\s+/g, ' ').trim()
    statements.push(text)
    if (text.startsWith('select prepared')) return [{ prepared: false, token_sealed: null, request_sequence: 1 }]
    return []
  }, { async begin(fn: (tx: unknown) => Promise<unknown>) { return fn(sql) } }) as unknown as Sql
  const request = { kind: 'register' as const, email: 'a@example.test', name: 'A' }
  await assert.rejects(postgresPasswordEligibility(sql, key)(request, 'job', 'lease'))
  assert.ok(statements.findIndex(s => s.includes('pg_advisory_xact_lock')) < statements.findIndex(s => s.startsWith('select 1 from password_auth_queue')))
  statements.length = 0
  await assert.rejects(postgresPasswordPreparation(sql, key)(request, 'job', 'lease'))
  assert.ok(statements.findIndex(s => s.includes('pg_advisory_xact_lock')) < statements.findIndex(s => s.startsWith('select 1 from password_auth_queue')))
  assert.ok(!statements.some(s => /^(insert|update)/.test(s)))
})

test('final fenced update rejects a lease that expires during preparation', async () => {
  const statements: string[] = []
  const sql = Object.assign(async (parts: TemplateStringsArray) => {
    const text = parts.join('?').replace(/\s+/g, ' ').trim()
    statements.push(text)
    if (text.startsWith('select prepared')) return [{ prepared: false, token_sealed: null, request_sequence: 2 }]
    if (text.startsWith('select user_id, verified_at')) return [{ user_id: 'user', verified_at: null, request_is_fresh: true }]
    if (text.startsWith('select 1 from password_auth_queue')) return [{ ok: 1 }]
    return []
  }, { async begin(fn: (tx: unknown) => Promise<unknown>) { return fn(sql) } }) as unknown as Sql
  await assert.rejects(postgresPasswordPreparation(sql, key)({ kind: 'register', email: 'a@example.test', name: 'A' }, 'job', 'lease'))
  assert.ok(statements.some(s => s.startsWith('insert into email_credential_tokens')))
  assert.match(statements.at(-1)!, /lease = \? and failed_at is null and leased_until > clock_timestamp\(\) returning id/)
  // A real PostgreSQL transaction must roll back the prior insert; this mock
  // checks control flow only, not rollback or lock behavior.
})

test('payload is authenticated, bound to row and contains no cleartext', () => {
  const request = { kind: 'register' as const, email: 'person@example.test', name: 'Someone' }
  const sealed = sealPasswordRequest('one', request, key)
  assert.ok(!sealed.includes(request.email))
  assert.ok(!sealed.includes(request.name))
  assert.deepEqual(openPasswordRequest('one', sealed, key), request)
  assert.notEqual(sealed, sealPasswordRequest('one', request, key))
  assert.throws(() => openPasswordRequest('other', sealed, key))
  assert.throws(() => openPasswordRequest('one', sealed, randomBytes(32)))
  const parts = sealed.split('.')
  const ciphertext = Buffer.from(parts[3], 'base64url')
  ciphertext[0] ^= 1
  parts[3] = ciphertext.toString('base64url')
  assert.throws(() => openPasswordRequest('one', parts.join('.'), key))
  assert.throws(() => sealPasswordRequest('one', request, Buffer.alloc(1)))
})

test('token ciphertext is bound to job and cannot be substituted for request', () => {
  const token = randomBytes(32).toString('hex')
  const sealed = sealPasswordToken('job', token, key)
  assert.ok(!sealed.includes(token))
  assert.equal(openPasswordToken('job', sealed, key), token)
  assert.throws(() => openPasswordToken('another', sealed, key))
  assert.throws(() => openPasswordRequest('job', sealed, key))
})

test('ambiguous SMTP failure retries with same prepared token', async () => {
  const token = randomBytes(32).toString('hex')
  const sent: string[] = []
  const handler = passwordDeliveryHandler(async () => ({ token }), async (_request, value) => {
    sent.push(value)
    if (sent.length === 1) throw new Error('ambiguous')
  })
  const request = { kind: 'forgot' as const, email: 'a@example.test' }
  await assert.rejects(handler(request, 'job', 'lease'))
  await handler(request, 'job', 'new-lease')
  assert.deepEqual(sent, [token, token])
  let calls = 0
  await passwordDeliveryHandler(async () => null, async () => { calls++ })(request, 'job', 'lease')
  assert.equal(calls, 0)
})

test('budget configuration fails closed at or above stated limits', () => {
  const names = ['EMAIL_PASSWORD_MAIL_PER_MINUTE', 'EMAIL_PASSWORD_MAIL_PER_DAY', 'EMAIL_PASSWORD_MAIL_PER_MONTH'] as const
  const previous = names.map((n) => process.env[n])
  try {
    process.env[names[0]] = '9'
    process.env[names[1]] = '199'
    process.env[names[2]] = '2999'
    assert.deepEqual(passwordMailLimits(), { minute: 9, day: 199, month: 2999 })
    for (const [index, value] of ['10', '200', '3000'].entries()) {
      const old = process.env[names[index]]
      process.env[names[index]] = value
      assert.throws(() => passwordMailLimits())
      process.env[names[index]] = old
    }
    delete process.env[names[0]]
    assert.throws(() => passwordMailLimits())
  } finally {
    names.forEach((name, i) => previous[i] === undefined ? delete process.env[name] : process.env[name] = previous[i])
  }
})

test('enqueue has the same store path for both requests and propagates failures', async () => {
  const rows: string[] = []
  const store = {
    async insert(_id: string, payload: string) { rows.push(payload) },
  } as unknown as PasswordQueueStore
  await enqueuePasswordRequest(store, { kind: 'forgot', email: 'a@example.test' }, key)
  await enqueuePasswordRequest(store, { kind: 'register', email: 'a@example.test', name: 'A' }, key)
  assert.equal(rows.length, 2)
  store.insert = async () => { throw new Error('offline') }
  await assert.rejects(enqueuePasswordRequest(store, { kind: 'forgot', email: 'a@example.test' }, key))
})

test('worker acknowledges success, retries failures without exposing errors, and handles empty queue', async () => {
  const id = 'job'
  let state = 'ready'
  let starts = 0
  const store: PasswordQueueStore = {
    async insert() {},
    async claim(lease) { return state === 'ready' ? { id, lease, payload: sealPasswordRequest(id, { kind: 'forgot', email: 'a@example.test' }, key) } : null },
    async start() { starts++; return true },
    async defer() { state = 'deferred' },
    async finish(_id, lease) { assert.ok(lease); state = 'done' },
    async retry(_id, lease) { assert.ok(lease); state = 'retry' },
    async retryPreflight(_id, lease) { assert.ok(lease); state = 'retry' },
  }
  const reserve = async () => null
  const eligible = async () => true
  assert.equal(await processPasswordRequest(store, key, eligible, async () => { throw new Error('sensitive') }, reserve), 'retry')
  state = 'ready'
  assert.equal(await processPasswordRequest(store, key, eligible, async (request, jobId) => {
    assert.equal(request.kind, 'forgot')
    assert.equal(jobId, id)
  }, reserve), 'processed')
  assert.equal(await processPasswordRequest(store, key, eligible, async () => assert.fail(), reserve), 'empty')
  state = 'ready'
  const startsBeforeQuota = starts
  assert.equal(await processPasswordRequest(store, key, eligible, async () => assert.fail(), async () => new Date(Date.now() + 60_000)), 'deferred')
  assert.equal(state, 'deferred')
  assert.equal(starts, startsBeforeQuota)
  state = 'ready'
  assert.equal(await processPasswordRequest(store, key, eligible, async () => assert.fail(), async () => { throw new Error('unavailable') }), 'deferred')
  assert.equal(starts, startsBeforeQuota)
  state = 'ready'
  assert.equal(await processPasswordRequest(store, key, async () => false, async () => assert.fail(), async () => assert.fail()), 'processed')
  assert.equal(state, 'done')
})
