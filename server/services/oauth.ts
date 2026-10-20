import { createHash } from 'node:crypto'
import { z } from 'zod'
import { OAUTH_SCOPES, ROLE_PERMS, type OAuthScope, type Role } from '../auth.js'
import { env } from '../env.js'
import { safeEqual } from '../lib/crypto.js'
import { sql } from '../lib/db.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id, randomString, sha256 } from '../lib/ids.js'
import { redis } from '../lib/redis.js'
import { appSecretOf, appWebhookSecret, endpointSecret } from '../lib/secrets.js'
import { appFeeSchema, describeFee } from './appfees.js'

/**
 * OAuth 2.1 for apps other people build on SuyPay (a Discord sales bot, a store plugin, an AI agent). A company
 * authorizes the app on oauth.<domain>; the app gets a token that does only what was approved.
 *
 * - Authorization code with PKCE (S256), always, for every client. The redirect_uri must match one registered exactly.
 * - Codes live 2 minutes and work once. A code used twice revokes everything issued from it (it leaked).
 * - Access tokens last 1 hour. Refresh tokens rotate on every use; presenting an old one revokes the whole chain.
 * - Only hashes are stored. Secrets are shown once.
 * - Without payments.read an app sees only the charges it created, like a restricted key.
 */

export const SCOPE_LABEL: Record<OAuthScope, { title: string; detail: string }> = {
  charges: { title: 'Criar cobranças', detail: 'Pix, boleto e cartão em nome da empresa. Ele vê só as cobranças que ele mesmo criar.' },
  'payments.read': { title: 'Ver pagamentos e clientes', detail: 'Todas as vendas da empresa, com nome e e-mail de quem pagou.' },
  refunds: { title: 'Devolver pagamentos', detail: 'Devolve dinheiro de vendas já recebidas.' },
}

const ACCESS_TTL = 3600
const REFRESH_TTL = 90 * 86400
const CODE_TTL = 120

// glk_: tokens issued before the rename to SuyPay
const ACCESS_RE = /^(?:suy|glk)_oat_[A-Za-z0-9]{40}$/
const REFRESH_RE = /^(?:suy|glk)_ort_[A-Za-z0-9]{48}$/

/** https everywhere; plain http only for the developer's own machine (loopback), as RFC 8252 allows for native apps */
function redirectProblem(u: string) {
  let url: URL
  try { url = new URL(u) } catch { return 'Endereço inválido.' }
  if (url.hash) return 'O endereço de retorno não pode ter # (fragmento).'
  if (url.username || url.password) return 'O endereço de retorno não pode ter usuário ou senha.'
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return 'Use https:// (http:// só para localhost).'
  return null
}

/** A public https address, not one inside a private network: SuyPay calls it from its servers */
export function webhookUrlProblem(u: string) {
  let url: URL
  try { url = new URL(u) } catch { return 'Endereço inválido.' }
  if (url.protocol !== 'https:') return 'O endereço do webhook precisa começar com https://'
  const h = url.hostname
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return 'Use um endereço público.'
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h.startsWith('[')) return 'Use um endereço público, não um IP de rede interna.'
  return null
}

const redirectUri = z.string().max(500).superRefine((u, ctx) => { const p = redirectProblem(u); if (p) ctx.addIssue({ code: 'custom', message: p }) })
const webhookUrl = z.string().max(500).superRefine((u, ctx) => { const p = webhookUrlProblem(u); if (p) ctx.addIssue({ code: 'custom', message: p }) })

export const appSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).nullable().optional(),
  website: z.string().trim().url('Use um endereço começando com https://').max(300).refine((u) => u.startsWith('https://'), 'Use https://').nullable().optional(),
  redirect_uris: z.array(redirectUri).min(1, 'Informe pelo menos um endereço de retorno.').max(10),
  scopes: z.array(z.enum(OAUTH_SCOPES)).min(1, 'Escolha pelo menos uma permissão.'),
  client_type: z.enum(['confidential', 'public']).default('confidential'),
  webhook_url: webhookUrl.nullable().optional(),
  /** The app's fee on each sale it creates (services/appfees.ts); null = free */
  fee: appFeeSchema.nullable().optional(),
})

const clientSecret = () => `suy_cs_${randomString(40)}`

