// The same job bodies are used by Vercel's authenticated routes and the standalone systemd runner.
type Organizations = { org_id: string }[]
type Step = () => Promise<unknown>

export interface ReconciliationSteps {
  organizations: (start: Date) => Promise<Organizations>
  reconcile: (org: string, start: Date, end: Date) => Promise<unknown>
  cycles: Step
  refunds: Step
  payouts: Step
  appFees: Step
  subaccounts: Step
  disputes: Step
  meds: Step
  billingDisputes: Step
  wallets: Step
}

export async function executeReconciliation(steps: ReconciliationSteps, end = new Date()) {
  const start = new Date(end.getTime() - 2 * 86400_000)
  const organizations = await steps.organizations(start)
  for (const org of organizations) await steps.reconcile(org.org_id, start, end)
  const cycles = await steps.cycles()
  const refunds = await steps.refunds()
  const payouts = await steps.payouts()
  const appFees = await steps.appFees()
  const subaccounts = await steps.subaccounts()
  const disputes = await steps.disputes()
  const meds = await steps.meds()
  const billingDisputes = await steps.billingDisputes()
  const wallets = await steps.wallets()
  return { organizations: organizations.length, cycles, refunds, payouts, appFees, subaccounts, disputes, meds, billingDisputes, wallets }
}

export async function executeWebhookRetries(deliveries: () => Promise<Record<string, unknown>>, integrations: Step) {
  return { ...(await deliveries()), integrations: await integrations() }
}
