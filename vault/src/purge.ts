import { audit } from './audit.js'
import { sql } from './db.js'

export const purgeCvcs = () => sql`update cards set cvc_enc = null, cvc_expires_at = null where cvc_enc is not null and cvc_expires_at <= now() returning id`

/** Frequent standalone cleanup, including when the vault is idle. */
export async function purgeExpiredCvcs() {
  const cvcs = await purgeCvcs()
  if (cvcs.length) await audit('cvc.purge', 'cron', true, { detail: `${cvcs.length} cvc erased` })
  return { cvc_erased: cvcs.length }
}

/** Daily retention cleanup; also used by the Vercel cron route. */
export async function purgeVault() {
  const cvcs = await purgeCvcs()
  await sql`delete from nonces where expires_at < now()`
  await sql`delete from rate_limits where window_start < now() - interval '1 hour'`
  await sql`delete from audit where at < now() - interval '400 days'`
  await audit('cvc.purge', 'cron', true, { detail: `${cvcs.length} cvc erased` })
  return { cvc_erased: cvcs.length }
}
