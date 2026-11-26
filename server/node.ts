import { serve } from '@hono/node-server'
import app from './index.js'

// Local-only by default. Cloudflare Tunnel reaches this listener without opening a public port.
const hostname = process.env.API_HOST || '127.0.0.1'
const port = Number(process.env.API_PORT || 3000)
serve({ fetch: (request) => {
  // HTTP cron routes are retained for Vercel, but are not exposed by the standalone server.
  const path = new URL(request.url).pathname
  if (/^\/(?:api\/)?cron(?:\/|$)/.test(path)) return new Response('Not found', { status: 404 })
  return app.fetch(request)
}, hostname, port }, (info) => console.log(`Sarah API: http://${hostname}:${info.port}`))
