// Dev server in ONE Node process, ONE port, routed by Host:
//   http://localhost:5173        → dashboard + landing (apps/web)  + /api, /mcp (Hono)
//   http://docs.localhost:5173   → documentation (apps/docs)
// Browsers resolve *.localhost to 127.0.0.1, so no /etc/hosts edits.
// Single process on purpose: several node/npm/esbuild processes trip Android's
// phantom-process killer under Termux/proot (signal 9).
import { getRequestListener } from '@hono/node-server'
import { Hono } from 'hono'
import { createServer as createHttp } from 'node:http'
import { createServer as createVite } from 'vite'
import { app } from '../server/app.js'
import { mcp } from '../server/mcp/server.js'

const PORT = Number(process.env.PORT ?? 5173)

const backend = new Hono()
backend.route('/', mcp)
backend.route('/', app)
const api = getRequestListener(backend.fetch)

const vite = (root: string, hmrPort: number) =>
  createVite({
    root,
    configFile: `${root}/vite.config.ts`,
    appType: 'spa',
    clearScreen: false,
    server: { middlewareMode: true, hmr: { port: hmrPort }, watch: { ignored: ['**/node_modules/**', '**/dist/**'] } },
  })

const web = await vite('apps/web', 24678)
const docs = await vite('apps/docs', 24679)

createHttp((req, res) => {
  const host = (req.headers.host ?? '').toLowerCase()
  if (host.startsWith('docs.')) return docs.middlewares(req, res)
  if (req.url?.startsWith('/api/') || req.url === '/api' || req.url?.startsWith('/mcp')) return api(req, res)
  return web.middlewares(req, res)
}).listen(PORT, () => {
  console.log(`▲ app   http://localhost:${PORT}`)
  console.log(`▲ docs  http://docs.localhost:${PORT}`)
  console.log(`▲ api   http://localhost:${PORT}/api · mcp http://localhost:${PORT}/mcp`)
  console.log('  backend sem hot-reload: reinicie após editar server/*')
})

const stop = async () => { await Promise.allSettled([web.close(), docs.close()]); process.exit(0) }
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
