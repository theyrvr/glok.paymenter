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
import { createPlatformAdminHandoff } from '../admin-auth.js'
import { passwordAuth } from './password-auth.js'

export const auth = new Hono()
auth.route('/email', passwordAuth)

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
 * The apps only sign in: an account is made on the site (sarah.rest, in the browser), with its company. A GitHub
 * login that has no account yet is sent back to the app with "signup_on_site", and nothing is created.
 */
const APP_RETURN = 'com.suypay.app://auth'
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/
const HANDOFF_TTL = 300
type Pending = { redirect: string; app?: string; port?: number; surface?: 'admin' }
const readPending = (raw: string | null): Pending | null => {
  if (!raw) return null
  try { return raw.startsWith('{') ? JSON.parse(raw) : { redirect: raw } } catch { return null }
}
const toApp = (params: Record<string, string>, port?: number) => `${port ? `http://127.0.0.1:${port}/auth` : APP_RETURN}?${new URLSearchParams(params)}`
/** A flow started by an app carries it in its state too, so even a lost or expired one goes back to the app */
const APP_STATE = 'a.'

/*
 * Back to the phone app with a page, not a bare redirect. Chrome only follows a jump to an app's scheme by itself
 * when the person touched something in that chain; when GitHub approves on its own (already authorized), there
 * was no touch, the jump was dropped and the person stayed in the browser, on the site. So the page tries by
 * itself (an intent: link on Android, which names the app package) and has a button, which always works.
 */