export function serializeApp(a: any, extra: { grants?: number } = {}) {
  return {
    id: a.id, object: 'oauth_app', client_id: a.id, name: a.name, description: a.description, website: a.website,
    redirect_uris: a.redirect_uris, scopes: a.scopes, client_type: a.client_type, secret_prefix: a.secret_prefix,
    webhook_url: a.webhook_url, webhook_secret: a.webhook_secret ? appSecretOf(a) : null,
    fee: a.fee ?? null, fee_label: describeFee(a.fee),
    disabled: !!a.disabled_at, created_at: a.created_at, updated_at: a.updated_at, ...extra,
    authorize_url: `${env.OAUTH_URL}/authorize`, token_url: `${env.API_URL}/oauth/token`,
  }
}

export async function listApps(orgId: string) {
  const rows = await sql`
    select a.*, (select count(*)::int from oauth_grants g where g.app_id = a.id and g.revoked_at is null) as grants
    from oauth_apps a where a.org_id = ${orgId} order by a.created_at desc`
  return rows.map((a) => serializeApp(a, { grants: a.grants }))
}

export async function createApp(orgId: string, userId: string | undefined, input: z.infer<typeof appSchema>) {
  const ref = { id: id('app'), org_id: orgId }
  const secret = input.client_type === 'confidential' ? clientSecret() : null
  const row = {
    ...ref, name: input.name, description: input.description ?? null, website: input.website ?? null,
    redirect_uris: [...new Set(input.redirect_uris)], scopes: [...new Set(input.scopes)], client_type: input.client_type,
    secret_hash: secret ? sha256(secret) : null, secret_prefix: secret ? `${secret.slice(0, 11)}…${secret.slice(-4)}` : null,
    webhook_url: input.webhook_url ?? null, webhook_secret: input.webhook_url ? appWebhookSecret.seal(ref, `whsec_${randomString(32)}`) : null,
    created_by: userId ?? null, fee: input.fee ? sql.json(input.fee as any) : null,
  }
  const [a] = await sql`insert into oauth_apps ${sql(row)} returning *`
  // the only time the client secret is returned
  return { ...serializeApp(a, { grants: 0 }), client_secret: secret }
}

async function ownApp(orgId: string, appId: string): Promise<any> {
  const [a] = await sql`select * from oauth_apps where id = ${appId} and org_id = ${orgId}`
  if (!a) throw notFound('App')
  return a
}

export async function getApp(orgId: string, appId: string) {
  const a = await ownApp(orgId, appId)
  const [{ n }] = await sql`select count(*)::int as n from oauth_grants where app_id = ${a.id} and revoked_at is null`
  return serializeApp(a, { grants: n })
}

export async function updateApp(orgId: string, appId: string, input: Partial<z.infer<typeof appSchema>> & { disabled?: boolean }) {
  const a = await ownApp(orgId, appId)
  if (input.client_type && input.client_type !== a.client_type) throw badRequest('O tipo do app não muda depois de criado. Crie outro app.', 'client_type')
  const patch: Record<string, unknown> = { updated_at: new Date() }
  for (const k of ['name', 'description', 'website'] as const) if (input[k] !== undefined) patch[k] = input[k]
  if (input.redirect_uris) patch.redirect_uris = sql.array([...new Set(input.redirect_uris)])
  if (input.scopes) patch.scopes = sql.array([...new Set(input.scopes)])
  if (input.disabled !== undefined) patch.disabled_at = input.disabled ? new Date() : null
  // companies that already authorized keep the fee they accepted (or a lower new one): raising it reaches only new
  // authorizations, and the consent page shows the new terms to anyone who authorizes again
  if (input.fee !== undefined) patch.fee = input.fee ? sql.json(input.fee as any) : null
  if (input.webhook_url !== undefined) {
    patch.webhook_url = input.webhook_url
    if (input.webhook_url && !a.webhook_secret) patch.webhook_secret = appWebhookSecret.seal(a, `whsec_${randomString(32)}`)
  }
  const [u]: any[] = await sql`update oauth_apps set ${sql(patch as any)} where id = ${a.id} returning *`
  await syncAppEndpoints(u)
  return getApp(orgId, u.id)
}

export async function rotateSecret(orgId: string, appId: string) {
  const a = await ownApp(orgId, appId)
  if (a.client_type !== 'confidential') throw badRequest('Apps públicos (sem servidor) não têm segredo: eles usam só PKCE.')
  const secret = clientSecret()
  await sql`update oauth_apps set secret_hash = ${sha256(secret)}, secret_prefix = ${`${secret.slice(0, 11)}…${secret.slice(-4)}`}, updated_at = now() where id = ${a.id}`
  return { ...(await getApp(orgId, a.id)), client_secret: secret }
}

