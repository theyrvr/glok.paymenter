import { createHash, timingSafeEqual } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'
import { env } from '../env.js'
import { SESSION_COOKIE, SESSION_TTL, sessionUser } from '../auth.js'
import { sql } from '../lib/db.js'
import { ApiError } from '../lib/errors.js'
import { id, randomString, sha256 } from '../lib/ids.js'
import { redis } from '../lib/redis.js'
import { withUniqueSlug } from '../lib/slug.js'
import { publicUrl } from '../lib/storage.js'
import { body } from '../lib/validate.js'

export const auth = new Hono()

/*
 * Sign-in from the phone app. The app never shows GitHub inside itself: it opens this same flow in a browser tab
 * (Chrome on Android), which has the person's GitHub session and password manager. The callback then doesn't sign
 * that browser in: it hands the app a one-time code at com.suypay.app://auth, and the app trades it, together with a
 * secret only it holds (PKCE: the browser saw only its SHA-256), for the session cookie inside the app. Another app
 * that registered the same scheme and caught the code can't use it without that secret.
 *
 * The computer app (desktop/) does the same, but the browser comes back to a port it listens on at 127.0.0.1 (RFC
 * 8252 loopback) instead of a scheme: Windows and Linux (AppImage) don't reliably hand a custom scheme to an app.
 *
 * The apps only sign in: an account is made on the site (suypay.com, in the browser), with its company. A GitHub
 * login that has no account yet is sent back to the app with "signup_on_site", and nothing is created.
 */
const APP_RETURN = 'com.suypay.app://auth'
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/
const HANDOFF_TTL = 120
type Pending = { redirect: string; app?: string; port?: number }
const readPending = (raw: string | null): Pending | null => {
  if (!raw) return null
  try { return raw.startsWith('{') ? JSON.parse(raw) : { redirect: raw } } catch { return null }
}
const toApp = (params: Record<string, string>, port?: number) => `${port ? `http://127.0.0.1:${port}/auth` : APP_RETURN}?${new URLSearchParams(params)}`

async function startSession(c: Context, userId: string) {
  const token = randomString(48)
  await redis().set(`sess:${sha256(token)}`, userId, 'EX', SESSION_TTL)
  setCookie(c, SESSION_COOKIE, token, { ...cookieOpts(), maxAge: SESSION_TTL })
}

const cookieOpts = () => ({ httpOnly: true, secure: env.isProd, sameSite: 'Lax' as const, path: '/', domain: env.COOKIE_DOMAIN })
/** Must match the GitHub OAuth App's "Authorization callback URL" (GITHUB_CALLBACK_URL overrides) */
const callbackUrl = () => process.env.GITHUB_CALLBACK_URL || `${env.API_URL}/auth/github/callback`
/** Back to the panel after login. Server routes (the OAuth hand-off) stay on the site that started them. */
const back = (path: string) => (path.startsWith('/api/') ? `${env.APP_URL}${path}` : env.panelUrl(path))

// GitHub OAuth2 is the only way in.
auth.get('/github', async (c) => {
  const state = randomString(32)
  // only a path on this site: "//evil.com" and "/\\evil.com" are other sites to a browser
  const wanted = c.req.query('redirect') ?? ''
  const redirect = /^\/(?![\/\\])[^\s]*$/.test(wanted) ? wanted : '/app'
  // the phone app: the SHA-256 of its secret, so the end of this flow goes back to it (see APP_RETURN); the computer
  // app adds the local port it waits on
  const app = c.req.query('app')
  const port = Number(c.req.query('port'))
  const pending: Pending = { redirect, ...(app && CHALLENGE.test(app) ? { app, ...(Number.isInteger(port) && port >= 1024 && port <= 65535 ? { port } : {}) } : {}) }
  await redis().set(`oauth:${state}`, JSON.stringify(pending), 'EX', 600)
  setCookie(c, 'suypay_oauth', state, { ...cookieOpts(), maxAge: 600 })
  const url = new URL('https://github.com/login/oauth/authorize')
  url.searchParams.set('client_id', env.GITHUB_CLIENT_ID)
  url.searchParams.set('redirect_uri', callbackUrl())
  url.searchParams.set('scope', 'read:user user:email')
  url.searchParams.set('state', state)
  url.searchParams.set('allow_signup', 'true')
  return c.redirect(url.toString())
})