function backToAppPage(c: Context, params: Record<string, string>) {
  const scheme = toApp(params)
  const query = new URLSearchParams(params).toString()
  const android = /Android/i.test(c.req.header('user-agent') ?? '')
  const target = android ? `intent://auth?${query}#Intent;scheme=com.suypay.app;package=com.suypay.app;end` : scheme
  const failed = !!params.error
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  return c.html(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="dark light"><meta name="robots" content="noindex"><title>Voltar para o app · Sarah</title>
<style>
:root{--bg:#0c0b0d;--text:#f4f1f2;--muted:#a49ca0;--line:#2a2629;--brand:#ff3d7f;--on:#1a0510}
@media (prefers-color-scheme:light){:root{--bg:#f7f4f2;--text:#17131a;--muted:#6b6268;--line:#e4dde0}}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:var(--bg);color:var(--text);font:16px/1.5 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{min-height:100%;display:grid;place-content:center;gap:20px;padding:32px 24px;text-align:center;max-width:420px;margin:0 auto}
.mark{width:40px;height:40px;border-radius:10px;background:var(--brand);display:grid;place-items:center;margin:0 auto;animation:in .6s cubic-bezier(.05,.7,.1,1) both}
h1{font-size:22px;letter-spacing:-.02em;margin:0;animation:rise .7s cubic-bezier(.25,1,.5,1) .08s both}p{margin:0;color:var(--muted);animation:rise .7s cubic-bezier(.25,1,.5,1) .16s both}
a.btn{display:inline-flex;justify-content:center;align-items:center;height:48px;padding:0 22px;border-radius:12px;background:var(--brand);color:var(--on);font-weight:600;text-decoration:none;animation:rise .7s cubic-bezier(.25,1,.5,1) .24s both}
hr{border:0;border-top:1px solid var(--line);width:100%;margin:4px 0;transform-origin:left;animation:draw .9s cubic-bezier(.25,1,.5,1) .3s both}
@keyframes in{from{transform:scale(.6);opacity:0}}@keyframes rise{from{transform:translateY(100%);clip-path:inset(-100% 0 100% 0)}to{clip-path:inset(-20% 0 -20% 0)}}@keyframes draw{from{transform:scaleX(0)}}
</style></head><body><main>
<div class="mark" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 32 40"><path d="M30 5H13.5a7.5 7.5 0 0 0 0 15h5a7.5 7.5 0 0 1 0 15H2" fill="none" stroke="currentColor" stroke-width="7" style="color:var(--on)"/></svg></div>
<h1>${failed ? 'Volte para o app' : 'Pronto, volte para o app'}</h1>
<p>${failed ? 'O login não terminou. O app mostra o que aconteceu.' : 'Se o app Sarah não abriu sozinho, toque no botão.'}</p>
<hr><a class="btn" id="go" href="${esc(target)}">Abrir o app Sarah</a>
</main><script>setTimeout(function(){location.href=${JSON.stringify(target).replace(/</g, '\\u003c')}},60)</script></body></html>`)
}

async function startSession(c: Context, userId: string) {
  const token = randomString(48)
  await redis().set(`sess:${sha256(token)}`, userId, 'EX', SESSION_TTL)
  setCookie(c, SESSION_COOKIE, token, { ...cookieOpts(), maxAge: SESSION_TTL })
}

const cookieOpts = () => ({ httpOnly: true, secure: env.isProd, sameSite: 'Lax' as const, path: '/', domain: env.COOKIE_DOMAIN })
/** Must match the GitHub OAuth App's "Authorization callback URL" (GITHUB_CALLBACK_URL overrides) */
const callbackUrl = () => process.env.GITHUB_CALLBACK_URL || `${env.API_URL}/auth/github/callback`
/** Back to the panel after login. Server routes (the OAuth hand-off) stay on the site that started them. */
const back = (path: string, surface?: Pending['surface']) => (
  surface === 'admin' ? env.adminUrl(path) : path.startsWith('/api/') ? `${env.APP_URL}${path}` : env.panelUrl(path)
)

// GitHub OAuth2 remains available independently of password authentication.
auth.get('/github', async (c) => {
  const app = c.req.query('app')
  const fromApp = !!app && CHALLENGE.test(app)
  const state = `${fromApp ? APP_STATE : ''}${randomString(32)}`
  // only a path on this site: "//evil.com" and "/\\evil.com" are other sites to a browser
  const wanted = c.req.query('redirect') ?? ''
  const redirect = /^\/(?![\/\\])[^\s]*$/.test(wanted) ? wanted : '/app'
  // the phone app: the SHA-256 of its secret, so the end of this flow goes back to it (see APP_RETURN); the computer
  // app adds the local port it waits on
  const port = Number(c.req.query('port'))
  const surface = c.req.query('surface') === 'admin' ? 'admin' as const : undefined
  const pending: Pending = {
    redirect,
    ...(surface && !fromApp ? { surface } : {}),
    ...(fromApp ? { app: app!, ...(Number.isInteger(port) && port >= 1024 && port <= 65535 ? { port } : {}) } : {}),
  }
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
  // Started by an app: every ending, good or bad, goes back to it. The app's flow doesn't need this browser's cookie:
  // GitHub may have opened in another browser than the one that started it (the app without its browser tab, a
  // default browser that isn't Chrome), and the code it gets is worthless without the secret only the app holds.
  const fromApp = !!state?.startsWith(APP_STATE)
  const toTheApp = (params: Record<string, string>) => (pending?.port ? c.redirect(toApp(params, pending.port)) : backToAppPage(c, params))
  const fail = (reason: string) => (
    fromApp
      ? toTheApp({ error: reason })
      : c.redirect((pending?.surface === 'admin' ? env.adminUrl : env.panelUrl).call(env, `/login?error=${encodeURIComponent(reason)}`))
  )
  if (error) return fail(error)
  if (!code || !state || !pending || (fromApp ? !pending.app : state !== cookieState)) return fail('invalid_state')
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
  // GitHub's `/user` response does not prove that a visible e-mail is verified.
  // Keep a profile e-mail only when the scoped e-mail endpoint attests it; the
  // platform-admin bootstrap relies on this flag.
  const verified = Array.isArray(emails)
    ? emails.filter((entry: any) => entry?.verified === true && typeof entry.email === 'string')
    : []
  const profileEmail = typeof profile?.email === 'string' ? profile.email.trim().toLowerCase() : null
  const emailEntry = verified.find((entry: any) => entry.primary)
    ?? verified.find((entry: any) => entry.email.trim().toLowerCase() === profileEmail)
    ?? null
  const email = emailEntry?.email ?? null
  const emailVerified = !!emailEntry
  if (!Number.isSafeInteger(profile?.id)) return fail('token_exchange_failed')

  // the apps never create an account: it has to exist already, made on the site, and be in a company
  if (pending.app) {
    const [known] = await sql`select u.id from users u where u.github_id = ${profile.id} and exists (select 1 from memberships m where m.user_id = u.id)`
    if (!known) return fail('signup_on_site')
  }

  const [user] = await sql.begin(async (tx) => {
    // Serialize a GitHub e-mail update with password registration and
    // confirmation, without ever linking the two identities.
    // Always take the lock: an in-flight OAuth callback may have started
    // before a deployment changes the password-auth feature flag.
    if (email) {
      await tx`select pg_advisory_xact_lock(hashtextextended(${email.trim().toLowerCase()}, 0))`
    }
    return tx`
      insert into users (id, github_id, login, name, email, email_verified, avatar_url)
      values (${id('usr')}, ${profile.id}, ${profile.login}, ${profile.name}, ${email}, ${emailVerified}, ${profile.avatar_url})
      on conflict (github_id) do update set
        login = excluded.login,
        name = excluded.name,
        email = coalesce(excluded.email, users.email),
        email_verified = case when excluded.email is not null then excluded.email_verified else users.email_verified end,
        avatar_url = excluded.avatar_url
      returning *`
  })

  // First login → personal organization
  const [hasOrg] = await sql`select 1 from memberships where user_id = ${user.id} limit 1`
  if (!hasOrg && pending.surface !== 'admin') {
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
    return toTheApp({ code: handoff })
  }
  if (pending.surface === 'admin') {
    const target = new URL(redirect, 'https://admin.invalid')
    const handoffState = target.pathname === '/api/admin/auth/callback' ? target.searchParams.get('state') : null
    if (!handoffState || !/^[A-Za-z0-9]{32}$/.test(handoffState)) return fail('invalid_state')
    const handoff = await createPlatformAdminHandoff(user.id, handoffState)
    const adminCallback = new URL(env.adminUrl(redirect))
    adminCallback.searchParams.set('code', handoff)
    return c.redirect(adminCallback.toString())
  }
  await startSession(c, user.id)
  return c.redirect(back(redirect, pending.surface))
})

/** The app trades the code from com.suypay.app://auth, plus its secret, for the session (used once, within 5 min) */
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
