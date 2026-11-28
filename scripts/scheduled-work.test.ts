import assert from 'node:assert/strict'
import { test } from 'node:test'
import { executeReconciliation, executeWebhookRetries, type ReconciliationSteps } from '../server/services/scheduled-work.js'

test('reconciliation preserves its two-day window, organization order and all daily tasks', async () => {
  const seen: string[] = []
  const end = new Date('2026-11-13T05:00:00Z')
  const start = new Date('2026-11-11T05:00:00Z')
  const step = (name: string) => async () => { seen.push(name); return { name } }
  const steps: ReconciliationSteps = {
    organizations: async (since) => { assert.equal(since.toISOString(), start.toISOString()); return [{ org_id: 'one' }, { org_id: 'two' }] },
    reconcile: async (org, from, to) => { assert.equal(from.toISOString(), start.toISOString()); assert.equal(to, end); seen.push(org) },
    cycles: step('cycles'), refunds: step('refunds'), payouts: step('payouts'), appFees: step('appFees'),
    subaccounts: step('subaccounts'), disputes: step('disputes'), meds: step('meds'), billingDisputes: step('billingDisputes'), wallets: step('wallets'),
  }
  const result = await executeReconciliation(steps, end)
  assert.deepEqual(seen, ['one', 'two', 'cycles', 'refunds', 'payouts', 'appFees', 'subaccounts', 'disputes', 'meds', 'billingDisputes', 'wallets'])
  assert.equal(result.organizations, 2)
  assert.deepEqual(result.appFees, { name: 'appFees' })
  steps.refunds = async () => { throw new Error('refund failure') }
  await assert.rejects(executeReconciliation(steps, end), /refund failure/)
})

test('webhook job runs both retries and reports their counts', async () => {
  const seen: string[] = []
  const result = await executeWebhookRetries(async () => { seen.push('webhooks'); return { attempted: 3, succeeded: 2 } },
    async () => { seen.push('integrations'); return { attempted: 4 } })
  assert.deepEqual(seen, ['webhooks', 'integrations'])
  assert.deepEqual(result, { attempted: 3, succeeded: 2, integrations: { attempted: 4 } })
})