auth.get('/github/callback', async (c) => {
  const { code, state, error } = c.req.query()
  const cookieState = getCookie(c, 'suypay_oauth')
  const pending = readPending(state ? await redis().getdel(`oauth:${state}`) : null)
  deleteCookie(c, 'suypay_oauth', { path: '/', domain: env.COOKIE_DOMAIN })
  // started by the app: every ending, good or bad, goes back to it
  const fail = (reason: string) => c.redirect(pending?.app && state === cookieState ? toApp({ error: reason }, pending.port) : env.panelUrl(`/login?error=${encodeURIComponent(reason)}`))
  if (error) return fail(error)
  if (!code || !state || state !== cookieState || !pending) return fail('invalid_state')
  const redirect = pending.redirect

  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: callbackUrl() }),
  }).then((r) => r.json() as Promise<any>)
  if (!tokenRes.access_token) return fail(tokenRes.error ?? 'token_exchange_failed')

  const gh = (path: string) => fetch(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${tokenRes.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'suypay-pop' },
  }).then((r) => r.json() as Promise<any>)
  const [profile, emails] = await Promise.all([gh('/user'), gh('/user/emails').catch(() => [])])
  const email = profile.email ?? (Array.isArray(emails) ? emails.find((e: any) => e.primary && e.verified)?.email : null) ?? null
  if (!Number.isSafeInteger(profile?.id)) return fail('token_exchange_failed')

  // the apps never create an account: it has to exist already, made on the site, and be in a company
  if (pending.app) {
    const [known] = await sql`select u.id from users u where u.github_id = ${profile.id} and exists (select 1 from memberships m where m.user_id = u.id)`
    if (!known) return fail('signup_on_site')
  }

  const [user] = await sql`
    insert into users (id, github_id, login, name, email, avatar_url)
    values (${id('usr')}, ${profile.id}, ${profile.login}, ${profile.name}, ${email}, ${profile.avatar_url})
    on conflict (github_id) do update set login = excluded.login, name = excluded.name, email = coalesce(excluded.email, users.email), avatar_url = excluded.avatar_url
    returning *`

  // First login → personal organization
  const [hasOrg] = await sql`select 1 from memberships where user_id = ${user.id} limit 1`
  if (!hasOrg) {
    const orgId = id('org')
    const name = profile.name ?? profile.login
    await withUniqueSlug(profile.login, (slug) => sql.begin(async (tx) => {
      await tx`insert into organizations (id, name, slug) values (${orgId}, ${name}, ${slug})`
      await tx`insert into memberships (org_id, user_id, role) values (${orgId}, ${user.id}, 'owner')`
    }))
  }

  if (pending.app) {
    const handoff = randomString(43)
    await redis().set(`apphand:${sha256(handoff)}`, JSON.stringify({ user: user.id, challenge: pending.app, redirect }), 'EX', HANDOFF_TTL)
    return c.redirect(toApp({ code: handoff }, pending.port))
  }
  await startSession(c, user.id)
  return c.redirect(back(redirect))
})

/** The app trades the code from com.suypay.app://auth, plus its secret, for the session (used once, within 2 min) */
auth.post('/app/exchange', async (c) => {
  const input = await body(c, z.object({ code: z.string().regex(/^[A-Za-z0-9]{43}$/), verifier: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/) }).strict())
  const raw = await redis().getdel(`apphand:${sha256(input.code)}`)
  const h = raw ? JSON.parse(raw) as { user: string; challenge: string; redirect: string } : null
  const expected = Buffer.from(h?.challenge ?? '')
  const got = Buffer.from(createHash('sha256').update(input.verifier).digest('base64url'))
  if (!h || expected.length !== got.length || !timingSafeEqual(expected, got)) throw new ApiError(400, 'invalid_request', 'O login demorou demais ou não veio deste aparelho. Tente entrar de novo.', { code: 'invalid_grant' })
  await startSession(c, h.user)
  return c.json({ redirect: h.redirect })
})

auth.get('/me', async (c) => {
  const userId = await sessionUser(c)
  if (!userId) throw new ApiError(401, 'authentication', 'Not signed in')
  const [user] = await sql`select id, login, name, email, avatar_url, created_at from users where id = ${userId}`
  if (!user) throw new ApiError(401, 'authentication', 'Not signed in')
  const orgs = await sql`
    select o.id, o.name, o.slug, o.logo_key, o.suspended_at is not null as suspended, m.role, o.created_at from memberships m join organizations o on o.id = m.org_id
    where m.user_id = ${userId} order by m.created_at`
  return c.json({ user, organizations: orgs.map(({ logo_key, ...o }) => ({ ...o, logo_url: publicUrl(logo_key) })) })
})

auth.post('/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE)
  if (token) await redis().del(`sess:${sha256(token)}`)
  deleteCookie(c, SESSION_COOKIE, { path: '/', domain: env.COOKIE_DOMAIN })
  deleteCookie(c, SESSION_COOKIE, { path: '/' }) // a host-only cookie from before the shared one
  return c.json({ ok: true })
})
