/**
 * Isolated PostgreSQL integration test. Never loads .env or DATABASE_URL.
 *
 * Provision a NEW, disposable, otherwise empty database separately, named
 * sarah_test_<at least 12 lowercase hex digits>. Confirm its identity and
 * isolation before running:
 *
 * TEST_DATABASE_URL='postgres://…/sarah_test_<hex>' \
 * TEST_DATABASE_NAME='sarah_test_<hex>' \
 * RUN_PASSWORD_AUTH_DB_TESTS=I_CONFIRM_DISPOSABLE_DATABASE \
 * npx tsx --test scripts/password-auth-postgres.integration.test.ts
 *
 * The suite creates schema suypay and leaves it in place; it never drops
 * objects. A second run requires a newly provisioned empty database. Run
 * against an isolated PostgreSQL instance with no production dependencies:
 * advisory locks are database-wide, not schema-wide. Do not use a pooled
 * transaction proxy. Do not run alongside other tests in the same database.
 */
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import postgres from 'postgres'
import { postgresPasswordQueue, PASSWORD_QUEUE_CAPACITY } from '../server/lib/password-auth-queue.js'
import { postgresPasswordMailBudget } from '../server/lib/password-auth-budget.js'

const optedIn = process.env.RUN_PASSWORD_AUTH_DB_TESTS === 'I_CONFIRM_DISPOSABLE_DATABASE'

