import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { env } from '../env.js'
import { SESSION_COOKIE, SESSION_TTL, sessionUser } from '../auth.js'
import { sql } from '../lib/db.js'
import { ApiError } from '../lib/errors.js'
import { id, randomString, sha256 } from '../lib/ids.js'
import { redis } from '../lib/redis.js'
import { withUniqueSlug } from '../lib/slug.js'
import { publicUrl } from '../lib/storage.js'

export const auth = new Hono()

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
  await redis().set(`oauth:${state}`, redirect, 'EX', 600)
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
  if (error) return c.redirect(env.panelUrl(`/login?error=${encodeURIComponent(error)}`))
  const cookieState = getCookie(c, 'suypay_oauth')
  const redirect = state ? await redis().getdel(`oauth:${state}`) : null
  deleteCookie(c, 'suypay_oauth', { path: '/', domain: env.COOKIE_DOMAIN })
  if (!code || !state || state !== cookieState || !redirect) return c.redirect(env.panelUrl('/login?error=invalid_state'))

  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: callbackUrl() }),
  }).then((r) => r.json() as Promise<any>)
  if (!tokenRes.access_token) return c.redirect(env.panelUrl(`/login?error=${encodeURIComponent(tokenRes.error ?? 'token_exchange_failed')}`))

  const gh = (path: string) => fetch(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${tokenRes.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'suypay-pop' },
  }).then((r) => r.json() as Promise<any>)
  const [profile, emails] = await Promise.all([gh('/user'), gh('/user/emails').catch(() => [])])
  const email = profile.email ?? (Array.isArray(emails) ? emails.find((e: any) => e.primary && e.verified)?.email : null) ?? null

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

  const token = randomString(48)
  await redis().set(`sess:${sha256(token)}`, user.id, 'EX', SESSION_TTL)
  setCookie(c, SESSION_COOKIE, token, { ...cookieOpts(), maxAge: SESSION_TTL })
  return c.redirect(back(redirect))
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
