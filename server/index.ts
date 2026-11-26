// API entry shared by the standalone Node service and the retained Vercel-compatible handler.
//   www.<domain>/api/*  → the dashboard calls it same-origin (session cookie)
//   api.<domain>/*      → the public API without the /api prefix: api.<domain>/v1/payments, api.<domain>/mcp
// The service receives the original path, so the api.<domain> form is mapped onto the /api routes here.
import { Hono } from 'hono'
import { app } from './app.js'
import { mcp } from './mcp/server.js'
import { metadata } from './services/oauth.js'

const root = new Hono()
root.use('*', async (c, next) => {
  c.header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  await next()
})
// RFC 8414: where OAuth clients (and MCP clients) discover the authorization server
root.get('/.well-known/oauth-authorization-server', (c) => c.json(metadata()))
root.route('/', mcp)
root.route('/', app)

/** api.<domain>/v1/x → /api/v1/x (paths already under /api or /mcp pass through) */
export function toInternal(req: Request): Request {
  const url = new URL(req.url)
  const host = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? url.host).toLowerCase()
  const p = url.pathname
  if (!host.startsWith('api.') || p === '/api' || p.startsWith('/api/') || p.startsWith('/mcp') || p.startsWith('/.well-known/')) return req
  url.pathname = p === '/' ? '/api/health' : `/api${p}`
  const hasBody = !['GET', 'HEAD'].includes(req.method)
  return new Request(url, { method: req.method, headers: req.headers, body: hasBody ? req.body : undefined, ...(hasBody ? { duplex: 'half' } : {}) } as RequestInit)
}

const entry = new Hono()
entry.all('*', (c) => root.fetch(toInternal(c.req.raw), c.env))

export default entry
