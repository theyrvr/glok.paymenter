import type { Context, MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import { sql } from './lib/db.js'
import { ApiError } from './lib/errors.js'
import { sha256 } from './lib/ids.js'
import { redis } from './lib/redis.js'
import type { Mode } from './services/routing.js'
import { forget, memo } from './lib/memo.js'
import { SUSPENDED } from './services/risk.js'
import { requireBillingFeature, type BillingFeature } from './services/billing.js'

export type Role = 'owner' | 'admin' | 'developer' | 'finance' | 'member' | 'viewer'
export const ROLES: Role[] = ['owner', 'admin', 'developer', 'finance', 'member', 'viewer']

/**
 * What someone can do, by role. Apps and restricted keys get a few of these (see SCOPE_PERMS); the dashboard
 * shows and hides the same things with a copy of this table (apps/web/src/lib/perms.ts).
 */
export type Permission =
  | 'self'                // see the company itself: name, team, providers list
  | 'payments.read'       // payments, customers, Pix Automático, disputes, dashboards
  | 'payments.own'        // only the charges this key or app created (restricted keys, apps)
  | 'charges.create'      // create, cancel, follow and simulate a one-off charge
  | 'payments.create'     // the rest of selling: Pix Automático
  | 'payments.refund'     // give money back: refunds, cancel a Pix Automático
  | 'disputes.respond'
  | 'payouts.read'        // balances, payouts, subaccounts
  | 'payouts.create'      // send money to saved destinations, withdraw from subaccounts
  | 'payouts.settings'    // which Pix keys may receive money, payouts by API: owner only
  | 'subaccounts.manage'
  | 'accounts.manage'     // connected accounts and routing rules
  | 'reconciliation.run'
  | 'developers.read'     // keys, webhooks (with their secrets), event log, OAuth apps
  | 'developers.manage'
  | 'apps.authorize'      // let a third-party app into the company, or take it out
  | 'team.manage'
  | 'org.manage'

const ALL: Permission[] = [
  'self', 'payments.read', 'payments.own', 'charges.create', 'payments.create', 'payments.refund', 'disputes.respond', 'payouts.read', 'payouts.create',
  'payouts.settings', 'subaccounts.manage', 'accounts.manage', 'reconciliation.run', 'developers.read', 'developers.manage', 'apps.authorize', 'team.manage', 'org.manage',
]
const SELL: Permission[] = ['self', 'payments.read', 'charges.create', 'payments.create']

export const ROLE_PERMS: Record<Role, Permission[]> = {
  owner: ALL,
  admin: ALL.filter((p) => p !== 'payouts.settings'),
  developer: [...SELL, 'developers.read', 'developers.manage'],
  finance: [...SELL, 'payments.refund', 'disputes.respond', 'payouts.read', 'payouts.create', 'subaccounts.manage', 'reconciliation.run'],
  member: SELL,
  viewer: ['self', 'payments.read', 'payouts.read'],
}

/** A full API key does everything a dashboard admin does, except the things that are about people and the owner's money rules */
const FULL_KEY: Permission[] = ALL.filter((p) => !['self', 'payouts.settings', 'team.manage', 'org.manage', 'apps.authorize'].includes(p))

/** What an OAuth app may ask for. "charges" alone is the restricted key's power: create charges, see only its own. */
export const OAUTH_SCOPES = ['charges', 'payments.read', 'refunds'] as const
export type OAuthScope = typeof OAUTH_SCOPES[number]
export const SCOPE_PERMS: Record<OAuthScope, Permission[]> = {
  charges: ['charges.create', 'payments.own'],
  'payments.read': ['payments.read'],
  refunds: ['payments.refund'],
}

export interface AuthCtx {
  orgId: string
  mode: Mode
  role: Role
  userId?: string
  apiKeyId?: string
  /** OAuth: the app acting for the company, and its grant */
  appId?: string
  grantId?: string
  via: 'session' | 'api_key' | 'oauth'
  /** API keys only. "charges": create and read charges, nothing else */
  scope?: 'full' | 'charges'
  perms: Set<Permission>
}

export const can = (a: Pick<AuthCtx, 'perms'>, p: Permission) => a.perms.has(p)
/** Restricted callers only see the charges they made */
export const ownOnly = (a: AuthCtx) => !a.perms.has('payments.read') && a.perms.has('payments.own')
/** Who did it, as stored in created_by / requested_by */
export const actorOf = (a: AuthCtx) => (a.via === 'oauth' ? `app:${a.appId}` : a.via === 'api_key' ? `key:${a.apiKeyId}` : `user:${a.userId}`)

export type AppEnv = { Variables: { auth: AuthCtx } }

export const SESSION_COOKIE = 'suypay_session'
export const SESSION_TTL = 30 * 86400

export async function sessionUser(c: Context): Promise<string | null> {
  const token = getCookie(c, SESSION_COOKIE)
  if (!token) return null
  const value = await redis().get(`sess:${sha256(token)}`)
  if (!value || !value.startsWith('{')) return value
  try {
    const session = JSON.parse(value) as { user?: unknown; passwordVersion?: unknown }
    if (typeof session.user !== 'string' || !Number.isSafeInteger(session.passwordVersion)) return null
    const [credential] = await sql`
      select ec.session_version from email_credentials ec
      where ec.user_id = ${session.user} and ec.verified_at is not null
        and not exists (
          select 1 from users u where lower(btrim(u.email)) = ec.email and u.id <> ec.user_id
        )`
    return credential && credential.session_version === session.passwordVersion ? session.user : null
  } catch {
    return null
  }
}

/** API key: "Authorization: Bearer suy_test_..." — org + mode come from the key. glk_ keys were made before the rename and still work. */
export async function resolveApiKey(raw: string): Promise<AuthCtx | null> {
  const m = /^(?:suy|glk)_(test|live)_[A-Za-z0-9]{32}$/.exec(raw)
  if (!m) return null
  const hash = sha256(raw)
  const [k] = await sql`select id, org_id, mode, scope from api_keys where hash = ${hash} and revoked_at is null`
  if (!k) return null
  // touch last_used_at at most once a minute
  touch(`keytouch:${k.id}`, () => sql`update api_keys set last_used_at = now() where id = ${k.id}`)
  const scope = k.scope === 'charges' ? 'charges' : 'full'
  return { orgId: k.org_id, mode: k.mode, role: 'admin', apiKeyId: k.id, via: 'api_key', scope, perms: new Set(scope === 'charges' ? SCOPE_PERMS.charges : FULL_KEY) }
}

/**
 * "Last used" of a key or app, at most once a minute, off the request's path: the answer never waits for it.
 */
function touch(flag: string, write: () => Promise<unknown>) {
  void redis().set(flag, '1', 'EX', 60, 'NX').then((first) => (first ? write() : null)).catch(() => null)
}

/** An API key (suy_test_/suy_live_) or an OAuth access token (suy_oat_) */
export async function resolveBearer(raw: string, wantedMode?: string | null): Promise<AuthCtx | null> {
  if (/^(suy|glk)_oat_/.test(raw)) return resolveAccessToken(raw, wantedMode)
  return resolveApiKey(raw)
}

/**
 * OAuth access token. The company and the app come from the grant; the mode from Sarah-Mode (or legacy SuyPay-Mode), limited to the modes the
 * company allowed (live when allowed and not asked otherwise, since a bot in production means real sales).
 */
async function resolveAccessToken(raw: string, wantedMode?: string | null): Promise<AuthCtx | null> {
  if (!/^(?:suy|glk)_oat_[A-Za-z0-9]{40}$/.test(raw)) return null
  const [t] = await sql`
    select t.grant_id, g.org_id, g.app_id, g.scopes, g.modes, a.scopes as app_scopes from oauth_tokens t
    join oauth_grants g on g.id = t.grant_id join oauth_apps a on a.id = g.app_id
    where t.hash = ${sha256(raw)} and t.kind = 'access' and t.revoked_at is null and t.expires_at > now()
      and g.revoked_at is null and a.disabled_at is null`
  if (!t) return null
  const modes: string[] = t.modes
  const mode = wantedMode === 'test' || wantedMode === 'live' ? wantedMode : modes.includes('live') ? 'live' : 'test'
  if (!modes.includes(mode)) throw new ApiError(403, 'permission', `A empresa não liberou este app no modo ${mode === 'live' ? 'real' : 'de teste'}.`, { code: 'mode_not_granted' })
  touch(`granttouch:${t.grant_id}`, () => sql`update oauth_grants set last_used_at = now() where id = ${t.grant_id}`)
  // a scope the developer later removed from the app stops working at once, even in old authorizations
  const scopes = (t.scopes as OAuthScope[]).filter((s) => (t.app_scopes as string[]).includes(s))
  const perms = new Set<Permission>(scopes.flatMap((s) => SCOPE_PERMS[s] ?? []))
  return { orgId: t.org_id, mode: mode as Mode, role: 'member', appId: t.app_id, grantId: t.grant_id, via: 'oauth', perms }
}

type Rule = [method: string, path: RegExp, perms: Permission[]]
type BillingRule = [method: string, path: RegExp, feature: BillingFeature]
const ID = '[\\w-]+'
const r = (method: string, path: string, ...perms: Permission[]): Rule => [method, new RegExp(`^${path.replace(/:id/g, ID)}$`), perms]
const bill = (method: string, path: string, feature: BillingFeature): BillingRule => [method, new RegExp(`^${path.replace(/:id/g, ID)}$`), feature]

/**
 * Every route of /api/v1 and what it needs (any one of the listed permissions). A route missing here answers 403 to
 * everyone: a new endpoint is closed until someone decides who may use it.
 */
const RULES: Rule[] = [
  r('GET', '/stream', 'payments.read'),
  r('POST', '/orgs', 'self'), r('GET', '/orgs/current', 'self'), r('PATCH', '/orgs/current', 'org.manage'),
  r('PUT', '/orgs/current/logo', 'org.manage'), r('DELETE', '/orgs/current/logo', 'org.manage'),
  r('GET', '/billing/plan', 'self'), r('POST', '/billing/checkout', 'org.manage'), r('POST', '/billing/cancel', 'org.manage'),
  // Carteira is a separate BaaS product: its KYC, subscription and private
  // route never use merchant connection endpoints or a merchant API key.
  r('GET', '/wallet', 'payouts.read'), r('GET', '/wallet/balance', 'payouts.read'),
  r('POST', '/wallet', 'org.manage'), r('POST', '/wallet/sync', 'payouts.read'),
  r('GET', '/wallet/onboarding-link', 'payouts.settings'), r('PATCH', '/wallet/routing', 'accounts.manage'),
  r('POST', '/wallet/billing/checkout', 'org.manage'), r('POST', '/wallet/billing/cancel', 'org.manage'),
  r('GET', '/wallet/payouts', 'payouts.read'), r('POST', '/wallet/payouts', 'payouts.create'), r('POST', '/wallet/payouts/:id/sync', 'payouts.read'),
  r('GET', '/wallet/payout-destinations', 'payouts.read'), r('POST', '/wallet/payout-destinations', 'payouts.settings'),
  r('DELETE', '/wallet/payout-destinations/:id', 'payouts.settings'),
  r('GET', '/wallet/payout-settings', 'payouts.read'), r('PATCH', '/wallet/payout-settings', 'payouts.settings'),
  r('GET', '/wallet/(movements|holds)', 'payouts.read'), r('GET', '/wallet/disputes', 'payments.read'),
  r('PATCH', '/wallet/disputes/:id/draft', 'disputes.respond'),
  r('GET', '/risk', 'payments.read'), r('PATCH', '/risk/settings', 'org.manage'),
  r('GET', '/risk/blocks', 'org.manage'), r('POST', '/risk/blocks', 'org.manage'), r('DELETE', '/risk/blocks/:id', 'org.manage'),
  r('GET', '/orgs/current/members', 'self'), r('PATCH', '/orgs/current/members/:id', 'team.manage'), r('DELETE', '/orgs/current/members/:id', 'team.manage'),
  r('POST', '/orgs/current/leave', 'self'),
  r('GET', '/orgs/current/invites', 'team.manage'), r('POST', '/orgs/current/invites', 'team.manage'), r('DELETE', '/orgs/current/invites/:id', 'team.manage'),
  r('GET', '/providers', 'self', 'payments.read'), r('POST', '/providers/:id/fees/preview', 'accounts.manage'),
  r('GET', '/provider-accounts', 'payments.read'), r('POST', '/provider-accounts', 'accounts.manage'), r('PUT', '/provider-accounts/order', 'accounts.manage'),
  r('POST', '/provider-accounts/:id/fees/preview', 'accounts.manage'), r('PATCH', '/provider-accounts/:id', 'accounts.manage'),
  r('DELETE', '/provider-accounts/:id', 'accounts.manage'), r('POST', '/provider-accounts/:id/verify', 'accounts.manage'),
  r('POST', '/provider-accounts/:id/webhook/sync', 'accounts.manage'),
  r('GET', '/provider-accounts/:id/webhook/status', 'accounts.manage'),
  r('GET', '/routing-rules', 'payments.read'), r('POST', '/routing-rules', 'accounts.manage'), r('PATCH', '/routing-rules/:id', 'accounts.manage'),
  r('DELETE', '/routing-rules/:id', 'accounts.manage'), r('POST', '/routing/simulate', 'payments.read'),
  r('POST', '/payments', 'charges.create'), r('GET', '/payments', 'payments.read', 'payments.own'), r('GET', '/payments/:id', 'payments.read', 'payments.own'),
  r('POST', '/payments/:id/refund', 'payments.refund'), r('POST', '/payments/:id/(cancel|sync|simulate)', 'charges.create'),
  r('POST', '/payments/:id/simulate-dispute', 'payments.create'), r('POST', '/payments/:id/fulfillment', 'charges.create', 'disputes.respond'),
  // saving a card is part of checkout; charging a saved card without the buyer (card.id, subscriptions) is not
  r('GET', '/cards/config', 'charges.create', 'payments.read'), r('PATCH', '/cards/config', 'developers.manage'), r('POST', '/cards', 'charges.create'), r('GET', '/cards', 'payments.read'),
  r('GET', '/cards/:id', 'payments.read'), r('DELETE', '/cards/:id', 'payments.create'),
  r('GET', '/customers', 'payments.read'), r('GET', '/events', 'developers.read'), r('GET', '/events/:id', 'developers.read'),
  r('GET', '/subscriptions', 'payments.read'), r('POST', '/subscriptions', 'payments.create'), r('GET', '/subscriptions/:id', 'payments.read'),
  r('POST', '/subscriptions/:id/(charge|simulate)', 'payments.create'), r('POST', '/subscriptions/:id/cancel', 'payments.refund'),
  r('GET', '/disputes', 'payments.read'), r('POST', '/disputes/sync', 'payments.read'), r('GET', '/disputes/:id', 'payments.read'), r('GET', '/disputes/:id/proofs', 'payments.read'), r('POST', '/disputes/:id/evidence', 'disputes.respond'),
  r('GET', '/balances', 'payouts.read'), r('GET', '/payouts', 'payouts.read'), r('GET', '/payouts/:id', 'payouts.read'), r('POST', '/payouts', 'payouts.create'),
  r('POST', '/payouts/:id/sync', 'payouts.read'), r('GET', '/payout-destinations', 'payouts.read'), r('POST', '/payout-destinations', 'payouts.settings'),
  r('DELETE', '/payout-destinations/:id', 'payouts.settings'), r('GET', '/payout-settings', 'payouts.read'), r('PATCH', '/payout-settings', 'payouts.settings'),
  r('GET', '/subaccounts', 'payouts.read'), r('POST', '/subaccounts', 'subaccounts.manage'), r('GET', '/subaccounts/:id', 'payouts.read'),
  r('PATCH', '/subaccounts/:id', 'subaccounts.manage'), r('POST', '/subaccounts/:id/sync', 'payouts.read'), r('POST', '/subaccounts/:id/onboarding-link', 'subaccounts.manage'),
  r('GET', '/subaccounts/:id/balance', 'payouts.read'), r('GET', '/subaccounts/:id/withdrawals', 'payouts.read'), r('POST', '/subaccounts/:id/withdrawals', 'payouts.create'),
  r('GET', '/integration-kinds', 'developers.read'), r('GET', '/integrations', 'developers.read'), r('POST', '/integrations', 'developers.manage'),
  r('PATCH', '/integrations/:id', 'developers.manage'), r('DELETE', '/integrations/:id', 'developers.manage'),
  r('GET', '/integrations/:id/deliveries', 'developers.read'), r('POST', '/integrations/:id/test', 'developers.manage'),
  r('GET', '/webhook-endpoints', 'developers.read'), r('POST', '/webhook-endpoints', 'developers.manage'), r('PATCH', '/webhook-endpoints/:id', 'developers.manage'),
  r('DELETE', '/webhook-endpoints/:id', 'developers.manage'), r('GET', '/webhook-endpoints/:id/deliveries', 'developers.read'),
  r('POST', '/webhook-endpoints/:id/test', 'developers.manage'), r('POST', '/webhook-deliveries/:id/retry', 'developers.manage'),
  r('GET', '/api-keys', 'developers.read'), r('POST', '/api-keys', 'developers.manage'), r('DELETE', '/api-keys/:id', 'developers.manage'),
  r('GET', '/oauth-apps', 'developers.read'), r('POST', '/oauth-apps', 'developers.manage'), r('GET', '/oauth-apps/:id', 'developers.read'), r('GET', '/oauth-apps/:id/fees', 'developers.read'),
  r('PATCH', '/oauth-apps/:id', 'developers.manage'), r('DELETE', '/oauth-apps/:id', 'developers.manage'), r('POST', '/oauth-apps/:id/(secret|webhook-secret)', 'developers.manage'),
  r('GET', '/oauth-grants', 'developers.read', 'apps.authorize'), r('DELETE', '/oauth-grants/:id', 'apps.authorize'),
  r('GET', '/analytics/overview', 'payments.read'),
  // the signed-in person's own phones (sessionOnly in routes/devices.ts)
  r('GET', '/me/devices', 'self'), r('POST', '/me/devices', 'self'), r('PATCH', '/me/devices/:id', 'self'), r('DELETE', '/me/devices/:id', 'self'), r('POST', '/me/devices/:id/test', 'self'), r('GET', '/me/devices/:id/stream', 'self'),
  r('GET', '/reconciliation-runs', 'payments.read'), r('POST', '/reconciliation-runs', 'reconciliation.run'), r('GET', '/reconciliation-runs/:id', 'payments.read'),
]

/** What a suspended company can't do (services/risk.ts) */
const MOVES_MONEY: Rule[] = [
  r('POST', '/payments'), r('POST', '/payouts'), r('POST', '/subscriptions'), r('POST', '/subscriptions/:id/charge'), r('POST', '/subaccounts'),
  r('POST', '/subaccounts/:id/withdrawals'), r('POST', '/provider-accounts'), r('POST', '/cards'), r('POST', '/payout-destinations'),
   r('POST', '/wallet'), r('POST', '/wallet/billing/checkout'), r('PATCH', '/wallet/routing'),
   r('POST', '/wallet/payouts'), r('POST', '/wallet/payout-destinations'),
   r('PATCH', '/wallet/payout-settings'), r('PATCH', '/payout-settings'),
   r('POST', '/api-keys'), r('POST', '/oauth-apps'),
]

/**
 * Reading, refunds and removing an old configuration remain available after a plan expires. Existing buyer-facing
 * commitments keep their normal automated cycle; these are the operations that start or manually use a paid
 * capability, and the check applies equally to dashboard, keys and OAuth apps.
 */
const BILLING_RULES: BillingRule[] = [
  bill('POST', '/payments', 'payments'),
  bill('POST', '/provider-accounts', 'connections'),
  bill('POST', '/subscriptions', 'recurring'),
  bill('POST', '/subscriptions/:id/charge', 'recurring'),
  bill('POST', '/routing-rules', 'routing'),
  bill('POST', '/webhook-endpoints', 'webhooks'),
  bill('POST', '/integrations', 'integrations'),
  bill('POST', '/reconciliation-runs', 'reconciliation'),
  bill('POST', '/subaccounts', 'subaccounts'),
  bill('POST', '/subaccounts/:id/(onboarding-link|withdrawals)', 'subaccounts'),
  bill('POST', '/oauth-apps', 'oauth'),
  bill('PATCH', '/risk/settings', 'protection'),
  bill('POST', '/risk/blocks', 'protection'),
  bill('DELETE', '/risk/blocks/:id', 'protection'),
]

const DENIED: Partial<Record<AuthCtx['via'], string>> = {
  api_key: 'Esta chave é restrita a cobranças: ela cria cobranças e consulta as que ela mesma criou. Use uma chave completa para o resto.',
  oauth: 'O app não tem permissão para isso. A empresa precisa autorizar o app de novo com essa permissão.',
}

export const authorize: MiddlewareHandler<AppEnv> = async (c, next) => {
  const a = c.get('auth')
  const path = c.req.path.replace(/^\/api\/v1/, '').replace(/\/$/, '') || '/'
  const rule = RULES.find(([m, re]) => m === c.req.method && re.test(path))
  if (!rule) throw new ApiError(403, 'permission', 'Essa rota não está liberada.')
  if (!rule[2].some((p) => a.perms.has(p))) {
    const message = a.via === 'session' ? 'Seu cargo nesta empresa não permite isso. Peça a um admin.' : a.scope === 'charges' || a.via === 'oauth' ? DENIED[a.via]! : 'Esta chave não pode fazer isso.'
    throw new ApiError(403, 'permission', message, { code: a.via === 'session' ? 'role' : a.via === 'oauth' ? 'insufficient_scope' : 'restricted_key' })
  }
  // A suspended company keeps reading, refunding and answering disputes, but moves no new money
  if (a.orgId && MOVES_MONEY.some(([m, re]) => m === c.req.method && re.test(path))) {
    const [o] = await sql`select suspended_at from organizations where id = ${a.orgId}`
    if (o?.suspended_at) throw new ApiError(403, 'permission', SUSPENDED, { code: 'org_suspended' })
  }
  const billing = BILLING_RULES.find(([m, re]) => m === c.req.method && re.test(path))
  if (billing && a.orgId) await requireBillingFeature(a.orgId, billing[2])
  return next()
}

/** MCP tools, by the permission each needs */
const TOOL_PERMS: Record<string, Permission[]> = {
  create_payment: ['charges.create'], create_payment_link: ['charges.create'], get_dispute_proofs: ['payments.read', 'disputes.respond'], list_customers: ['payments.read'],
  list_events: ['payments.read'], list_routing_rules: ['payments.read'], get_payment: ['payments.read', 'payments.own'], cancel_payment: ['charges.create'], simulate_test_payment: ['charges.create'],
  list_payments: ['payments.read', 'payments.own'], refund_payment: ['payments.refund'], list_subaccounts: ['payouts.read'], list_providers: ['payments.read'],
  simulate_routing: ['payments.read'], list_cards: ['payments.read'], create_pix_automatic: ['payments.create'], list_pix_automatic: ['payments.read'], get_pix_automatic: ['payments.read'],
  charge_pix_automatic: ['payments.create'], cancel_pix_automatic: ['payments.refund'], list_disputes: ['payments.read'], submit_dispute_evidence: ['disputes.respond'], record_fulfillment: ['charges.create', 'disputes.respond'],
  get_overview: ['payments.read'], get_balances: ['payouts.read'], list_payouts: ['payouts.read'], run_reconciliation: ['reconciliation.run'],
}
export const allowedForScope = (a: AuthCtx, tool: string) => (TOOL_PERMS[tool] ?? []).some((p) => a.perms.has(p))

/**
 * Dashboard (cookie) or API key. Dashboard picks the org with Sarah-Org/SuyPay-Org and the mode with Sarah-Mode/SuyPay-Mode.
 */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const bearer = c.req.header('authorization')?.replace(/^Bearer\s+/i, '')
  if (bearer) {
    // the key and its rate limit are asked together (one wait instead of two); the limit counts per credential,
    // so a burst of wrong keys is limited too
    const wantedMode = c.req.header('sarah-mode') ?? c.req.header('suypay-mode')
    const [auth] = await Promise.all([resolveBearer(bearer, wantedMode), rateLimit(`cred:${sha256(bearer).slice(0, 24)}`)])
    if (!auth) throw new ApiError(401, 'authentication', /^(suy|glk)_oat_/.test(bearer) ? 'Token de acesso inválido ou vencido. Renove com o refresh_token.' : 'Chave de API inválida.')
    c.set('auth', auth)
    return next()
  }
  const userId = await sessionUser(c)
  if (!userId) {
    // no cookie at all = an API call without a key; an expired cookie = someone in the dashboard
    if (!getCookie(c, SESSION_COOKIE)) throw new ApiError(401, 'authentication', 'Envie a sua chave da API no cabeçalho: Authorization: Bearer suy_test_... (crie em Desenvolvedores › Chaves e MCP).')
    throw new ApiError(401, 'authentication', 'Você saiu. Entre de novo.')
  }
  // EventSource can't send headers, so the live stream passes org and mode in the query string
  const wanted = c.req.header('sarah-org') ?? c.req.header('suypay-org') ?? c.req.query('org')
  const m = await membership(userId, wanted)
  if (!m) {
    // someone who left every company can still start a new one
    if (!wanted && c.req.method === 'POST' && /\/v1\/orgs\/?$/.test(c.req.path)) {
      c.set('auth', { orgId: '', role: 'viewer', userId, mode: 'test', via: 'session', perms: new Set<Permission>(['self']) })
      return next()
    }
    throw new ApiError(403, 'permission', 'Você não faz parte desta empresa.')
  }
  const role = m.role as Role
  const wantedMode = c.req.header('sarah-mode') ?? c.req.header('suypay-mode') ?? c.req.query('mode')
  c.set('auth', { orgId: m.org_id, role, userId, mode: wantedMode === 'live' ? 'live' : 'test', via: 'session', perms: new Set(ROLE_PERMS[role] ?? []) })
  return next()
}

