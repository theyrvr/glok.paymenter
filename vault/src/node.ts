import { serve } from '@hono/node-server'
import app from './index.js'

// Separate process, environment and database from the API; its tunnel must be configured separately.
const hostname = process.env.VAULT_HOST || '127.0.0.1'
const port = Number(process.env.VAULT_PORT || 8788)
serve({ fetch: (request) => {
  if (/^\/cron(?:\/|$)/.test(new URL(request.url).pathname)) return new Response('Not found', { status: 404 })
  return app.fetch(request)
}, hostname, port }, (info) => console.log(`Sarah vault: http://${hostname}:${info.port}`))
