import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { rateLimit, sessionUser, type AppEnv } from '../auth.js'
import { env } from '../env.js'
import { ApiError } from '../lib/errors.js'
import { randomString, sha256 } from '../lib/ids.js'
import { redis } from '../lib/redis.js'
import { body } from '../lib/validate.js'
import {
  appSchema, authenticateClient, authorizeQuery, consentInfo, createApp, decide, decisionSchema, deleteApp, errorRedirect, exchangeCode, getApp,
  listApps, listGrants, metadata, OAuthRedirectError, OAuthTokenError, refresh, revokeGrant, revokeToken, rotateSecret, rotateWebhookSecret, updateApp,
} from '../services/oauth.js'

// ── Dashboard: apps this company built, and apps it let in (/api/v1) ──
export const oauthDashboard = new Hono<AppEnv>()

// fee_providers: where a developer can receive the app's fee (the form needs it before any app exists)
oauthDashboard.get('/oauth-apps', async (c) => c.json({ data: await listApps(c.get('auth').orgId), fee_providers: (await import('../services/appfees.js')).feeProviders() }))
oauthDashboard.post('/oauth-apps', async (c) => {
  const a = c.get('auth')
  if (a.via !== 'session') throw new ApiError(403, 'permission', 'Apps são criados pelo painel.')
  return c.json(await createApp(a.orgId, a.userId, await body(c, appSchema)), 201)
})
oauthDashboard.get('/oauth-apps/:id', async (c) => c.json(await getApp(c.get('auth').orgId, c.req.param('id'))))
oauthDashboard.patch('/oauth-apps/:id', async (c) => {
  const input = await body(c, appSchema.partial().extend({ disabled: z.boolean().optional() }))
  // the fee and where it lands are money settings: only someone in the panel changes them
  if (input.fee !== undefined && c.get('auth').via !== 'session') throw new ApiError(403, 'permission', 'A taxa do app só muda pelo painel.')
  return c.json(await updateApp(c.get('auth').orgId, c.req.param('id'), input))
})
/** What the app's fee brought in, last 30 days, in the mode on screen */
oauthDashboard.get('/oauth-apps/:id/fees', async (c) => {
  const a = c.get('auth')
  const app = await getApp(a.orgId, c.req.param('id'))
  const { appFeeReport, feeProviders } = await import('../services/appfees.js')
  return c.json({ ...(await appFeeReport(app.id, a.mode)), providers: feeProviders() })
})
oauthDashboard.delete('/oauth-apps/:id', async (c) => c.json(await deleteApp(c.get('auth').orgId, c.req.param('id'))))
oauthDashboard.post('/oauth-apps/:id/secret', async (c) => {
  if (c.get('auth').via !== 'session') throw new ApiError(403, 'permission', 'O segredo só é trocado pelo painel.')
  return c.json(await rotateSecret(c.get('auth').orgId, c.req.param('id')))
})
oauthDashboard.post('/oauth-apps/:id/webhook-secret', async (c) => c.json(await rotateWebhookSecret(c.get('auth').orgId, c.req.param('id'))))
oauthDashboard.get('/oauth-grants', async (c) => c.json({ data: await listGrants(c.get('auth').orgId) }))
oauthDashboard.delete('/oauth-grants/:id', async (c) => c.json(await revokeGrant(c.get('auth').orgId, c.req.param('id'))))

// ── The authorization server (/api/oauth) ──
export const oauth = new Hono()

const OAUTH_SESSION = 'suypay_oauth_session'
const OAUTH_STATE = 'suypay_oauth_login'
const SESSION_TTL = 3600
const cookieOpts = () => ({ httpOnly: true, secure: env.isProd, sameSite: 'Lax' as const, path: '/' })
const sameHostAsApp = () => new URL(env.OAUTH_URL).host === new URL(env.APP_URL).host
/** A path on the OAuth host, never another site */
const safePath = (p: string | undefined) => (p && /^\/(?![\/\\])[^\s]*$/.test(p) ? p : '/authorize')

/**
 * Who is signed in on the OAuth host. It has its own short session (host-only cookie), handed over from the app's
 * session by a one-time code: the dashboard cookie never leaves the dashboard's host.
 */
async function oauthUser(c: Context): Promise<string | null> {
  const token = getCookie(c, OAUTH_SESSION)
  if (token) {
    const userId = await redis().get(`osess:${sha256(token)}`)
    if (userId) return userId
  }
  // previews and local setups without a separate host share the dashboard session
  return sameHostAsApp() ? sessionUser(c) : null
}

oauth.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('Pragma', 'no-cache')
})

/** Step 1 (OAuth host): remember where to come back, go get the person from the dashboard */
oauth.get('/login', async (c) => {
  const back = safePath(c.req.query('return'))
  if (sameHostAsApp()) return c.redirect(`/login?redirect=${encodeURIComponent(back)}`)
  const state = randomString(32)
  await redis().set(`oauthlogin:${state}`, back, 'EX', 600)
  setCookie(c, OAUTH_STATE, state, { ...cookieOpts(), maxAge: 600 })
  return c.redirect(`${env.APP_URL}/api/oauth/handoff?state=${state}`)
})

