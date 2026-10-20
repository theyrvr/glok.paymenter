import { serve } from '@hono/node-server'
import app from './index.js'

serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 8788) }, (i) => console.log(`vault on http://localhost:${i.port}`))
