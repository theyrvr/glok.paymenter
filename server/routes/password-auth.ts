import { randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { setCookie } from 'hono/cookie'
import { z } from 'zod'
import { SESSION_COOKIE, SESSION_TTL } from '../auth.js'
import { env } from '../env.js'
import { sql } from '../lib/db.js'
import { ApiError } from '../lib/errors.js'
import { id, randomString, sha256 } from '../lib/ids.js'
import { hashPassword, verifyPassword } from '../lib/password.js'
import { submitPasswordEmail } from '../lib/password-email.js'
import { redis } from '../lib/redis.js'
import { withUniqueSlug } from '../lib/slug.js'
import { body } from '../lib/validate.js'

export const passwordAuth = new Hono()

const emailSchema = z.string().trim().toLowerCase().email().max(254)
const passwordSchema = z.string().min(12).refine((value) => Buffer.byteLength(value, 'utf8') <= 1024)
const tokenSchema = z.string().regex(/^[0-9a-f]{64}$/)
const challenge = z.string().min(1).max(4096)
const common = { turnstile: challenge }
const invalid = () => new ApiError(400, 'invalid_request', 'Este link não é válido ou já venceu.')
const unavailable = () => new ApiError(503, 'api_error', 'Este acesso está indisponível no momento.')
const generic = { ok: true }
// Use one atomic operation and fail closed if Redis cannot enforce the limit.
// INCR/EXPIRE in a MULTI can return per-command errors without rejecting.
async function authRateLimit(bucket: string, limit: number, windowSec: number) {
  const key = `rl:${bucket}:${Math.floor(Date.now() / 1000 / windowSec)}`
  let count: unknown
  try {
    count = await redis().eval(
      "local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end; return n",
      1, key, windowSec,
    )
  } catch {
    throw unavailable()
  }
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) throw unavailable()
  if (count > limit) throw new ApiError(429, 'rate_limit', 'Muitas requisições. Tente em alguns segundos.')
}
// Remove only after deployment-specific proxy, mail, concurrency and end-to-end
// security review. An environment variable alone cannot enable unfinished work.
const PASSWORD_AUTH_REVIEWED = false

// These routes remain disabled until the migration, e-mail delivery, Turnstile
// and the client screens have been configured and reviewed together.
passwordAuth.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  if (!PASSWORD_AUTH_REVIEWED || process.env.EMAIL_PASSWORD_AUTH_ENABLED !== 'true') throw unavailable()
  // The current transactional adapter requires all four OCI SMTP settings.
  // Do not let login work while recovery/verification cannot be configured.
  if (!process.env.OCI_EMAIL_SMTP_HOST || !process.env.OCI_EMAIL_SMTP_USER
    || !process.env.OCI_EMAIL_SMTP_PASSWORD || !process.env.OCI_EMAIL_FROM
    || !process.env.TURNSTILE_SECRET_KEY || !process.env.TURNSTILE_HOSTNAMES) throw unavailable()
  const origin = c.req.header('origin')
  const allowed = [env.APP_URL, env.DASH_URL].filter((x): x is string => !!x).map((x) => new URL(x).origin)
  if (!origin || !allowed.includes(origin)) throw new ApiError(403, 'permission', 'Pedido de outra origem.')
  if (!(c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    throw new ApiError(415, 'invalid_request', 'Use JSON nesta requisição.')
  }
  // The app's sign-in handoff is intentionally GitHub-only: no password route
  // creates app handoffs or accepts PKCE/app parameters.
  if (/SuyPayApp/i.test(c.req.header('user-agent') ?? '') && c.req.path.endsWith('/register')) {
    throw new ApiError(403, 'permission', 'Crie sua conta no site.')
  }
  // Only configure this after the ingress is known to strip the client's
  // header and replace it with the verified connection address. No forwarded
  // chain or guessed default is safe at this authentication boundary.
  const header = process.env.EMAIL_PASSWORD_TRUSTED_IP_HEADER
  if (header !== 'cf-connecting-ip' && header !== 'x-real-ip') throw unavailable()
  const ip = (c.req.header(header) ?? '').trim()
  if (!isIP(ip)) throw unavailable()
  await authRateLimit(`password:ip:${sha256(ip)}`, 60, 600)
  if (c.req.path.endsWith('/register') || c.req.path.endsWith('/forgot')) {
    await authRateLimit(`password:mail-ip:${sha256(ip)}`, 5, 3600)
  }
  await next()
})

