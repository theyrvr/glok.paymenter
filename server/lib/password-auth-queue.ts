import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import type { Sql } from 'postgres'

// This queue stores requests, not bearer tokens. Every valid request must take
// this same path, before looking up the address or deciding eligibility.
export type PasswordMailRequest =
  | { kind: 'register'; email: string; name: string }
  | { kind: 'forgot'; email: string }

type Job = { id: string; payload: string; lease: string }

// A single fixed value across all API instances, including failed/leased jobs.
export const PASSWORD_QUEUE_CAPACITY = 10_000

function aad(id: string, purpose: 'request' | 'token'): Buffer {
  return Buffer.from(`password-auth-${purpose}:v1:${id}`)
}

function checkKey(key: Buffer): void {
  if (key.length !== 32) throw new Error('Invalid password queue key')
}

function seal(id: string, purpose: 'request' | 'token', value: unknown, key: Buffer): string {
  checkKey(key)
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(aad(id, purpose))
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return ['v1', nonce.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.')
}

function open(id: string, purpose: 'request' | 'token', sealed: string, key: Buffer): unknown {
  checkKey(key)
  const parts = sealed.split('.')
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Invalid password queue payload')
  const nonce = Buffer.from(parts[1], 'base64url')
  const tag = Buffer.from(parts[2], 'base64url')
  if (nonce.length !== 12 || tag.length !== 16) throw new Error('Invalid password queue payload')
  const decipher = createDecipheriv('aes-256-gcm', key, nonce)
  decipher.setAAD(aad(id, purpose))
  decipher.setAuthTag(tag)
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64url')), decipher.final()]).toString('utf8'))
}

export function sealPasswordRequest(id: string, request: PasswordMailRequest, key: Buffer): string {
  return seal(id, 'request', request, key)
}

export function sealPasswordToken(id: string, token: string, key: Buffer): string {
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Error('Invalid password token')
  return seal(id, 'token', token, key)
}

export function openPasswordToken(id: string, sealed: string, key: Buffer): string {
  const token = open(id, 'token', sealed, key)
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw new Error('Invalid password token')
  return token
}

export function passwordQueueKey(): Buffer {
  const value = process.env.EMAIL_PASSWORD_QUEUE_KEY ?? ''
  if (!/^[A-Za-z0-9+/]{43}=$/.test(value)) throw new Error('Invalid password queue key')
  const key = Buffer.from(value, 'base64')
  if (key.length !== 32 || key.toString('base64') !== value) throw new Error('Invalid password queue key')
  return key
}

export function openPasswordRequest(id: string, sealed: string, key: Buffer): PasswordMailRequest {
  const value = open(id, 'request', sealed, key)
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid password queue payload')
  const record = value as Record<string, unknown>
  if (typeof record.email !== 'string' || record.email.length > 254 || !record.email) throw new Error('Invalid password queue payload')
  if (record.kind === 'forgot' && Object.keys(record).length === 2) return { kind: 'forgot', email: record.email }
  if (record.kind === 'register' && typeof record.name === 'string' && record.name.length > 0 && record.name.length <= 100 && Object.keys(record).length === 3) {
    return { kind: 'register', email: record.email, name: record.name }
  }
  throw new Error('Invalid password queue payload')
}

export interface PasswordQueueStore {
  insert(id: string, payload: string, email: string): Promise<void>
  claim(lease: string): Promise<Job | null>
  start(id: string, lease: string): Promise<boolean>
  defer(id: string, lease: string, until: Date): Promise<void>
  finish(id: string, lease: string): Promise<void>
  retry(id: string, lease: string): Promise<void>
  retryPreflight(id: string, lease: string): Promise<void>
}

/** A 503 on insert failure must be identical regardless of account existence. */
export async function enqueuePasswordRequest(store: PasswordQueueStore, request: PasswordMailRequest, key: Buffer): Promise<void> {
  const id = randomUUID()
  await store.insert(id, sealPasswordRequest(id, request, key), request.email)
}

/**
 * Process at most one request. The handler MUST be idempotent under overlapping
 * execution and retries, and must not log payloads, tokens or provider errors.
 * SMTP is inherently at-least-once: a crash after acceptance can duplicate mail.
 * Do not use until the handler and its token transaction have been reviewed.
 */
export async function processPasswordRequest(
  store: PasswordQueueStore,
  key: Buffer,
  eligible: (request: PasswordMailRequest, jobId: string, lease: string) => Promise<boolean>,
  handle: (request: PasswordMailRequest, jobId: string, lease: string) => Promise<void>,
  reserve: () => Promise<Date | null>,
): Promise<'empty' | 'processed' | 'retry' | 'deferred'> {
  const lease = randomUUID()
  const job = await store.claim(lease)
  if (!job) return 'empty'
  let request: PasswordMailRequest
  try {
    request = openPasswordRequest(job.id, job.payload, key)
    if (!await eligible(request, job.id, lease)) {
      await store.finish(job.id, lease)
      return 'processed'
    }
  } catch {
    await store.retryPreflight(job.id, lease)
    return 'retry'
  }
  let next: Date | null
  try {
    next = await reserve()
  } catch {
    // No quota decision means no SMTP and no delivery attempt.
    await store.defer(job.id, lease, new Date(Date.now() + 60_000))
    return 'deferred'
  }
  if (next) {
    await store.defer(job.id, lease, next)
    return 'deferred'
  }
  // Conservatively count after reservation, before preparation/SMTP. A crash
  // after this point may consume an attempt even without an SMTP submission.
  if (!await store.start(job.id, lease)) return 'deferred'
  try {
    await handle(request, job.id, lease)
  } catch {
    await store.retry(job.id, lease)
    return 'retry'
  }
  await store.finish(job.id, lease)
  return 'processed'
}

/** Uses the existing pool only when explicitly constructed and called. */
export function postgresPasswordQueue(sql: Sql): PasswordQueueStore {
  return {
    async insert(id, payload, email) {
      await sql.begin(async (tx) => {
        // A new READ COMMITTED snapshot after the lock sees prior committed inserts.
        await tx`set transaction isolation level read committed`
        // Same transaction-scoped address lock as verification/reset. Acquire
        // before capacity lock; no database account lookup on this path.
        await tx`select pg_advisory_xact_lock(hashtextextended(${email}, 0))`
        await tx`select pg_advisory_xact_lock(hashtextextended('password-auth-queue-capacity-v1', 0))`
        const [row] = await tx`select count(*) as total from password_auth_queue`
        if (Number(row.total) >= PASSWORD_QUEUE_CAPACITY) throw new Error('Password queue unavailable')
        await tx`insert into password_auth_queue (id, payload) values (${id}, ${payload})`
      })
    },
    async claim(lease) {
      const [row] = await sql`
        with candidate as (
          select id from password_auth_queue
          where failed_at is null and available_at <= now()
            and (leased_until is null or leased_until < now()) and attempts < 5 and preflight_failures < 5
          order by available_at, created_at, id
          for update skip locked limit 1
        )
        update password_auth_queue q
        set lease = ${lease}, leased_until = now() + interval '2 minutes'
        from candidate where q.id = candidate.id
        returning q.id, q.payload`
      return row ? { id: row.id as string, payload: row.payload as string, lease } : null
    },
    async start(id, lease) {
      const rows = await sql`update password_auth_queue set attempts = attempts + 1
        where id = ${id} and lease = ${lease} and failed_at is null and leased_until > clock_timestamp()
          and attempts < 5 returning id`
      return rows.length === 1
    },
    async defer(id, lease, until) {
      await sql`update password_auth_queue set lease = null, leased_until = null,
        available_at = ${until}
        where id = ${id} and lease = ${lease} and leased_until > clock_timestamp()`
    },
    async finish(id, lease) {
      await sql`delete from password_auth_queue where id = ${id} and lease = ${lease} and leased_until > clock_timestamp()`
    },
    async retry(id, lease) {
      await sql`
        update password_auth_queue set lease = null, leased_until = null,
          failed_at = case when attempts >= 5 then clock_timestamp() else null end,
          available_at = now() + interval '1 minute' * least(16, power(2, attempts - 1))
        where id = ${id} and lease = ${lease} and leased_until > clock_timestamp()`
    },
    async retryPreflight(id, lease) {
      await sql`
        update password_auth_queue set lease = null, leased_until = null,
          preflight_failures = preflight_failures + 1,
          failed_at = case when preflight_failures + 1 >= 5 then clock_timestamp() else null end,
          available_at = clock_timestamp() + interval '1 minute' * least(16, power(2, preflight_failures))
        where id = ${id} and lease = ${lease} and leased_until > clock_timestamp() and preflight_failures < 5`
    },
  }
}