export async function rotateWebhookSecret(orgId: string, appId: string) {
  const a = await ownApp(orgId, appId)
  if (!a.webhook_url) throw badRequest('Cadastre o endereço do webhook primeiro.')
  const [u]: any[] = await sql`update oauth_apps set webhook_secret = ${appWebhookSecret.seal(a, `whsec_${randomString(32)}`)}, updated_at = now() where id = ${a.id} returning *`
  await syncAppEndpoints(u)
  return getApp(orgId, a.id)
}

export async function deleteApp(orgId: string, appId: string) {
  const a = await ownApp(orgId, appId)
  await sql.begin(async (tx) => {
    await tx`delete from webhook_endpoints where oauth_grant_id in (select id from oauth_grants where app_id = ${a.id})`
    await tx`delete from oauth_apps where id = ${a.id}`
  })
  return { deleted: true }
}

// ── The app's webhook, kept as one hidden endpoint in each company that authorized it ──

const APP_EVENTS = ['payment.created', 'payment.processing', 'payment.succeeded', 'payment.failed', 'payment.attempt_failed', 'payment.canceled', 'payment.refunded',
  'payment.partially_refunded', 'refund.created', 'refund.updated', 'dispute.created', 'dispute.updated', 'dispute.closed']

async function syncGrantEndpoint(app: any, grant: { id: string; org_id: string; scopes: string[]; revoked_at?: Date | null }, tx: any = sql) {
  await tx`delete from webhook_endpoints where oauth_grant_id = ${grant.id}`
  if (!app.webhook_url || app.disabled_at || grant.revoked_at) return
  const ref = { id: id('we'), org_id: grant.org_id }
  await tx`insert into webhook_endpoints ${tx({
    ...ref, url: app.webhook_url, description: `App ${app.name}`, events: APP_EVENTS, enabled: true, oauth_grant_id: grant.id,
    // without payments.read the app hears only about the charges it created
    only_source: grant.scopes.includes('payments.read') ? null : `app:${app.id}`,
    secret: endpointSecret.seal(ref, appSecretOf(app)),
  })}`
}

async function syncAppEndpoints(app: any) {
  const grants = await sql`select id, org_id, scopes, revoked_at from oauth_grants where app_id = ${app.id} and revoked_at is null`
  for (const g of grants) await syncGrantEndpoint(app, g as any)
}

// ── Grants: apps a company let in ──

export async function listGrants(orgId: string) {
  const rows = await sql`
    select g.*, a.name as app_name, a.website as app_website, a.description as app_description, a.disabled_at as app_disabled, a.fee as app_fee,
      o.name as developer_name, u.login as approved_by
    from oauth_grants g join oauth_apps a on a.id = g.app_id join organizations o on o.id = a.org_id left join users u on u.id = g.user_id
    where g.org_id = ${orgId} and g.revoked_at is null order by g.created_at desc`
  return rows.map((g) => ({
    id: g.id, object: 'oauth_grant', app: { id: g.app_id, name: g.app_name, website: g.app_website, description: g.app_description, developer: g.developer_name, disabled: !!g.app_disabled },
    scopes: g.scopes, modes: g.modes, approved_by: g.approved_by, last_used_at: g.last_used_at, created_at: g.created_at,
    // what the company pays the app per sale: the lower of what it accepted and the app's current terms
    fee: feeLabel(g.fee, g.app_fee),
  }))
}

/** "R$ 0,50 + 1%" the company pays, or null: only when both the grant and the app have terms (min of each part) */
function feeLabel(agreed: any, current: any) {
  if (!agreed || !current) return null
  return describeFee({ fixed: Math.min(agreed.fixed, current.fixed), percent: Math.min(agreed.percent, current.percent) })
}

export async function revokeGrant(orgId: string, grantId: string) {
  const r = await sql.begin(async (tx) => {
    const [g] = await tx`update oauth_grants set revoked_at = now(), updated_at = now() where id = ${grantId} and org_id = ${orgId} and revoked_at is null returning id`
    if (!g) return null
    await tx`update oauth_tokens set revoked_at = now() where grant_id = ${g.id} and revoked_at is null`
    await tx`delete from webhook_endpoints where oauth_grant_id = ${g.id}`
    return g
  })
  if (!r) throw notFound('Autorização')
  return { revoked: true }
}

