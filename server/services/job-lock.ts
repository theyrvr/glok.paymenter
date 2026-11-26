// A transaction-scoped advisory lock also works with a transaction-pooling Postgres proxy.
// All schedulers using the same database must use this same lock before starting a job.
export type LockTransaction = (strings: TemplateStringsArray, ...values: string[]) => PromiseLike<{ locked: boolean }[]>
export type BeginLock = <T>(fn: (tx: LockTransaction) => Promise<T>) => Promise<T>

export class JobAlreadyRunningError extends Error {
  constructor(job: string) {
    super(`Scheduled job already running: ${job}`)
    this.name = 'JobAlreadyRunningError'
  }
}

export async function withJobLock<T>(begin: BeginLock, job: string, work: () => Promise<T>): Promise<T> {
  return begin(async (tx) => {
    const [row] = await tx`select pg_try_advisory_xact_lock(hashtext(${'suypay:scheduled-job'}), hashtext(${job})) as locked`
    if (!row?.locked) throw new JobAlreadyRunningError(job)
    const result = await work()
    // Detect a lost lock connection before reporting success. This does not fence external side effects.
    await tx`select true as locked`
    return result
  })
}
