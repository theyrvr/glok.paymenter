// Local dev: both Vercel functions in one Node process on :3000 (Vite proxies /api and /mcp here).
import { serve } from '@hono/node-server'
import root from './index.js'

serve({ fetch: root.fetch, port: 3000 }, (i) => console.log(`▲ suypay api + mcp on http://localhost:${i.port}`))