// ── Authorization request ──

export const authorizeQuery = z.object({
  response_type: z.string(),
  client_id: z.string().max(80),
  redirect_uri: z.string().max(500),
  scope: z.string().max(300).optional(),
  state: z.string().max(500).optional(),
  code_challenge: z.string().optional(),
  code_challenge_method: z.string().optional(),
})
export type AuthorizeQuery = z.infer<typeof authorizeQuery>

/** An error the app should hear about (sent back to its redirect_uri) vs. one only the person sees (bad client or redirect) */
export class OAuthRedirectError extends Error {
  constructor(public code: string, message: string) { super(message) }
}

export function errorRedirect(q: Pick<AuthorizeQuery, 'redirect_uri' | 'state'>, code: string, description: string) {
  const u = new URL(q.redirect_uri)
  u.searchParams.set('error', code)
  u.searchParams.set('error_description', description)
  if (q.state) u.searchParams.set('state', q.state)
  u.searchParams.set('iss', env.OAUTH_URL)
  return u.toString()
}

/**
 * Check an authorization request. A wrong client or redirect_uri is never redirected to (that would make SuyPay an
 * open redirect); anything else goes back to the app as an OAuth error.
 */
export async function checkAuthorizeRequest(q: AuthorizeQuery) {
  const [app]: any[] = await sql`select a.*, o.name as developer_name from oauth_apps a join organizations o on o.id = a.org_id where a.id = ${q.client_id}`
  if (!app || app.disabled_at) throw new ApiError(400, 'invalid_request', 'Este app não existe ou foi desativado por quem o criou.', { code: 'invalid_client' })
  if (!app.redirect_uris.includes(q.redirect_uri)) throw new ApiError(400, 'invalid_request', 'O endereço de retorno não está cadastrado neste app. Avise quem desenvolveu o app.', { code: 'invalid_redirect_uri' })
  if (q.response_type !== 'code') throw new OAuthRedirectError('unsupported_response_type', 'Only response_type=code is supported')
  if (!q.state || q.state.length < 8) throw new OAuthRedirectError('invalid_request', 'state is required (at least 8 characters)')
  if (q.code_challenge_method !== 'S256' || !q.code_challenge || !/^[A-Za-z0-9_-]{43,128}$/.test(q.code_challenge)) {
    throw new OAuthRedirectError('invalid_request', 'PKCE is required: code_challenge (base64url SHA-256) with code_challenge_method=S256')
  }
  const asked = (q.scope ?? app.scopes.join(' ')).split(/\s+/).filter(Boolean)
  if (!asked.length || asked.some((s: string) => !app.scopes.includes(s))) throw new OAuthRedirectError('invalid_scope', `Allowed scopes for this app: ${app.scopes.join(' ')}`)
  return { app, scopes: [...new Set(asked)] as OAuthScope[] }
}

/** What the consent page shows: the app, what it asks, and the companies this person can authorize it in */
export async function consentInfo(q: AuthorizeQuery, userId: string | null) {
  const { app, scopes } = await checkAuthorizeRequest(q)
  const base = {
    app: { id: app.id, name: app.name, description: app.description, website: app.website, developer: app.developer_name },
    // shown before the company says yes: what the app takes of each sale it creates
    fee: app.fee ? { label: describeFee(app.fee), fixed: app.fee.fixed, percent: app.fee.percent } : null,
    scopes: scopes.map((s) => ({ id: s, ...SCOPE_LABEL[s] })),
  }
  if (!userId) return { ...base, user: null, organizations: [] }
  const [user] = await sql`select id, login, name, avatar_url from users where id = ${userId}`
  const orgs = await sql`
    select o.id, o.name, o.slug, m.role, g.id as grant_id, g.scopes as granted_scopes, g.modes as granted_modes, g.fee as granted_fee
    from memberships m join organizations o on o.id = m.org_id
    left join oauth_grants g on g.org_id = o.id and g.app_id = ${app.id} and g.revoked_at is null
    where m.user_id = ${userId} order by m.created_at`
  return {
    ...base, user,
    organizations: orgs.map((o) => ({
      id: o.id, name: o.name, slug: o.slug, role: o.role,
      can_authorize: (ROLE_PERMS[o.role as Role] ?? []).includes('apps.authorize'),
      granted: o.grant_id ? { scopes: o.granted_scopes, modes: o.granted_modes, fee: describeFee(o.granted_fee) } : null,
    })),
  }
}

