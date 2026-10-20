import { createHash, sign, verify } from 'node:crypto'
import type { Context, Next } from 'hono'
import { sql } from './db.js'
import { appPublicKey, signingKey } from './keys.js'

// App ↔ vault: every private request is signed by the SuyPay app (Ed25519) over
//   "<timestamp>.<METHOD>.<path with query>.<sha256 of body>"
// and every answer is signed by the vault over "<timestamp>.<sha256 of body>". The vault holds only the app's public
// key, the app only the vault's: a leak of either side's config can't forge the other side. TLS stays underneath.
const WINDOW_S = 300

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('base64url')

export async function requireApp(c: Context, next: Next) {
  const ts = c.req.header('x-suy-timestamp') ?? ''
  const sig = c.req.header('x-suy-signature') ?? ''
  const body = await c.req.text()
  const url = new URL(c.req.url)
  const now = Math.floor(Date.now() / 1000)
  const fresh = /^\d{1,12}$/.test(ts) && Math.abs(now - Number(ts)) <= WINDOW_S
  const ok = fresh && sig.length > 0 && verify(null, Buffer.from(`${ts}.${c.req.method}.${url.pathname}${url.search}.${sha(body)}`), appPublicKey(), Buffer.from(sig, 'base64url'))
  if (!ok) return c.json({ error: { type: 'authentication', message: 'invalid signature' } }, 401)
  // each signature works once
  const [seen] = await sql`insert into nonces (signature, expires_at) values (${sha(sig)}, now() + make_interval(secs => ${WINDOW_S * 2})) on conflict do nothing returning 1 as ok`
  if (!seen) return c.json({ error: { type: 'authentication', message: 'replayed request' } }, 401)
  c.set('body' as never, body as never)
  await next()
  await signResponse(c)
}

async function signResponse(c: Context) {
  const res = c.res
  const text = await res.clone().text()
  const ts = String(Math.floor(Date.now() / 1000))
  const s = sign(null, Buffer.from(`${ts}.${sha(text)}`), signingKey()).toString('base64url')
  const headers = new Headers(res.headers)
  headers.set('x-suy-vault-timestamp', ts)
  headers.set('x-suy-vault-signature', s)
  c.res = new Response(text, { status: res.status, headers })
}

export const bodyOf = (c: Context): string => c.get('body' as never) as string
