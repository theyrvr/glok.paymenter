/**
 * Opt-in integration test. Reads only the isolated Neon configuration, creates
 * a fresh database per run, verifies TLS, and deliberately never drops it.
 * RUN_PASSWORD_AUTH_FLOW=1 node --import tsx --test scripts/password-auth-flow.integration.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import postgres from 'postgres'

test('password registration, verification, login and recovery on isolated PostgreSQL', {
  skip: process.env.RUN_PASSWORD_AUTH_FLOW !== '1', timeout: 120_000,
}, async () => {
  let admin: ReturnType<typeof postgres> | undefined
  let db: typeof import('../server/lib/db.js').sql | undefined
  let phase = 'isolated configuration'
  try {
    const config = JSON.parse(await readFile('/root/.config/sarah/neon-test.json', 'utf8'))
    const template = new URL(config.test_database_url)
    if (template.protocol !== 'postgresql:' || !template.hostname.endsWith('.neon.tech') ||
        template.hostname.includes('-pooler') || template.search || template.hash ||
        !/^\/sarah_test_[0-9a-f]{12,40}$/.test(template.pathname) ||
        template.pathname.slice(1) !== config.test_database_name) throw new Error()
    const name = `sarah_test_${randomBytes(12).toString('hex')}`
    const options = {
      max: 1, ssl: { rejectUnauthorized: true }, connect_timeout: 10, onnotice: () => {},
      types: { bigint: postgres.BigInt, date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x } },
    }
    // The supplied database is only a connection anchor, never modified.
    admin = postgres(template.toString(), options)
    phase = 'create new database'
    await admin.unsafe(`create database "${name}"`)
    await admin.end({ timeout: 2 })
    admin = undefined
    template.pathname = `/${name}`
    db = postgres(template.toString(), options)
    const [identity] = await db`select current_database() as name`
    assert.equal(identity.name, name)
    phase = 'isolated schema and migrations'
    await db`create schema suypay`
    await db`create table suypay.users (
      id text primary key, github_id text not null unique, login text,
      name text, email text, email_verified boolean
    )`
    await db`create table suypay.organizations (id text primary key, name text not null, slug text not null unique)`
    await db`create table suypay.memberships (org_id text references suypay.organizations(id),
      user_id text references suypay.users(id), role text not null)`
    await db.unsafe(await readFile(new URL('../server/db/migrations/20261209-email-credentials.sql', import.meta.url), 'utf8'))
    await db.unsafe(await readFile(new URL('../server/db/migrations/20261209-password-auth-queue.sql', import.meta.url), 'utf8'))
    await db.unsafe(`alter database "${name}" set search_path to suypay`)
    await db.end({ timeout: 2 })
    db = postgres(template.toString(), options)

    // Never inherit a production connection or network service configuration.
    process.env.DATABASE_URL = 'postgres://unused:unused@127.0.0.1:1/unused'
    process.env.NODE_ENV = 'test'
    delete process.env.VERCEL
    process.env.APP_URL = 'http://localhost:5173'
    process.env.DASH_URL = 'http://localhost:5173'
    delete process.env.COOKIE_DOMAIN
    process.env.EMAIL_PASSWORD_AUTH_ENABLED = 'true'
    process.env.EMAIL_PASSWORD_TRUSTED_IP_HEADER = 'x-real-ip'
    for (const key of ['OCI_EMAIL_SMTP_HOST', 'OCI_EMAIL_SMTP_USER', 'OCI_EMAIL_SMTP_PASSWORD',
      'OCI_EMAIL_FROM', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_HOSTNAMES']) process.env[key] = 'test'
    const key = randomBytes(32)
    process.env.EMAIL_PASSWORD_QUEUE_KEY = key.toString('base64')
    const counters = new Map<string, number>()
    const sessions = new Map<string, string>()
    const fakeRedis = {
      async eval(_script: string, _keys: number, k: string) {
        const n = (counters.get(k) ?? 0) + 1
        counters.set(k, n)
        return n
      },
      async set(k: string, v: string) { sessions.set(k, v); return 'OK' },
    }
    const { createPasswordAuthForTest, passwordAuth } = await import('../server/routes/password-auth.js')
    const { ApiError } = await import('../server/lib/errors.js')
    const { sha256 } = await import('../server/lib/ids.js')
    const { postgresPasswordQueue, processPasswordRequest } = await import('../server/lib/password-auth-queue.js')
    const { passwordDeliveryHandler, postgresPasswordEligibility, postgresPasswordPreparation } = await import('../server/lib/password-auth-delivery.js')
    const { postgresPasswordMailBudget } = await import('../server/lib/password-auth-budget.js')
    const app = createPasswordAuthForTest({
      sql: db, redis: () => fakeRedis as never,
      verifyChallenge: async (token, action) => token === `valid-${action}`,
    })
    const errorHandler = (error: Error, c: import('hono').Context) =>
      c.json({ error: error instanceof ApiError ? error.type : 'unexpected' }, error instanceof ApiError ? error.status : 500)
    app.onError(errorHandler)
    passwordAuth.onError(errorHandler)
    async function request(path: string, payload: Record<string, unknown>, target = app) {
      return target.request(`/${path}`, {
        method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'application/json', 'x-real-ip': '192.0.2.10' },
        body: JSON.stringify(payload),
      })
    }
    const email = 'person@example.test'
    const password = 'initial-password-123'
    const replacement = 'replacement-password-456'
    const sent: { kind: string; token: string }[] = []
    const store = postgresPasswordQueue(db)
    const eligible = postgresPasswordEligibility(db, key)
    const prepare = postgresPasswordPreparation(db, key)
    const reserve = postgresPasswordMailBudget(db, { minute: 9, day: 199, month: 2999 })
    const deliver = passwordDeliveryHandler(prepare, async (req, token) => { sent.push({ kind: req.kind, token }) })
    const work = () => processPasswordRequest(store, key, eligible, deliver, reserve)
    phase = 'production route remains closed'
    process.env.EMAIL_PASSWORD_AUTH_ENABLED = 'false'
    assert.equal((await request('register', {}, passwordAuth)).status, 503)
    process.env.EMAIL_PASSWORD_AUTH_ENABLED = 'true'
    phase = 'registration and simulated delivery'
    assert.equal((await request('register', { email, name: 'Pessoa', turnstile: 'invalid' })).status, 403)
    assert.equal((await request('register', { email, name: 'Pessoa', turnstile: 'valid-register' })).status, 200)
    assert.equal(await work(), 'processed')
    assert.equal(sent.length, 1)
    assert.equal(sent[0].kind, 'register')
    const verify = sent[0].token
    phase = 'verification and one-time token'
    assert.equal((await request('login', { email, password, turnstile: 'valid-login' })).status, 401)
    assert.equal((await request('verify', { token: verify, password, turnstile: 'valid-verify' })).status, 200)
    assert.equal((await request('verify', { token: verify, password, turnstile: 'valid-verify' })).status, 400)
    const [membership] = await db`select role from memberships`
    assert.equal(membership.role, 'owner')
    phase = 'login and session'
    const login = await request('login', { email, password, turnstile: 'valid-login' })
    assert.equal(login.status, 200)
    const cookie = login.headers.get('set-cookie')?.match(/suypay_session=([^;]+)/)?.[1]
    assert.ok(cookie)
    const session = JSON.parse(sessions.get(`sess:${sha256(cookie)}`)!)
    assert.equal(session.passwordVersion, 1)
    phase = 'forgot and simulated delivery'
    assert.equal((await request('forgot', { email, turnstile: 'valid-forgot' })).status, 200)
    assert.equal(await work(), 'processed')
    assert.equal(sent.length, 2)
    assert.equal(sent[1].kind, 'forgot')
    phase = 'reset, replay and invalidation'
    assert.equal((await request('reset', { token: sent[1].token, password: replacement, turnstile: 'valid-reset' })).status, 200)
    assert.equal((await request('reset', { token: sent[1].token, password: replacement, turnstile: 'valid-reset' })).status, 400)
    const [credential] = await db`select session_version from email_credentials where user_id = ${session.user}`
    assert.equal(credential.session_version, 2)
    assert.notEqual(session.passwordVersion, credential.session_version)
    assert.equal((await request('login', { email, password, turnstile: 'valid-login' })).status, 401)
    assert.equal((await request('login', { email, password: replacement, turnstile: 'valid-login' })).status, 200)
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error && typeof error.code === 'string' &&
      /^[A-Z0-9_]{1,40}$/.test(error.code) ? ` (${error.code})` : ''
    throw new Error(`Isolated auth flow failed during ${phase}${code}; connection details suppressed.`)
  } finally {
    if (admin) try { await admin.end({ timeout: 2 }) } catch {}
    if (db) try { await db.end({ timeout: 2 }) } catch {}
  }
})
