import { sql } from '../lib/db.js'
import { retryDueDeliveries } from './events.js'
import { syncPendingRefunds } from './payments.js'
import { syncOpenPayouts } from './payouts.js'
import { retryFeeTransfers } from './appfees.js'
import { syncPendingSubaccounts } from './subaccounts.js'
import { defendOpenMeds, syncDisputes } from './disputes.js'
import { runReconciliation } from './reconcile.js'
import { runDueCycles } from './subscriptions.js'
import { retryDueIntegrations } from './integrations.js'
import { defendOpenPlatformBillingChargebacks } from './platform-finance.js'
import { reconcileWallets } from './wallets.js'
import { withJobLock, type BeginLock, type LockTransaction } from './job-lock.js'
import { executeReconciliation, executeWebhookRetries } from './scheduled-work.js'
import { WALLET_BAAS_PAUSED } from './payment-availability.js'

export type ScheduledJob = 'webhooks' | 'reconcile'

async function retryWebhooks() {
  return executeWebhookRetries(retryDueDeliveries, retryDueIntegrations)
}

async function reconcile() {
  return executeReconciliation({
    organizations: async (start) => sql<{ org_id: string }[]>`select distinct org_id from payments where created_at >= ${start}`,
    reconcile: runReconciliation,
    cycles: runDueCycles,
    refunds: syncPendingRefunds,
    payouts: syncOpenPayouts,
    appFees: retryFeeTransfers,
    subaccounts: syncPendingSubaccounts,
    disputes: syncDisputes,
    meds: defendOpenMeds,
    billingDisputes: defendOpenPlatformBillingChargebacks,
    wallets: WALLET_BAAS_PAUSED ? async () => ({ paused: true }) : reconcileWallets,
  })
}

export function runScheduledJob(job: ScheduledJob) {
  const work: (() => Promise<Record<string, unknown>>) | undefined = { webhooks: retryWebhooks, reconcile }[job]
  if (!work) throw new Error('Unknown scheduled job')
  const begin: BeginLock = async (fn) => await sql.begin((tx) => fn(tx as unknown as LockTransaction)) as Awaited<ReturnType<typeof fn>>
  return withJobLock(begin, job, work)
}
