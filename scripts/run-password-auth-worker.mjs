#!/usr/bin/env node
// Run separately from all financial jobs, after building the API. No secrets in logs.
try {
  const { runPasswordAuthWorker } = await import('../dist/api/server/services/password-auth-worker.js')
  const { sql } = await import('../dist/api/server/lib/db.js')
  try {
    await runPasswordAuthWorker()
  } finally {
    await sql.end({ timeout: 5 })
  }
} catch {
  console.error('[password-worker] failed')
  process.exitCode = 1
}
