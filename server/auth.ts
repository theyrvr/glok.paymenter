import type { Context, MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import { sql } from './lib/db.js'
import { ApiError } from './lib/errors.js'
import { sha256 } from './lib/ids.js'
import { redis } from './lib/redis.js'
import type { Mode } from './services/routing.js'

export type Role = 'owner' | 'admin' | 'member'

export interface AuthCtx {
  orgId: string
  mode: Mode
  role: Role
  userId?: string
  apiKeyId?: string
  via: 'session' | 'api_key'
  /** API keys only. "charges": create and read charges, nothing else */
  scope?: 'full' | 'charges'
}

export type AppEnv = { Variables: { auth: AuthCtx } }

export const SESSION_COOKIE = 'glok_session'
export const SESSION_TTL = 30 * 86400

export async function sessionUser(c: Context): Promise<string | null> {
  const token = getCookie(c, SESSION_COOKIE)
  if (!token) return null
  return redis().get(`sess:${sha256(token)}`)
}

/** API key: "Authorization: Bearer glk_test_..." — org + mode come from the key. */
export async function resolveApiKey(raw: string): Promise<AuthCtx | null> {
  const m = /^glk_(test|live)_[A-Za-z0-9]{32}$/.exec(raw)
  if (!m) return null
  const hash = sha256(raw)
  const [k] = await sql`select id, org_id, mode, scope from api_keys where hash = ${hash} and revoked_at is null`
  if (!k) return null
  // touch last_used_at at most once a minute
  if (await redis().set(`keytouch:${k.id}`, '1', 'EX', 60, 'NX')) await sql`update api_keys set last_used_at = now() where id = ${k.id}`
  return { orgId: k.org_id, mode: k.mode, role: 'admin', apiKeyId: k.id, via: 'api_key', scope: k.scope === 'charges' ? 'charges' : 'full' }
}

/**
 * What a restricted key ("charges") may call: create a charge and follow the ones it knows the id of. No listing
 * (customer data of every sale), no refunds, payouts, accounts or webhooks. Meant for code the merchant doesn't
 * control: a sales bot on Discord, a plugin, a site someone else built.
 */
const CHARGES_SCOPE: [string, RegExp][] = [
  ['POST', /^\/payments$/],
  ['GET', /^\/payments\/[\w-]+$/],
  ['POST', /^\/payments\/[\w-]+\/(sync|cancel|simulate)$/],
]

export const enforceScope: MiddlewareHandler<AppEnv> = async (c, next) => {
  const a = c.get('auth')
  if (a.via === 'api_key' && a.scope === 'charges') {
    const path = c.req.path.replace(/^\/api\/v1/, '')
    if (!CHARGES_SCOPE.some(([m, re]) => m === c.req.method && re.test(path))) {
      throw new ApiError(403, 'permission', 'Esta chave é restrita a cobranças: ela cria e consulta pagamentos pelo id, e nada além disso. Use uma chave completa para o resto.', { code: 'restricted_key' })
    }
  }
  return next()
}

/** The same rule for MCP tools */
export const allowedForScope = (a: AuthCtx, tool: string) => a.scope !== 'charges' || ['create_payment', 'get_payment', 'cancel_payment', 'simulate_test_payment'].includes(tool)

/**
 * Dashboard (cookie) or API key. Dashboard picks the org with "Glok-Org" and the mode with "Glok-Mode".
 */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const bearer = c.req.header('authorization')?.replace(/^Bearer\s+/i, '')
  if (bearer) {
    const auth = await resolveApiKey(bearer)
    if (!auth) throw new ApiError(401, 'authentication', 'Chave de API inválida.')
    await rateLimit(`key:${auth.apiKeyId}`)
    c.set('auth', auth)
    return next()
  }
  const userId = await sessionUser(c)
  if (!userId) {
    // no cookie at all = an API call without a key; an expired cookie = someone in the dashboard
    if (!getCookie(c, SESSION_COOKIE)) throw new ApiError(401, 'authentication', 'Envie a sua chave da API no cabeçalho: Authorization: Bearer glk_test_... (crie em Chaves e MCP).')
    throw new ApiError(401, 'authentication', 'Você saiu. Entre de novo.')
  }
  // EventSource can't send headers, so the live stream passes org and mode in the query string
  const wanted = c.req.header('glok-org') ?? c.req.query('org')
  const [m] = wanted
    ? await sql`select org_id, role from memberships where user_id = ${userId} and org_id = ${wanted}`
    : await sql`select org_id, role from memberships where user_id = ${userId} order by created_at limit 1`
  if (!m) throw new ApiError(403, 'permission', 'Você não faz parte desta empresa.')
  c.set('auth', { orgId: m.org_id, role: m.role, userId, mode: (c.req.header('glok-mode') ?? c.req.query('mode')) === 'live' ? 'live' : 'test', via: 'session' })
  return next()
}

const RANK: Record<Role, number> = { member: 0, admin: 1, owner: 2 }

export const requireRole = (role: Role): MiddlewareHandler<AppEnv> => async (c, next) => {
  if (RANK[c.get('auth').role] < RANK[role]) throw new ApiError(403, 'permission', 'Você não tem permissão para isso. Peça a um admin.')
  return next()
}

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
