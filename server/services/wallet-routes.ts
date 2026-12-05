import { sql } from '../lib/db.js'
import type { Method } from '../providers/types.js'
import type { AccountRow, Mode } from './routing.js'
import { walletBaasReadiness } from './wallet-baas.js'

/**
 * An account-shaped view of a private Carteira route. It is never written to
 * provider_accounts and is only used internally by routing/payment services.
 * `credentials` remains encrypted with the wallet row's AAD; contextFor()
 * recognizes wallet_id and opens it with the matching wallet secret binding.
 */
export type WalletRouteAccount = AccountRow & {
  account_kind: 'wallet'
  wallet_id: string
  baas_account_id: string
}

type WalletRouteDbRow = {
  id: string
  wallet_id: string
  org_id: string
  mode: Mode
  provider: 'asaas'
  label: string
  enabled: boolean
  priority: number
  methods: string[]
  fees: Record<string, unknown>
  created_at: Date
  credentials: string
  baas_account_id: string
}

const environmentFor = (mode: Mode) => mode === 'live' ? 'production' as const : 'sandbox' as const

function rowToAccount(row: WalletRouteDbRow): WalletRouteAccount {
  return {
    id: row.id,
    org_id: row.org_id,
    provider: row.provider,
    label: row.label,
    environment: environmentFor(row.mode),
    credentials: row.credentials,
    methods: row.methods as Method[],
    fees: row.fees as AccountRow['fees'],
    priority: row.priority,
    enabled: row.enabled,
    // Wallet BaaS events use one isolated ingress endpoint, never the generic
    // merchant account URL. These placeholders satisfy the shared AccountRow
    // shape and are never exposed.
    webhook_secret: '',
    checkout: 'suypay',
    pix_automatic_status: 'unavailable',
    created_at: row.created_at,
    account_kind: 'wallet',
    wallet_id: row.wallet_id,
    baas_account_id: row.baas_account_id,
  }
}

const activeEntitlement = sql`
  exists (
    select 1 from wallet_subscriptions ws
    where ws.org_id = w.org_id
      and (
        ws.status = 'active'
        or (ws.status = 'past_due' and ws.grace_until > now())
        or (ws.status = 'canceled' and ws.ends_at > now())
      )
      and (ws.starts_at is null or ws.starts_at <= now())
      and (ws.ends_at is null or ws.ends_at > now())
  )`

/**
 * Routes currently eligible for new charges. Both explicit owner enablement
 * and an active Carteira entitlement are required. A provider-reported balance
 * hold also takes the route out until that hold is explicitly released.
 */
export async function walletRouteAccounts(orgId: string, mode: Mode) {
  if (mode === 'live' && !walletBaasReadiness(mode).ready) return []
  const rows = await sql<WalletRouteDbRow[]>`
    select r.id, r.wallet_id, r.org_id, r.mode, r.provider, r.label, r.enabled,
      r.priority, r.methods, r.fees, r.created_at, w.credentials,
      w.provider_account_id as baas_account_id
    from wallet_routing_accounts r
    join wallets w on w.id = r.wallet_id
    where r.org_id = ${orgId} and r.mode = ${mode}
       and r.enabled
       and w.status = 'approved'
       and w.blocked_at is null
       and w.credentials is not null
      and ${activeEntitlement}
    order by r.priority, r.created_at`
  return rows.map(rowToAccount)
}

/**
 * Load a route which already received a payment. New charges require
 * `walletRouteAccounts`; settlement/refund/sync still need access when a user
 * turns routing off afterwards.
 */
export async function walletRouteAccount(routeId: string, orgId?: string) {
  const [row] = await sql<WalletRouteDbRow[]>`
    select r.id, r.wallet_id, r.org_id, r.mode, r.provider, r.label, r.enabled,
      r.priority, r.methods, r.fees, r.created_at, w.credentials,
      w.provider_account_id as baas_account_id
    from wallet_routing_accounts r
    join wallets w on w.id = r.wallet_id
    where r.id = ${routeId}
      ${orgId ? sql`and r.org_id = ${orgId}` : sql``}
      and w.credentials is not null
    limit 1`
  return row ? rowToAccount(row) : null
}

/** Dashboard-safe description of the private route: never credentials or IDs from Asaas. */
export async function walletRoutingAccountSnapshot(orgId: string, mode: Mode) {
  const [row] = await sql`
    select r.id, r.label, r.enabled, r.priority, r.methods, w.status, w.kyc_status
    from wallet_routing_accounts r join wallets w on w.id = r.wallet_id
    where r.org_id = ${orgId} and r.mode = ${mode}
    limit 1`
  return row ? {
    id: row.id,
    label: row.label,
    enabled: row.enabled,
    priority: row.priority,
    methods: row.methods,
    status: row.status,
    kyc_status: row.kyc_status,
  } : null
}

export const isWalletRoute = (account: AccountRow): account is WalletRouteAccount =>
  (account as Partial<WalletRouteAccount>).account_kind === 'wallet'
