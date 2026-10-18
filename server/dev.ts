// Local dev: both Vercel functions in one Node process on :3000 (Vite proxies /api and /mcp here).
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { app } from './app.js'
import { mcp } from './mcp/server.js'

const root = new Hono()
root.route('/', mcp)
root.route('/', app)

serve({ fetch: root.fetch, port: 3000 }, (i) => console.log(`▲ glok api + mcp on http://localhost:${i.port}`))