// Bound JSON before body() buffers it, including chunked requests.
passwordAuth.use('*', bodyLimit({
  maxSize: 16 * 1024,
  onError: (c) => c.json({ error: { type: 'invalid_request', message: 'Pedido grande demais.' } }, 413),
}))

async function checkChallenge(token: string, action: string) {
  try {
    const { verifyTurnstile } = await import('../lib/turnstile.js')
    if (await verifyTurnstile(token, action)) return
  } catch {
    throw unavailable()
  }
  throw new ApiError(403, 'permission', 'Não foi possível confirmar a verificação. Tente novamente.')
}

async function send(to: string, subject: string, text: string) {
  await submitPasswordEmail({ to, subject, text }, async (message) => {
    const { sendTransactionalEmail } = await import('../lib/transactional-email.js')
    await sendTransactionalEmail(message)
  }, () => {
    console.error('[password-auth] transactional email submission failed')
  })
}

const newToken = () => randomBytes(32).toString('hex')
const addressLimit = (email: string, operation: string, limit: number) => authRateLimit(`password:${operation}:${sha256(email)}`, limit, 900)
const link = (path: string, token: string) => `${env.panelUrl(path)}#token=${token}`

async function versionedSession(c: Context, user: string, version: number) {
  const token = randomString(48)
  await redis().set(`sess:${sha256(token)}`, JSON.stringify({ user, passwordVersion: version }), 'EX', SESSION_TTL)
  setCookie(c, SESSION_COOKIE, token, { httpOnly: true, secure: env.isProd, sameSite: 'Lax', path: '/', domain: env.COOKIE_DOMAIN, maxAge: SESSION_TTL })
}