/** Step 2 (dashboard host): the person is signed in here; hand a one-time code to the OAuth host */
oauth.get('/handoff', async (c) => {
  const state = c.req.query('state') ?? ''
  if (!/^[A-Za-z0-9]{32}$/.test(state)) return c.text('Pedido inválido.', 400)
  const userId = await sessionUser(c)
  if (!userId) return c.redirect(`/login?redirect=${encodeURIComponent(`/api/oauth/handoff?state=${state}`)}`)
  const code = randomString(43)
  await redis().set(`oauthhandoff:${sha256(code)}`, JSON.stringify({ userId, state }), 'EX', 60)
  return c.redirect(`${env.OAUTH_URL}/api/oauth/callback?code=${code}&state=${state}`)
})

/** Step 3 (OAuth host): the code must belong to the login this browser started (state cookie), then a session starts */
oauth.get('/callback', async (c) => {
  const { code, state } = c.req.query()
  const cookieState = getCookie(c, OAUTH_STATE)
  deleteCookie(c, OAUTH_STATE, { path: '/' })
  const raw = code ? await redis().getdel(`oauthhandoff:${sha256(code)}`) : null
  const back = state ? await redis().getdel(`oauthlogin:${state}`) : null
  if (!raw || !state || !cookieState || state !== cookieState || JSON.parse(raw).state !== state) return c.redirect('/authorize?login_error=1')
  const token = randomString(48)
  await redis().set(`osess:${sha256(token)}`, JSON.parse(raw).userId, 'EX', SESSION_TTL)
  setCookie(c, OAUTH_SESSION, token, { ...cookieOpts(), maxAge: SESSION_TTL })
  return c.redirect(safePath(back ?? undefined))
})

oauth.post('/logout', async (c) => {
  const token = getCookie(c, OAUTH_SESSION)
  if (token) await redis().del(`osess:${sha256(token)}`)
  deleteCookie(c, OAUTH_SESSION, { path: '/' })
  return c.json({ ok: true })
})

/** What the consent page shows. Never redirects: the page decides, after showing the person what is going on. */
oauth.get('/authorize', async (c) => {
  await rateLimit(`oauthinfo:${c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'ip'}`, 60, 60)
  const q = authorizeQuery.safeParse(c.req.query())
  if (!q.success) throw new ApiError(400, 'invalid_request', 'Este link de autorização está incompleto. Volte ao app e tente de novo.', { code: 'invalid_request' })
  try {
    return c.json(await consentInfo(q.data, await oauthUser(c)))
  } catch (e) {
    if (e instanceof OAuthRedirectError) return c.json({ error: { type: 'invalid_request', code: e.code, message: e.message }, redirect: errorRedirect(q.data, e.code, e.message) }, 400)
    throw e
  }
})

/**
 * The person's answer. Cross-site forgery is blocked three ways: the session cookie is SameSite=Lax (not sent on a
 * cross-site POST), the request must come from the OAuth page itself (Origin), and it must carry a custom header,
 * which a plain HTML form can't send.
 */
oauth.post('/authorize', async (c) => {
  const origin = c.req.header('origin')
  const ownHeader = c.req.header('x-sarah-oauth') ?? c.req.header('x-suypay-oauth')
  if (!origin || origin !== new URL(env.OAUTH_URL).origin || ownHeader !== '1') throw new ApiError(403, 'permission', 'Pedido de outra origem.')
  const userId = await oauthUser(c)
  if (!userId) throw new ApiError(401, 'authentication', 'Sua sessão terminou. Entre de novo.')
  await rateLimit(`oauthdecide:${userId}`, 20, 60)
  const input = await body(c, decisionSchema)
  try {
    return c.json(await decide(userId, input))
  } catch (e) {
    if (e instanceof OAuthRedirectError) return c.json({ redirect: errorRedirect(input, e.code, e.message) })
    throw e
  }
})

async function form(c: Context): Promise<Record<string, string>> {
  const type = c.req.header('content-type') ?? ''
  if (type.includes('application/json')) {
    const j = await c.req.json().catch(() => ({}))
    return Object.fromEntries(Object.entries(j ?? {}).filter(([, v]) => typeof v === 'string')) as Record<string, string>
  }
  const text = await c.req.text()
  return Object.fromEntries(new URLSearchParams(text))
}

const tokenError = (c: Context, e: OAuthTokenError) => {
  if (e.status === 401) c.header('WWW-Authenticate', 'Basic realm="suypay"')
  return c.json({ error: e.code, error_description: e.message }, e.status)
}

oauth.post('/token', async (c) => {
  try {
    const f = await form(c)
    const app = await authenticateClient(f, c.req.header('authorization'))
    await rateLimit(`oauthtoken:${app.id}`, 120, 60)
    if (f.grant_type === 'authorization_code') return c.json(await exchangeCode(app, f))
    if (f.grant_type === 'refresh_token') return c.json(await refresh(app, f))
    return c.json({ error: 'unsupported_grant_type', error_description: 'Use authorization_code or refresh_token' }, 400)
  } catch (e) {
    if (e instanceof OAuthTokenError) return tokenError(c, e)
    throw e
  }
})

oauth.post('/revoke', async (c) => {
  try {
    const f = await form(c)
    const app = await authenticateClient(f, c.req.header('authorization'))
    await revokeToken(app, f.token ?? '')
    return c.body(null, 200)
  } catch (e) {
    if (e instanceof OAuthTokenError) return tokenError(c, e)
    throw e
  }
})

oauth.get('/metadata', (c) => c.json(metadata()))
