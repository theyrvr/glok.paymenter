#!/usr/bin/env node
// Run compiled jobs directly, in the service's own environment. No HTTP or cron secret is involved.
import { pathToFileURL } from 'node:url'

const api = async (job) => {
  const [{ runScheduledJob }, { sql }, redisModule] = await Promise.all([
    import('../dist/api/server/services/scheduled-jobs.js'),
    import('../dist/api/server/lib/db.js'),
    import('../dist/api/server/lib/redis.js'),
  ])
  return { run: () => runScheduledJob(job), close: async () => { redisModule.closeRedis?.(); await sql.end({ timeout: 5 }) } }
}
const vault = async (job) => {
  const [{ purgeVault, purgeExpiredCvcs }, { sql }] = await Promise.all([
    import('../dist/vault/purge.js'), import('../dist/vault/db.js'),
  ])
  return { run: job === 'vault-purge' ? purgeVault : purgeExpiredCvcs, close: () => sql.end({ timeout: 5 }) }
}
const loaders = { webhooks: api, reconcile: api, 'vault-purge': vault, 'vault-cvc-purge': vault }

export async function runCron(job, available = loaders) {
  if (!Object.hasOwn(available, job)) throw new Error('Usage: node scripts/run-cron.mjs webhooks|reconcile|vault-purge|vault-cvc-purge')
  const task = await available[job](job)
  let result
  try {
    result = await task.run()
  } catch (error) {
    try { await task.close() } catch (closeError) {
      throw new AggregateError([error, closeError], 'Scheduled job and resource cleanup both failed')
    }
    throw error
  }
  await task.close()
  return result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Expected exactly one scheduled job')
    await runCron(process.argv[2])
    console.log(`[scheduler] ${process.argv[2]} completed`)
  } catch (error) {
    // Error messages may contain database URLs, provider payloads or credentials.
    const name = typeof error?.name === 'string' && /^[a-zA-Z0-9_]{1,60}$/.test(error.name) ? error.name : 'Error'
    console.error(`[scheduler] job failed (${name})`)
    process.exitCode = 1
  }
}