/**
 * Someone's place in a company, remembered for 15 s in this instance (lib/memo.ts): every screen of the panel asks
 * it on every request. Changing a role or removing someone calls `forgetMembership`.
 */
async function membership(userId: string, orgId?: string | null) {
  const key = `member:${userId}:${orgId ?? ''}`
  const m = await memo(key, 15_000, async () => {
    const [row] = orgId
      ? await sql<{ org_id: string; role: string }[]>`select org_id, role from memberships where user_id = ${userId} and org_id = ${orgId}`
      : await sql<{ org_id: string; role: string }[]>`select org_id, role from memberships where user_id = ${userId} order by created_at limit 1`
    return row ?? null
  })
  // "not a member" is never remembered: someone who just accepted an invite, on another instance, gets in at once
  if (!m) forget(key)
  return m
}
export const forgetMembership = (userId: string) => forget(`member:${userId}:`)

export const sessionOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get('auth').via !== 'session') throw new ApiError(403, 'permission', 'This endpoint is only available from the dashboard')
  return next()
}

/** Fixed window: 200 requests / 10s per key */
export async function rateLimit(bucket: string, limit = 200, windowSec = 10) {
  const k = `rl:${bucket}:${Math.floor(Date.now() / 1000 / windowSec)}`
  const n = await redis().multi().incr(k).expire(k, windowSec).exec()
  if (Number(n?.[0]?.[1]) > limit) throw new ApiError(429, 'rate_limit', 'Muitas requisições. Tente em alguns segundos.')
}