// The password is deliberately chosen only after the address holder proves
// control of the inbox; accepting an attacker's password here enables account
// pre-hijacking when the actual owner clicks a verification link.
passwordAuth.post('/register', async (c) => {
  const input = await body(c, z.object({ email: emailSchema, name: z.string().trim().min(1).max(100), ...common }).strict())
  await addressLimit(input.email, 'register', 4)
  await checkChallenge(input.turnstile, 'register')
  const token = newToken()
  const userId = id('usr')
  const created = await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${input.email}, 0))`
    const [existing] = await tx`select user_id, verified_at from email_credentials where email = ${input.email} for update`
    const [existingUser] = await tx`select id from users where lower(btrim(email)) = ${input.email} and id <> ${existing?.user_id ?? ''} limit 1`
    if (existing?.verified_at || existingUser) return false
    const target = existing?.user_id ?? userId
    if (!existing) {
      await tx`insert into users (id, github_id, login, name, email, email_verified) values (${target}, null, ${`email-${randomString(24)}`}, ${input.name}, ${input.email}, false)`
      // This sentinel cannot verify as a password and is replaced only after
      // the token holder chooses their own password.
      await tx`insert into email_credentials (user_id, email, password_hash) values (${target}, ${input.email}, 'pending')`
    }
    // Keep earlier unexpired links valid if this delivery fails or arrives out
    // of order. Verification consumes all of them atomically.
    await tx`insert into email_credential_tokens (token_hash, user_id, purpose, expires_at) values (${sha256(token)}, ${target}, 'verify', now() + interval '24 hours')`
    return true
  })
  if (created) {
    await send(input.email, 'Sua conta Sarah', `Para confirmar seu e-mail e escolher sua senha, abra: ${link('/login/verificar', token)}\nO link vence em 24 horas.`)
  }
  return c.json(generic)
})

passwordAuth.post('/verify', async (c) => {
  const input = await body(c, z.object({ token: tokenSchema, password: passwordSchema, ...common }).strict())
  await authRateLimit(`password:verify:${sha256(input.token)}`, 5, 900)
  await checkChallenge(input.turnstile, 'verify')
  const hash = await hashPassword(input.password)
  const result = await withUniqueSlug('empresa', (slug) => sql.begin(async (tx) => {
    const [candidate] = await tx`
      select ec.email, ec.user_id from email_credential_tokens t
      join email_credentials ec on ec.user_id = t.user_id
      where t.token_hash = ${sha256(input.token)} and t.purpose = 'verify'`
    if (!candidate) return null
    await tx`select pg_advisory_xact_lock(hashtextextended(${candidate.email}, 0))`
    await tx`select user_id from email_credentials where user_id = ${candidate.user_id} for update`
    const [entry] = await tx`
      select t.user_id, u.name, ec.email from email_credential_tokens t
      join email_credentials ec on ec.user_id = t.user_id
      join users u on u.id = t.user_id
      where t.token_hash = ${sha256(input.token)} and t.purpose = 'verify'
        and t.expires_at > now() and t.consumed_at is null and ec.verified_at is null
      for update of t`
    if (!entry) return null
    const [conflict] = await tx`select id from users where lower(btrim(email)) = ${entry.email} and id <> ${entry.user_id} limit 1`
    if (conflict) return null
    await tx`update email_credential_tokens set consumed_at = now() where user_id = ${entry.user_id} and purpose = 'verify' and consumed_at is null`
    await tx`update email_credentials set password_hash = ${hash}, verified_at = now(), password_changed_at = now() where user_id = ${entry.user_id}`
    await tx`update users set email_verified = true where id = ${entry.user_id}`
    const orgId = id('org')
    await tx`insert into organizations (id, name, slug) values (${orgId}, ${entry.name}, ${slug})`
    await tx`insert into memberships (org_id, user_id, role) values (${orgId}, ${entry.user_id}, 'owner')`
    return true
  }))
  if (!result) throw invalid()
  // Confirmation does not create a session; the owner logs in explicitly.
  return c.json(generic)
})

passwordAuth.post('/login', async (c) => {
  const input = await body(c, z.object({ email: emailSchema, password: z.string().max(1024), ...common }).strict())
  await addressLimit(input.email, 'login', 10)
  await checkChallenge(input.turnstile, 'login')
  const [credential] = await sql`
    select ec.user_id, ec.password_hash, ec.verified_at, ec.session_version
    from email_credentials ec
    where ec.email = ${input.email}
      and not exists (
        select 1 from users u where lower(btrim(u.email)) = ec.email and u.id <> ec.user_id
      )`
  // A fixed valid dummy hash keeps missing and unverified accounts on the
  // expensive verification path without persisting or disclosing a password.
  const dummy = 'scrypt$32768$8$3$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000'
  const matched = await verifyPassword(input.password, credential?.verified_at ? credential.password_hash : dummy)
  if (!credential?.verified_at || !matched) throw new ApiError(401, 'authentication', 'E-mail ou senha incorretos.')
  await versionedSession(c, credential.user_id, credential.session_version)
  return c.json(generic)
})

passwordAuth.post('/forgot', async (c) => {
  const input = await body(c, z.object({ email: emailSchema, ...common }).strict())
  await addressLimit(input.email, 'forgot', 4)
  await checkChallenge(input.turnstile, 'forgot')
  const token = newToken()
  const [credential] = await sql`select user_id from email_credentials where email = ${input.email} and verified_at is not null`
  if (credential) {
    await sql.begin(async (tx) => {
      await tx`select user_id from email_credentials where user_id = ${credential.user_id} for update`
      // Keep earlier links valid until one reset consumes all of them.
      await tx`insert into email_credential_tokens (token_hash, user_id, purpose, expires_at) values (${sha256(token)}, ${credential.user_id}, 'reset', now() + interval '30 minutes')`
    })
  }
  if (credential) {
    await send(input.email, 'Acesso à sua conta Sarah', `Para escolher outra senha, abra: ${link('/login/redefinir', token)}\nO link vence em 30 minutos. Se não pediu isso, ignore esta mensagem.`)
  }
  return c.json(generic)
})

passwordAuth.post('/reset', async (c) => {
  const input = await body(c, z.object({ token: tokenSchema, password: passwordSchema, ...common }).strict())
  await authRateLimit(`password:reset:${sha256(input.token)}`, 5, 900)
  await checkChallenge(input.turnstile, 'reset')
  const hash = await hashPassword(input.password)
  const changed = await sql.begin(async (tx) => {
    const [candidate] = await tx`select user_id from email_credential_tokens where token_hash = ${sha256(input.token)} and purpose = 'reset'`
    if (!candidate) return false
    await tx`select user_id from email_credentials where user_id = ${candidate.user_id} for update`
    const [entry] = await tx`
      select t.user_id from email_credential_tokens t
      join email_credentials ec on ec.user_id = t.user_id
      where t.token_hash = ${sha256(input.token)} and t.purpose = 'reset'
        and t.expires_at > now() and t.consumed_at is null and ec.verified_at is not null
      for update of t`
    if (!entry) return false
    await tx`update email_credential_tokens set consumed_at = now() where user_id = ${entry.user_id} and purpose = 'reset' and consumed_at is null`
    await tx`update email_credentials set password_hash = ${hash}, password_changed_at = now(), session_version = session_version + 1 where user_id = ${entry.user_id}`
    return true
  })
  if (!changed) throw invalid()
  return c.json(generic)
})
