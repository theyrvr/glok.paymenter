import type { Sql } from 'postgres'
import { PASSWORD_QUEUE_CAPACITY } from './password-auth-queue.js'

export type QueueStats = { total: number; failed: number }

export function queueAlert(stats: QueueStats): string | null {
  if (stats.failed === 0 && stats.total < PASSWORD_QUEUE_CAPACITY * 0.8) return null
  return `[password-worker] backlog=${stats.total} failed=${stats.failed} capacity=${PASSWORD_QUEUE_CAPACITY}`
}

export function postgresPasswordMaintenance(sql: Sql) {
  return {
    async markAbandoned(): Promise<void> {
      // A fifth attempt may crash before retry() marks it. Fencing the old
      // lease prevents the old worker from deleting or mutating this row.
      await sql`
        with candidates as (
          select id from password_auth_queue
          where (attempts = 5 or preflight_failures = 5) and failed_at is null
            and (leased_until is null or leased_until < clock_timestamp())
          order by created_at, id for update skip locked limit 100
        )
        update password_auth_queue q set failed_at = clock_timestamp(), lease = null, leased_until = null
        from candidates where q.id = candidates.id`
    },
    async stats(): Promise<QueueStats> {
      const [row] = await sql`
        select count(*)::int as total, count(*) filter (where failed_at is not null)::int as failed
        from password_auth_queue`
      return { total: Number(row.total), failed: Number(row.failed) }
    },
    async purgeFailed(): Promise<void> {
      // Only terminal rows, retained for at least seven days. Never pending,
      // deferred, or leased rows; batch size bounds transaction work.
      await sql`
        with candidates as (
          select id from password_auth_queue
          where failed_at < clock_timestamp() - interval '7 days'
            and (attempts = 5 or preflight_failures = 5) and lease is null and leased_until is null
          order by failed_at, id for update skip locked limit 100
        )
        delete from password_auth_queue q using candidates where q.id = candidates.id`
    },
    async purgeTokens(): Promise<void> {
      await sql`
        with candidates as (
          select token_hash from email_credential_tokens
          where expires_at <= clock_timestamp() or consumed_at is not null
          order by expires_at, token_hash for update skip locked limit 100
        )
        delete from email_credential_tokens t using candidates c where t.token_hash = c.token_hash`
    },
    async purgeBudget(): Promise<void> {
      await sql.begin(async (tx) => {
        // Same lock as reservation. Keep two days/months of history as a
        // conservative buffer; current UTC buckets can never be selected.
        await tx`select pg_advisory_xact_lock(hashtextextended('password-auth-mail-budget-v1', 0))`
        await tx`
          with candidates as (
            select period, bucket from password_auth_mail_budget
            where (period in ('minute', 'day') and bucket < clock_timestamp() - interval '2 days')
               or (period = 'month' and bucket < (date_trunc('month', clock_timestamp() at time zone 'UTC') - interval '2 months') at time zone 'UTC')
            order by bucket, period for update skip locked limit 100
          )
          delete from password_auth_mail_budget b using candidates c
          where b.period = c.period and b.bucket = c.bucket`
      })
    },
  }
}
