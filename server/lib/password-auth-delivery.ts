import { randomBytes } from 'node:crypto'
import type { Sql, TransactionSql } from 'postgres'
import { id, randomString, sha256 } from './ids.js'
import { openPasswordToken, sealPasswordToken, type PasswordMailRequest } from './password-auth-queue.js'

export type PreparedDelivery = { token: string } | null

async function assertLease(tx: TransactionSql, jobId: string, lease: string): Promise<void> {
  const [row] = await tx`select 1 from password_auth_queue
    where id = ${jobId} and lease = ${lease} and leased_until > clock_timestamp() and failed_at is null`
  if (!row) throw new Error('Password queue lease lost')
}

export function passwordRequestEligible(
  kind: PasswordMailRequest['kind'],
  credential: { verified: boolean; fresh: boolean } | null,
  conflict: boolean,
): boolean {
  if (conflict) return false
  return kind === 'register' ? !credential?.verified : !!credential?.verified && credential.fresh
}

// Preliminary decision avoids consuming scarce SMTP budget on ineligible jobs.
// Preparation repeats the checks transactionally after the reservation.
export function postgresPasswordEligibility(sql: Sql, key: Buffer) {
  return async (request: PasswordMailRequest, jobId: string, lease: string): Promise<boolean> => {
    return await sql.begin(async (tx) => {
      const [job] = await tx`select prepared, token_sealed, request_sequence from password_auth_queue
        where id = ${jobId} and lease = ${lease} and leased_until > clock_timestamp() for update`
      if (!job) throw new Error('Password queue lease lost')
      await tx`select pg_advisory_xact_lock(hashtextextended(${request.email}, 0))`
      const [credential] = await tx`select user_id, verified_at, password_reset_sequence < ${job.request_sequence}::bigint as request_is_fresh
        from email_credentials where email = ${request.email} for update`
      const [other] = await tx`select id from users where lower(btrim(email)) = ${request.email}
        and id <> ${credential?.user_id ?? ''} limit 1`
      await assertLease(tx, jobId, lease)
      if (!passwordRequestEligible(request.kind, credential
        ? { verified: !!credential.verified_at, fresh: !!credential.request_is_fresh } : null, !!other)) return false
      if (!job.prepared) return true
      if (!job.token_sealed) return false
      const token = openPasswordToken(jobId, job.token_sealed as string, key)
      const purpose = request.kind === 'register' ? 'verify' : 'reset'
      const [active] = await tx`select 1 from email_credential_tokens
        where token_hash = ${sha256(token)} and purpose = ${purpose}
          and consumed_at is null and expires_at > clock_timestamp()`
      return !!active
    }) as boolean
  }
}

/** SMTP may have accepted a message even when send throws. Never log errors. */
export function passwordDeliveryHandler(
  prepare: (request: PasswordMailRequest, jobId: string, lease: string) => Promise<PreparedDelivery>,
  send: (request: PasswordMailRequest, token: string) => Promise<void>,
) {
  return async (request: PasswordMailRequest, jobId: string, lease: string): Promise<void> => {
    const result = await prepare(request, jobId, lease)
    if (result) await send(request, result.token)
  }
}

/**
 * The locked queue row serializes preparation by job. Token ciphertext and
 * hash are committed together; a retry can only reuse the committed token.
 */
export function postgresPasswordPreparation(sql: Sql, key: Buffer) {
  return async (request: PasswordMailRequest, jobId: string, lease: string): Promise<PreparedDelivery> => {
    const freshToken = randomBytes(32).toString('hex')
    const sealed = await sql.begin(async (tx) => {
      const [job] = await tx`
        select prepared, token_sealed, request_sequence from password_auth_queue
        where id = ${jobId} and lease = ${lease} and leased_until > clock_timestamp()
        for update`
      if (!job) throw new Error('Password queue lease lost')
      // Shared with GitHub and password registration; serialize all decisions
      // for an address before taking credential row locks.
      await tx`select pg_advisory_xact_lock(hashtextextended(${request.email}, 0))`
      const [credential] = await tx`
        select user_id, verified_at, password_reset_sequence < ${job.request_sequence}::bigint as request_is_fresh
        from email_credentials where email = ${request.email} for update`
      await assertLease(tx, jobId, lease)
      if (job.prepared) return job.token_sealed as string | null
      let target: string | null = null
      let purpose: 'verify' | 'reset' = 'reset'
      const [other] = await tx`
        select id from users where lower(btrim(email)) = ${request.email}
          and id <> ${credential?.user_id ?? ''} limit 1`
      if (request.kind === 'register') {
        purpose = 'verify'
        if (passwordRequestEligible(request.kind, credential
          ? { verified: !!credential.verified_at, fresh: !!credential.request_is_fresh } : null, !!other)) {
          target = credential?.user_id as string | undefined ?? id('usr')
          if (!credential) {
            await assertLease(tx, jobId, lease)
            await tx`insert into users (id, github_id, login, name, email, email_verified)
              values (${target}, null, ${`email-${randomString(24)}`}, ${request.name}, ${request.email}, false)`
            await assertLease(tx, jobId, lease)
            await tx`insert into email_credentials (user_id, email, password_hash)
              values (${target}, ${request.email}, 'pending')`
          }
        }
      } else if (passwordRequestEligible(request.kind, credential
        ? { verified: !!credential.verified_at, fresh: !!credential.request_is_fresh } : null, !!other)) {
        target = credential.user_id as string
      }
      let result: string | null = null
      if (target) {
        result = sealPasswordToken(jobId, freshToken, key)
        const duration = purpose === 'verify' ? '24 hours' : '30 minutes'
        await assertLease(tx, jobId, lease)
        await tx`insert into email_credential_tokens (token_hash, user_id, purpose, expires_at)
          values (${sha256(freshToken)}, ${target}, ${purpose}, clock_timestamp() + ${duration}::interval)`
      }
      const updated = await tx`update password_auth_queue set prepared = true, token_sealed = ${result}
        where id = ${jobId} and lease = ${lease} and failed_at is null and leased_until > clock_timestamp() returning id`
      if (updated.length !== 1) throw new Error('Password queue lease lost')
      return result
    })
    if (!sealed) return null
    const token = openPasswordToken(jobId, sealed, key)
    // Avoid deliberately sending already consumed/expired links. A concurrent
    // consumption after this check is still possible and cannot be avoided by SMTP.
    const purpose = request.kind === 'register' ? 'verify' : 'reset'
    const [active] = await sql`select 1 from email_credential_tokens t
      join email_credentials ec on ec.user_id = t.user_id
      where t.token_hash = ${sha256(token)} and t.purpose = ${purpose}
        and t.consumed_at is null and t.expires_at > now()
        and exists (select 1 from password_auth_queue q where q.id = ${jobId}
          and q.lease = ${lease} and q.failed_at is null and q.leased_until > clock_timestamp())
        and not exists (select 1 from users u where lower(btrim(u.email)) = ec.email and u.id <> ec.user_id)`
    return active ? { token } : null
  }
}