export const decisionSchema = authorizeQuery.extend({
  approve: z.boolean(),
  organization_id: z.string().optional(),
  modes: z.array(z.enum(['test', 'live'])).min(1).max(2).optional(),
})

/** The person's answer. Returns where to send the browser: back to the app, with a code or with an error. */
export async function decide(userId: string, input: z.infer<typeof decisionSchema>) {
  const { app, scopes } = await checkAuthorizeRequest(input)
  if (!input.approve) return { redirect: errorRedirect(input, 'access_denied', 'The user denied the request') }
  if (!input.organization_id || !input.modes?.length) throw badRequest('Escolha a empresa e o modo.')
  const [m] = await sql`select role from memberships where user_id = ${userId} and org_id = ${input.organization_id}`
  if (!m) throw new ApiError(403, 'permission', 'Você não faz parte desta empresa.')
  if (!(ROLE_PERMS[m.role as Role] ?? []).includes('apps.authorize')) throw new ApiError(403, 'permission', 'Só a dona ou um admin da empresa autoriza apps.')

  const modes = [...new Set(input.modes)]
  // the terms on the page the person just read are what they accept
  const fee = app.fee ? sql.json({ fixed: app.fee.fixed, percent: app.fee.percent }) : null
  const grant = await sql.begin(async (tx) => {
    const [cur] = await tx`select * from oauth_grants where app_id = ${app.id} and org_id = ${input.organization_id!} and revoked_at is null for update`
    const g = cur
      ? (await tx`update oauth_grants set scopes = ${tx.array(scopes)}, modes = ${tx.array(modes)}, user_id = ${userId}, fee = ${fee}, updated_at = now() where id = ${cur.id} returning *`)[0]
      : (await tx`insert into oauth_grants ${tx({ id: id('grt'), app_id: app.id, org_id: input.organization_id!, user_id: userId, scopes, modes, fee })} returning *`)[0]
    await syncGrantEndpoint(app, g as any, tx)
    return g
  })

  const code = randomString(43)
  await redis().set(`oauthcode:${sha256(code)}`, JSON.stringify({
    grant_id: grant.id, app_id: app.id, redirect_uri: input.redirect_uri, code_challenge: input.code_challenge, scopes,
  }), 'EX', CODE_TTL)
  const u = new URL(input.redirect_uri)
  u.searchParams.set('code', code)
  if (input.state) u.searchParams.set('state', input.state)
  u.searchParams.set('iss', env.OAUTH_URL)
  return { redirect: u.toString() }
}

// ── Token endpoint ──

export class OAuthTokenError extends Error {
  constructor(public code: string, message: string, public status: 400 | 401 = 400) { super(message) }
}

/** Client authentication: HTTP Basic or client_id/client_secret in the body. Public apps send only client_id. */
export async function authenticateClient(form: Record<string, string>, authorization?: string) {
  let clientId = form.client_id
  let secret = form.client_secret
  const basic = /^Basic\s+(.+)$/i.exec(authorization ?? '')
  if (basic) {
    const [cid, ...rest] = Buffer.from(basic[1], 'base64').toString('utf8').split(':')
    clientId = decodeURIComponent(cid ?? ''); secret = decodeURIComponent(rest.join(':'))
  }
  if (!clientId) throw new OAuthTokenError('invalid_client', 'client_id is required', 401)
  const [app] = await sql`select * from oauth_apps where id = ${clientId}`
  if (!app || app.disabled_at) throw new OAuthTokenError('invalid_client', 'Unknown or disabled client', 401)
  if (app.client_type === 'confidential' && (!secret || !app.secret_hash || !safeEqual(sha256(secret), app.secret_hash))) {
    throw new OAuthTokenError('invalid_client', 'Client authentication failed', 401)
  }
  return app
}

async function issue(grantId: string, family = id('fam')) {
  const access = `suy_oat_${randomString(40)}`
  const refresh = `suy_ort_${randomString(48)}`
  await sql`insert into oauth_tokens ${sql([
    { hash: sha256(access), grant_id: grantId, kind: 'access', family, expires_at: new Date(Date.now() + ACCESS_TTL * 1000) },
    { hash: sha256(refresh), grant_id: grantId, kind: 'refresh', family, expires_at: new Date(Date.now() + REFRESH_TTL * 1000) },
  ])}`
  const [g] = await sql`select g.scopes, g.modes, g.org_id, o.name as org_name from oauth_grants g join organizations o on o.id = g.org_id where g.id = ${grantId}`
  return {
    access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh,
    scope: (g.scopes as string[]).join(' '), modes: g.modes, organization: { id: g.org_id, name: g.org_name }, family,
  }
}

