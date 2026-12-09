import type { Sql } from 'postgres'

export type PasswordMailLimits = { minute: number; day: number; month: number }

export function passwordMailLimits(): PasswordMailLimits {
  const read = (name: string, maximum: number) => {
    const value = process.env[name] ?? ''
    if (!/^[1-9][0-9]*$/.test(value)) throw new Error('Invalid password mail budget')
    const parsed = Number(value)
    if (!Number.isSafeInteger(parsed) || parsed >= maximum) throw new Error('Invalid password mail budget')
    return parsed
  }
  return {
    minute: read('EMAIL_PASSWORD_MAIL_PER_MINUTE', 10),
    day: read('EMAIL_PASSWORD_MAIL_PER_DAY', 200),
    month: read('EMAIL_PASSWORD_MAIL_PER_MONTH', 3000),
  }
}

/** null = reserved; Date = next opportunity. Never refund a reservation. */
export function postgresPasswordMailBudget(sql: Sql, limits: PasswordMailLimits) {
  return async (): Promise<Date | null> => {
    return await sql.begin(async (tx) => {
      // Single transaction lock serializes all worker instances, including the
      // initial creation of new buckets. The budget only covers this worker.
      await tx`select pg_advisory_xact_lock(hashtextextended('password-auth-mail-budget-v1', 0))`
      const [clock] = await tx`
        with clock as (select clock_timestamp() at time zone 'UTC' as t)
        select
          date_trunc('minute', t) at time zone 'UTC' as minute,
          date_trunc('day', t) at time zone 'UTC' as day,
          date_trunc('month', t) at time zone 'UTC' as month,
          (date_trunc('minute', t) + interval '1 minute') at time zone 'UTC' as next_minute,
          (date_trunc('day', t) + interval '1 day') at time zone 'UTC' as next_day,
          (date_trunc('month', t) + interval '1 month') at time zone 'UTC' as next_month
        from clock`
      const periods = ['minute', 'day', 'month'] as const
      let next = 0
      for (const period of periods) {
        const [row] = await tx`select used from password_auth_mail_budget where period = ${period} and bucket = ${clock[period]}`
        if (Number(row?.used ?? 0) >= limits[period]) next = Math.max(next, (clock[`next_${period}`] as Date).getTime())
      }
      if (next) return new Date(next)
      for (const period of periods) {
        await tx`insert into password_auth_mail_budget (period, bucket, used) values (${period}, ${clock[period]}, 1)
          on conflict (period, bucket) do update set used = password_auth_mail_budget.used + 1`
      }
      return null
    }) as Date | null
  }
}