test('isolated migrations, queue locks and quota', { skip: !optedIn, timeout: 120_000 }, async () => {
  // Every error is replaced at the boundary: connection strings, server errors,
  // and query parameters must never appear in test output.
  let sql: ReturnType<typeof postgres> | undefined
  let phase = 'target validation'
  try {
    const raw = process.env.TEST_DATABASE_URL
    const name = process.env.TEST_DATABASE_NAME
    if (!raw || !name || !/^sarah_test_[0-9a-f]{12,40}$/.test(name)) throw new Error()
    const url = new URL(raw)
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname ||
        url.pathname !== `/${name}` || url.search || url.hash) throw new Error()

    sql = postgres(raw, {
      max: 8,
      ssl: { rejectUnauthorized: true },
      connect_timeout: 5,
      idle_timeout: 5,
      connection: { search_path: 'suypay', statement_timeout: '10000', lock_timeout: '5000' },
      onnotice: () => {},
    })
    const [identity] = await sql`select current_database() as name`
    if (identity.name !== name) throw new Error()
    // Reject even an unrelated existing schema or user table: this suite may
    // only bootstrap a freshly provisioned database, never adopt existing data.
    const [existing] = await sql`
      select exists (
        select 1 from pg_namespace
        where nspname not in ('public', 'information_schema')
          and nspname not like 'pg\\_%' escape '\\'
      ) or exists (
        select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
      ) as occupied`
    if (existing.occupied) throw new Error()

    phase = 'migration setup'
    // No IF NOT EXISTS: a concurrent setup must fail, never reuse its schema.
    await sql`create schema suypay`
    await sql`create table suypay.users (
      id text primary key, github_id text not null unique, login text,
      name text, email text, email_verified boolean
    )`
    const credentials = await readFile(new URL('../server/db/migrations/20261209-email-credentials.sql', import.meta.url), 'utf8')
    const queueMigration = await readFile(new URL('../server/db/migrations/20261209-password-auth-queue.sql', import.meta.url), 'utf8')
    // The migration files contain explicit BEGIN/COMMIT. postgres.js forbids
    // those on a multi-connection pool; use a dedicated single connection.
    const migrations = postgres(raw, { max: 1, ssl: { rejectUnauthorized: true }, connect_timeout: 5, onnotice: () => {} })
    try {
      phase = 'credentials migration'
      await migrations.unsafe(credentials)
      phase = 'credentials migration reapplication'
      await migrations.unsafe(credentials)
      phase = 'queue migration'
      await migrations.unsafe(queueMigration)
    } finally {
      await migrations.end({ timeout: 2 })
    }
    // Some hosted PostgreSQL gateways ignore the startup search_path. This
    // database is freshly created exclusively for this test, so set its
    // default and reconnect the pool before exercising unqualified queries.
    await sql.unsafe(`alter database "${name}" set search_path to suypay`)
    await sql.end({ timeout: 2 })
    sql = postgres(raw, {
      max: 8,
      ssl: { rejectUnauthorized: true },
      connect_timeout: 5,
      idle_timeout: 5,
      connection: { search_path: 'suypay', statement_timeout: '10000', lock_timeout: '5000' },
      onnotice: () => {},
    })

    phase = 'migration constraints and cascade'
    await sql`insert into suypay.users (id, github_id) values ('u1', null), ('u2', null)`
    await sql`insert into suypay.email_credentials (user_id, email, password_hash) values ('u1', 'one@example.test', 'hash')`
    await assert.rejects(sql`insert into suypay.email_credentials (user_id, email, password_hash) values ('u2', ' One@example.test ', 'hash')`)
    await assert.rejects(sql`insert into suypay.email_credentials (user_id, email, password_hash) values ('u2', 'one@example.test', 'hash')`)
    await assert.rejects(sql`insert into suypay.email_credential_tokens (token_hash, user_id, purpose, expires_at) values ('bad', 'u1', 'reset', now())`)
    await sql`insert into suypay.email_credential_tokens (token_hash, user_id, purpose, expires_at) values (${ 'a'.repeat(64) }, 'u1', 'reset', now())`
    await assert.rejects(sql`insert into suypay.password_auth_queue (id, payload, attempts) values (${randomUUID()}, 'ciphertext', 6)`)
    await assert.rejects(sql`insert into suypay.password_auth_queue (id, payload, lease) values (${randomUUID()}, 'ciphertext', ${randomUUID()})`)
    await assert.rejects(sql`insert into suypay.password_auth_mail_budget (period, bucket, used) values ('day', now(), 0)`)
    await sql`delete from suypay.users where id = 'u1'`
    const [cascade] = await sql`select count(*)::int as n from suypay.email_credential_tokens`
    assert.equal(cascade.n, 0)

    phase = 'claim, skip locked and lease fencing'
    const store = postgresPasswordQueue(sql)
    const first = randomUUID()
    const second = randomUUID()
    await store.insert(first, 'ciphertext', 'first@example.test')
    await store.insert(second, 'ciphertext', 'second@example.test')
    let release!: () => void
    let locked!: () => void
    const ready = new Promise<void>(resolve => { locked = resolve })
    const gate = new Promise<void>(resolve => { release = resolve })
    const locker = sql.begin(async tx => {
      await tx`select id from password_auth_queue where id = ${first} for update`
      locked()
      await gate
    })
    try {
      await ready
      const claim = await store.claim(randomUUID())
      assert.equal(claim?.id, second)
      assert.equal(await store.start(second, randomUUID()), false)
      assert.equal(await store.start(second, claim!.lease), true)
      await store.finish(second, randomUUID())
      const [still] = await sql`select count(*)::int as n from password_auth_queue where id = ${second}`
      assert.equal(still.n, 1)
      await store.finish(second, claim!.lease)
    } finally {
      release()
      await locker
    }
    const claims = await Promise.all([store.claim(randomUUID()), store.claim(randomUUID())])
    assert.equal(claims.filter(Boolean).length, 1)
    assert.equal(claims.find(Boolean)?.id, first)
    await sql`update password_auth_queue set leased_until = clock_timestamp() - interval '1 second' where id = ${first}`
    assert.equal(await store.start(first, claims.find(Boolean)!.lease), false)
    const reclaimed = await store.claim(randomUUID())
    assert.equal(reclaimed?.id, first)
    await store.finish(first, reclaimed!.lease)

    phase = 'concurrent capacity'
    await sql`insert into password_auth_queue (id, payload)
      select md5(i::text)::uuid, 'ciphertext' from generate_series(1, ${PASSWORD_QUEUE_CAPACITY - 1}) i`
    const inserts = await Promise.allSettled([
      store.insert(randomUUID(), 'ciphertext', 'capacity-a@example.test'),
      store.insert(randomUUID(), 'ciphertext', 'capacity-b@example.test'),
    ])
    assert.equal(inserts.filter(result => result.status === 'fulfilled').length, 1)
    const [capacity] = await sql`select count(*)::int as n from password_auth_queue`
    assert.equal(capacity.n, PASSWORD_QUEUE_CAPACITY)

    phase = 'concurrent quota'
    const reserve = postgresPasswordMailBudget(sql, { minute: 9, day: 2, month: 2 })
    const reservations = await Promise.all(Array.from({ length: 6 }, () => reserve()))
    assert.equal(reservations.filter(result => result === null).length, 2)
    assert.equal(reservations.filter(result => result instanceof Date).length, 4)
    const buckets = await sql`select period, used from password_auth_mail_budget where period in ('day', 'month')`
    assert.equal(buckets.length, 2)
    assert.ok(buckets.every(row => row.used === 2))
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error && typeof error.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code)
      ? ` (${error.code})` : ''
    throw new Error(`Isolated PostgreSQL integration test failed during ${phase}${code}; no connection details are printed.`)
  } finally {
    if (sql) {
      try { await sql.end({ timeout: 2 }) } catch { /* Never print connection errors. */ }
    }
  }
})
