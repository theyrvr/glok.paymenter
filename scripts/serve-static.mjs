import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, request as httpRequest } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const project = fileURLToPath(new URL('../', import.meta.url))
const services = { web: 4173, docs: 4174, checkout: 4175, admin: 4176 }
const types = {
  '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
}

function apiPath(path) {
  return path === '/api' || path.startsWith('/api/') || path === '/mcp' || path.startsWith('/mcp/') || path === '/.well-known/oauth-authorization-server'
}

function headers(res, service, host, path) {
  if (service === 'web' || service === 'checkout' || service === 'admin') res.setHeader('Referrer-Policy', 'no-referrer')
  const privateHost = service === 'checkout' || service === 'admin' || /^(dash|oauth|checkout|pay|admin)\./.test(host)
  const privatePath = /^\/(app|pay|login|convite|oauth)(\/|$)/.test(path)
  if (privateHost || privatePath) res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  if (service === 'admin' || (service === 'web' && (/^(dash|oauth)\./.test(host) || /^\/(app|login|convite|oauth)(\/|$)/.test(path)))) {
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'")
  }
  if (service === 'docs' && (path.endsWith('.md') || /^\/llms.*\.txt$/.test(path))) {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('X-Robots-Tag', path.endsWith('.md') ? 'noindex' : 'noindex, nofollow')
  } else if (path === '/llms.txt') res.setHeader('Access-Control-Allow-Origin', '*')
}

function redirect(service, host, url, appUrl) {
  const path = url.pathname
  if (path === '/robots.txt' && (service === 'checkout' || service === 'admin' || /^(dash|oauth|checkout|pay|admin)\./.test(host))) return [307, '/robots-private.txt']
  if (service !== 'web' || !appUrl) return null
  let site
  try { site = new URL(appUrl) } catch { return null }
  if (!['http:', 'https:'].includes(site.protocol)) return null
  const root = site.hostname.replace(/^www\./, '').toLowerCase()
  const port = site.port ? `:${site.port}` : ''
  if (host === root) return [308, `${site.protocol}//www.${root}${port}${path}${url.search}`]
  if (host !== `www.${root}`) return null
  if (/^\/app(\/|$)/.test(path)) return [308, `${site.protocol}//dash.${root}${port}${path.slice(4) || '/'}${url.search}`]
  if (path === '/login' || /^\/convite\/[^/]+$/.test(path)) return [307, `${site.protocol}//dash.${root}${port}${path}${url.search}`]
  return null
}

function proxy(req, res, apiHost, apiPort) {
  let upstreamResponse
  const upstream = httpRequest({
    hostname: apiHost, port: apiPort, method: req.method, path: req.url,
    headers: { ...req.headers, 'x-forwarded-host': req.headers.host || '' },
  }, (response) => {
    upstreamResponse = response
    res.writeHead(response.statusCode || 502, response.headers)
    response.pipe(res)
  })
  // In particular, close SSE subscriptions when the browser disconnects after sending its request.
  res.on('close', () => { upstream.destroy(); upstreamResponse?.destroy() })
  upstream.on('error', () => {
    if (res.headersSent) return res.destroy()
    res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }).end('API indisponível')
  })
  req.on('aborted', () => upstream.destroy())
  req.pipe(upstream)
}

/** Serve one built application; the API proxy preserves old same-origin webhooks and OAuth/MCP paths. */
export function createStaticService(service, options = {}) {
  if (!Object.hasOwn(services, service)) throw new Error('Service must be web, docs, checkout or admin')
  const root = resolve(options.root || `${project}/apps/${service}/dist`)
  const apiHost = options.apiHost || process.env.API_HOST || '127.0.0.1'
  const apiPort = Number(options.apiPort || process.env.API_PORT || 3000)
  const appUrl = options.appUrl ?? process.env.APP_URL
  return createServer(async (req, res) => {
    let url, path
    try {
      url = new URL(req.url || '/', 'http://localhost')
      path = decodeURIComponent(url.pathname)
      if (path.includes('\0') || path.includes('\\') || path.split('/').some((part) => part === '.' || part === '..')) throw new Error('Invalid path')
    } catch { return res.writeHead(400).end('Bad Request') }
    if (apiPath(path)) return proxy(req, res, apiHost, apiPort)
    const host = (req.headers.host || '').split(':')[0].toLowerCase()
    headers(res, service, host, path)
    const target = redirect(service, host, url, appUrl)
    if (target) return res.writeHead(target[0], { Location: target[1] }).end()
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end()

    let file = resolve(root, `.${path}`)
    if (file !== root && !file.startsWith(root + sep)) return res.writeHead(400).end('Bad Request')
    try {
      let info = await stat(file)
      if (info.isDirectory()) { file = resolve(file, 'index.html'); info = await stat(file) }
      if (!info.isFile()) throw new Error('Not a file')
    } catch {
      // Vite's hashed files should fail as 404 instead of receiving the SPA HTML after a deploy.
      if (extname(path)) return res.writeHead(404).end('Not Found')
      file = resolve(root, 'index.html')
      try { await stat(file) } catch { return res.writeHead(503).end('Build indisponível') }
    }
    res.setHeader('Content-Type', types[extname(file).toLowerCase()] || 'application/octet-stream')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
    if (req.method === 'HEAD') return res.end()
    const stream = createReadStream(file)
    stream.on('error', () => res.destroy())
    stream.pipe(res)
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const service = process.argv[2]
  if (!Object.hasOwn(services, service || '')) throw new Error('Usage: node scripts/serve-static.mjs web|docs|checkout|admin')
  const host = process.env.STATIC_HOST || '127.0.0.1'
  const port = Number(process.env.PORT || services[service])
  createStaticService(service).listen(port, host, () => console.log(`Sarah ${service}: http://${host}:${port}`))
}
