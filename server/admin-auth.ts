import type { Context, MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { env } from './env.js'
import { rateLimit } from './auth.js'
import { sql } from './lib/db.js'
import { ApiError } from './lib/errors.js'
import { randomString, sha256 } from './lib/ids.js'
import { redis } from './lib/redis.js'
import { safeEqual } from './lib/crypto.js'
import { auditPlatform } from './services/platform-audit.js'

export type PlatformRole = 'owner' | 'operator' | 'viewer'

export type PlatformUser = {
  id: string
  login: string
  name: string | null
  email: string | null
  email_verified: boolean
}

export type PlatformAdmin = {
  userId: string
  role: PlatformRole
  login: string
  name: string | null
  email: string | null
}

type PlatformSession = {
  userId: string
  csrf: string
  issuedAt: string
}

export type PlatformAdminEnv = {
  Variables: {
    platformAdmin: PlatformAdmin
    platformUser: PlatformUser
    platformSession: PlatformSession
  }
}

const ROLES: PlatformRole[] = ['owner', 'operator', 'viewer']
const SESSION_TTL = 8 * 60 * 60
const HANDOFF_TTL = 120
const LOGIN_TTL = 600

// __Host- makes browsers reject a Domain attribute and keeps production staff
// sessions off all sibling hosts. Browsers deliberately relax this locally.
const sessionCookie = () => env.isProd ? '__Host-suypay_admin' : 'suypay_admin'
const loginCookie = () => env.isProd ? '__Host-suypay_admin_login' : 'suypay_admin_login'
const sessionCookieOpts = () => ({ httpOnly: true, secure: env.isProd, sameSite: 'Strict' as const, path: '/' })
// The short-lived OAuth state cookie must return through github.com on a
// top-level GET. The actual administrative session remains SameSite=Strict.
const loginCookieOpts = () => ({ httpOnly: true, secure: env.isProd, sameSite: 'Lax' as const, path: '/' })
const sessionIndex = (userId: string) => `adminsess-user:${userId}`

const emailOf = (value: unknown) => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  ? value.trim().toLowerCase()
  : null

const unsafe = (method: string) => !['GET', 'HEAD', 'OPTIONS'].includes(method)

function adminRequestHost(c: Context) {
  // `Host` is set by the edge proxy for the request currently being served.
  // Do not make an authorization boundary depend on a client-supplied
  // X-Forwarded-Host header.
  return (c.req.header('host') ?? new URL(c.req.url).host)
    .split(',')[0]
    .trim()
    .toLowerCase()
}

/** The admin API is only meaningful behind the private admin host/rewrite. */
export function assertPlatformAdminHost(c: Context) {
  if (!env.isAdminHost(adminRequestHost(c))) {
    throw new ApiError(404, 'not_found', 'Essa rota não existe neste endereço.')
  }
}

function validState(value: string | undefined | null) {
  return !!value && /^[A-Za-z0-9]{32}$/.test(value)
}

async function userById(userId: string): Promise<PlatformUser | null> {
  const [user] = await sql<PlatformUser[]>`
    select id, login, name, email, email_verified
    from users where id = ${userId}`
  return user ?? null
}

async function activePlatformAdmin(user: PlatformUser): Promise<PlatformAdmin | null> {
  const [grant] = await sql`
    select role from platform_admins
    where user_id = ${user.id} and revoked_at is null
    limit 1`
  if (!grant || !ROLES.includes(grant.role as PlatformRole)) return null
  return { userId: user.id, role: grant.role as PlatformRole, login: user.login, name: user.name, email: user.email }
}

/**
 * The configured address is only a one-time eligibility condition. Bootstrap
 * requires a provider-verified matching e-mail and binds the resulting role
 * to the GitHub identity stored on `users`; after it is consumed, a later
 * e-mail change or revocation cannot silently re-grant access.
 */
async function bootstrapInitialOwner(user: PlatformUser): Promise<PlatformAdmin | null> {
  const bootstrap = emailOf(env.PLATFORM_ADMIN_BOOTSTRAP_EMAIL)
  if (!bootstrap || !user.email_verified || emailOf(user.email) !== bootstrap) return null
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('suypay_platform_admin_bootstrap'))`
    const [existing] = await tx`
      select pa.role, u.login, u.name, u.email
      from platform_admins pa join users u on u.id = pa.user_id
      where pa.user_id = ${user.id} and pa.revoked_at is null
      limit 1`
    if (existing && ROLES.includes(existing.role as PlatformRole)) {
      return { userId: user.id, role: existing.role as PlatformRole, login: existing.login, name: existing.name, email: existing.email }
    }
    const [claimed] = await tx`select claimed_user_id from platform_admin_bootstraps where id = 'initial' for update`
    if (claimed) return null
    const [other] = await tx`select 1 from platform_admins where revoked_at is null limit 1`
    if (other) return null
    await tx`
      insert into platform_admin_bootstraps (id, claimed_user_id)
      values ('initial', ${user.id})`
    await tx`
      insert into platform_admins (user_id, role)
      values (${user.id}, 'owner')
      on conflict (user_id) do update set role = 'owner', revoked_at = null`
    await auditPlatform(tx, {
      action: 'platform_access.bootstrap_claimed',
      actorUserId: user.id,
      targetType: 'platform_admin',
      targetId: user.id,
      detail: { role: 'owner' },
    })
    return { userId: user.id, role: 'owner' as const, login: user.login, name: user.name, email: user.email }
  })
}

async function hasPendingInvitation(user: PlatformUser) {
  const email = emailOf(user.email)
  if (!user.email_verified || !email) return false
  const [invite] = await sql`
    select 1 from platform_admin_invites
    where email = ${email} and revoked_at is null and accepted_at is null and expires_at > now()
    limit 1`
  return !!invite
}

async function eligibleForPlatformSession(user: PlatformUser) {
  const admin = await activePlatformAdmin(user) ?? await bootstrapInitialOwner(user)
  return { admin, pendingInvite: !admin && await hasPendingInvitation(user) }
}

function sessionFrom(raw: string | null): PlatformSession | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<PlatformSession>
    return typeof parsed.userId === 'string' && /^[A-Za-z0-9_]+$/.test(parsed.userId)
      && typeof parsed.csrf === 'string' && /^[A-Za-z0-9]{32,80}$/.test(parsed.csrf)
      && typeof parsed.issuedAt === 'string'
      ? parsed as PlatformSession
      : null
  } catch {
    return null
  }
}

export async function platformAdminSession(c: Context) {
  assertPlatformAdminHost(c)
  const token = getCookie(c, sessionCookie())
  if (!token || !/^[A-Za-z0-9]{48}$/.test(token)) return null
  const session = sessionFrom(await redis().get(`adminsess:${sha256(token)}`))
  if (!session) return null
  const user = await userById(session.userId)
  if (!user) return null
  return { token, session, user }
}

function requireAdminOrigin(c: Context, session: PlatformSession) {
  if (!unsafe(c.req.method)) return
  const origin = c.req.header('origin')
  const csrf = c.req.header('x-suy-admin-csrf') ?? ''
  const fetchSite = c.req.header('sec-fetch-site')
  if (!origin || !env.isAdminOrigin(origin) || !safeEqual(csrf, session.csrf) || (fetchSite && fetchSite !== 'same-origin')) {
    throw new ApiError(403, 'permission', 'A alteração precisa partir da sessão segura deste painel.')
  }
}

/**
 * A non-privileged identity is useful only to accept a bound invitation. It is
 * intentionally not a replacement for `requirePlatformAdmin`.
 */
export async function requirePlatformIdentity(c: Context) {
  const current = await platformAdminSession(c)
  if (!current) throw new ApiError(401, 'authentication', 'Entre para continuar.')
  requireAdminOrigin(c, current.session)
  c.set('platformUser', current.user)
  c.set('platformSession', current.session)
  return current
}

/** Session-only guard for the private, browser-only administration surface. */
export const requirePlatformAdmin: MiddlewareHandler<PlatformAdminEnv> = async (c, next) => {
  const current = await requirePlatformIdentity(c as Context)
  const admin = await activePlatformAdmin(current.user)
  if (!admin) throw new ApiError(403, 'permission', 'Sua conta não tem acesso à administração da plataforma.')
  await rateLimit(`platform-admin:${admin.userId}`, 80, 60)
  c.set('platformAdmin', admin)
  return next()
}

export function requirePlatformRole(c: { get: (key: 'platformAdmin') => PlatformAdmin }, ...roles: PlatformRole[]) {
  const admin = c.get('platformAdmin')
  if (!roles.includes(admin.role)) throw new ApiError(403, 'permission', 'Seu acesso neste painel não permite essa alteração.')
  return admin
}

export async function issuePlatformAdminSession(c: Context, userId: string) {
  assertPlatformAdminHost(c)
  const user = await userById(userId)
  if (!user) throw new ApiError(401, 'authentication', 'Entre de novo para continuar.')
  const eligibility = await eligibleForPlatformSession(user)
  if (!eligibility.admin && !eligibility.pendingInvite) {
    throw new ApiError(403, 'permission', 'Esta conta não tem um acesso ativo ou convite válido para a administração.')
  }
  const token = randomString(48)
  const session: PlatformSession = { userId, csrf: randomString(40), issuedAt: new Date().toISOString() }
  const tokenHash = sha256(token)
  const client = redis()
  await client.set(`adminsess:${tokenHash}`, JSON.stringify(session), 'EX', SESSION_TTL)
  // This contains only hashes, never browser session material. It lets a
  // revocation actively remove every session in addition to the DB role check.
  await client.sadd(sessionIndex(userId), tokenHash)
  await client.expire(sessionIndex(userId), SESSION_TTL)
  setCookie(c, sessionCookie(), token, { ...sessionCookieOpts(), maxAge: SESSION_TTL })
  return { user, admin: eligibility.admin, pendingInvite: eligibility.pendingInvite, csrf: session.csrf }
}

export async function clearPlatformAdminSession(c: Context) {
  assertPlatformAdminHost(c)
  const token = getCookie(c, sessionCookie())
  if (token) {
    const tokenHash = sha256(token)
    const raw = await redis().get(`adminsess:${tokenHash}`)
    const session = sessionFrom(raw)
    await redis().del(`adminsess:${tokenHash}`)
    if (session) await redis().srem(sessionIndex(session.userId), tokenHash)
  }
  deleteCookie(c, sessionCookie(), sessionCookieOpts())
}

/** Destroy host-only sessions after access is revoked. DB authorization remains the fallback if Redis is unavailable. */
export async function revokePlatformAdminSessions(userId: string) {
  const client = redis()
  const hashes = await client.smembers(sessionIndex(userId))
  const pipeline = client.multi()
  for (const tokenHash of hashes) pipeline.del(`adminsess:${tokenHash}`)
  pipeline.del(sessionIndex(userId))
  await pipeline.exec()
}

/**
 * The shared dashboard session is never accepted by admin API routes. It is
 * used only indirectly here: the standard OAuth callback exchanges the
 * authenticated GitHub identity for this short, one-use handoff.
 */
export async function createPlatformAdminHandoff(userId: string, state: string) {
  if (!validState(state)) throw new Error('Invalid platform admin login state')
  const code = randomString(43)
  await redis().set(`adminhandoff:${sha256(code)}`, JSON.stringify({ userId, state }), 'EX', HANDOFF_TTL)
  return code
}

export async function consumePlatformAdminHandoff(code: string | undefined, state: string | undefined) {
  if (!code || !/^[A-Za-z0-9]{43}$/.test(code) || !validState(state)) return null
  const raw = await redis().getdel(`adminhandoff:${sha256(code)}`)
  if (!raw) return null
  try {
    const handoff = JSON.parse(raw) as { userId?: string; state?: string }
    return typeof handoff.userId === 'string' && handoff.state === state ? handoff.userId : null
  } catch {
    return null
  }
}

export async function beginPlatformAdminLogin(c: Context, returnPath: string) {
  assertPlatformAdminHost(c)
  const state = randomString(32)
  await redis().set(`adminlogin:${state}`, JSON.stringify({ returnPath }), 'EX', LOGIN_TTL)
  setCookie(c, loginCookie(), state, { ...loginCookieOpts(), maxAge: LOGIN_TTL })
  const callback = `/api/admin/auth/callback?state=${state}`
  const endpoint = new URL(`${env.API_URL}/auth/github`)
  endpoint.searchParams.set('surface', 'admin')
  endpoint.searchParams.set('redirect', callback)
  return endpoint.toString()
}

export async function completePlatformAdminLogin(c: Context, code: string | undefined, state: string | undefined) {
  assertPlatformAdminHost(c)
  const cookieState = getCookie(c, loginCookie())
  deleteCookie(c, loginCookie(), loginCookieOpts())
  if (!validState(state) || !cookieState || !safeEqual(state!, cookieState)) return null
  const raw = await redis().getdel(`adminlogin:${state}`)
  if (!raw) return null
  let returnPath = '/'
  try {
    const parsed = JSON.parse(raw) as { returnPath?: string }
    if (typeof parsed.returnPath === 'string' && /^\/(?![\/\\])[^\s]*$/.test(parsed.returnPath)) returnPath = parsed.returnPath
  } catch {
    return null
  }
  const userId = await consumePlatformAdminHandoff(code, state)
  if (!userId) return null
  const session = await issuePlatformAdminSession(c, userId)
  return { returnPath, ...session }
}