const revokeFamily = (family: string) => sql`update oauth_tokens set revoked_at = now() where family = ${family} and revoked_at is null`

export async function exchangeCode(app: any, form: Record<string, string>) {
  const code = form.code ?? ''
  const hash = sha256(code)
  const raw = await redis().getdel(`oauthcode:${hash}`)
  if (!raw) {
    // the same code twice: someone else has it. Everything issued from it is revoked.
    const family = await redis().get(`oauthcode-used:${hash}`)
    if (family) await revokeFamily(family)
    throw new OAuthTokenError('invalid_grant', 'Invalid, expired or already used code')
  }
  const c = JSON.parse(raw)
  if (c.app_id !== app.id) throw new OAuthTokenError('invalid_grant', 'This code was issued to another client')
  if (form.redirect_uri !== c.redirect_uri) throw new OAuthTokenError('invalid_grant', 'redirect_uri does not match the authorization request')
  const verifier = form.code_verifier ?? ''
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new OAuthTokenError('invalid_grant', 'code_verifier is required (43-128 characters)')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  if (!safeEqual(challenge, c.code_challenge)) throw new OAuthTokenError('invalid_grant', 'code_verifier does not match code_challenge')
  const [g] = await sql`select id from oauth_grants where id = ${c.grant_id} and revoked_at is null`
  if (!g) throw new OAuthTokenError('invalid_grant', 'The authorization was revoked')
  const out = await issue(g.id)
  await redis().set(`oauthcode-used:${hash}`, out.family, 'EX', 600)
  const { family: _f, ...tokens } = out
  return tokens
}

export async function refresh(app: any, form: Record<string, string>) {
  const token = form.refresh_token ?? ''
  if (!REFRESH_RE.test(token)) throw new OAuthTokenError('invalid_grant', 'Invalid refresh_token')
  const [t] = await sql`
    select t.*, g.app_id, g.revoked_at as grant_revoked from oauth_tokens t join oauth_grants g on g.id = t.grant_id
    where t.hash = ${sha256(token)} and t.kind = 'refresh'`
  if (!t || t.app_id !== app.id) throw new OAuthTokenError('invalid_grant', 'Invalid refresh_token')
  // claim it atomically: of two requests with the same token, one wins; the other is treated as reuse
  const [claimed] = await sql`update oauth_tokens set used_at = now() where hash = ${t.hash} and used_at is null and revoked_at is null and expires_at > now() returning hash`
  if (!claimed) {
    if (t.used_at) await revokeFamily(t.family) // an old refresh token came back: it was copied
    throw new OAuthTokenError('invalid_grant', 'Refresh token expired, revoked or already used')
  }
  if (t.grant_revoked) throw new OAuthTokenError('invalid_grant', 'The authorization was revoked')
  // the access tokens of the previous step stop too
  await sql`update oauth_tokens set revoked_at = now() where family = ${t.family} and kind = 'access' and revoked_at is null`
  const { family: _f, ...tokens } = await issue(t.grant_id, t.family)
  return tokens
}

/** RFC 7009: always answers 200, whether the token existed or not */
export async function revokeToken(app: any, token: string) {
  if (!ACCESS_RE.test(token) && !REFRESH_RE.test(token)) return
  const [t] = await sql`select t.hash, t.kind, t.family, g.app_id from oauth_tokens t join oauth_grants g on g.id = t.grant_id where t.hash = ${sha256(token)}`
  if (!t || t.app_id !== app.id) return
  if (t.kind === 'refresh') await revokeFamily(t.family)
  else await sql`update oauth_tokens set revoked_at = now() where hash = ${t.hash}`
}

export const metadata = () => ({
  issuer: env.OAUTH_URL,
  authorization_endpoint: `${env.OAUTH_URL}/authorize`,
  token_endpoint: `${env.API_URL}/oauth/token`,
  revocation_endpoint: `${env.API_URL}/oauth/revoke`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
  scopes_supported: [...OAUTH_SCOPES],
  authorization_response_iss_parameter_supported: true,
  service_documentation: `${new URL(env.APP_URL).protocol}//docs.${new URL(env.APP_URL).host.replace(/^www\./, '')}/oauth`,
})
