// Dev server in ONE Node process, ONE port, routed by Host:
//   http://localhost:5173        → landing + dashboard at /app (apps/web) + /api, /mcp (Hono)
//   http://dash.localhost:5173   → dashboard at the root, like dash.<domain>
//   http://docs.localhost:5173   → documentation (apps/docs)
//   http://admin.localhost:5173  → private platform administration (apps/admin)
//   http://api.localhost:5173    → public API without the /api prefix + /mcp (same as api.<domain>)
//   http://checkout.localhost:5173 → customer payment pages (pay.localhost still works)
//   http://localhost:8788        → the test card vault (vault/), when vault/.env exists: its own origin, like in production
// Browsers resolve *.localhost to 127.0.0.1, so no /etc/hosts edits.
// Single process on purpose: several node/npm/esbuild processes trip Android's
// phantom-process killer under Termux/proot (signal 9).
import { getRequestListener } from '@hono/node-server'
import { existsSync } from 'node:fs'
import { createServer as createHttp } from 'node:http'
import { createServer as createVite } from 'vite'
import backend from '../server/index.js'

const PORT = Number(process.env.PORT ?? 5173)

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
const admin = await vite('apps/admin', 24680)

createHttp((req, res) => {
  const host = (req.headers.host ?? '').toLowerCase()
  if (host.startsWith('api.')) return api(req, res)
  if (req.url?.startsWith('/api/') || req.url === '/api' || req.url?.startsWith('/mcp')) return api(req, res)
  if (host.startsWith('docs.')) return docs.middlewares(req, res)
  if (host.startsWith('admin.')) return admin.middlewares(req, res)
  return web.middlewares(req, res)
}).listen(PORT, () => {
  console.log(`▲ app   http://localhost:${PORT}`)
  console.log(`▲ dash  http://dash.localhost:${PORT}`)
  console.log(`▲ docs  http://docs.localhost:${PORT}`)
  console.log(`▲ admin http://admin.localhost:${PORT}`)
  console.log(`▲ api   http://api.localhost:${PORT}/v1 · mcp http://api.localhost:${PORT}/mcp (e /api no app)`)
  console.log(`▲ checkout http://checkout.localhost:${PORT}/<payment-id>`)
  console.log('  backend sem hot-reload: reinicie após editar server/*')
})

// The vault keeps its own variables (vault/.env) and its own port. Same process, so Termux doesn't kill it.
const VAULT_PORT = Number(process.env.VAULT_PORT ?? 8788)
if (existsSync('vault/.env')) {
  process.loadEnvFile('vault/.env')
  const vault = (await import('../vault/src/index.js')).default
  createHttp(getRequestListener(vault.fetch)).listen(VAULT_PORT, () => console.log(`▲ vault http://localhost:${VAULT_PORT} (cofre de teste)`))
} else console.log('  sem vault/.env: cofre de cartões desligado (veja vault/README.md)')

const stop = async () => { await Promise.allSettled([web.close(), docs.close(), admin.close()]); process.exit(0) }
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
