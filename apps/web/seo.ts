// Build-time SEO for both sites: robots.txt and sitemap.xml with the real domain, which only exists at build time
// (SITE_URL, or the production domain Vercel exposes as VERCEL_PROJECT_PRODUCTION_URL).
import type { Plugin } from 'vite'

/** "suypay.com" from SITE_URL / VERCEL_PROJECT_PRODUCTION_URL, without www. or docs. */
export function siteRoot(): string | null {
  const raw = process.env.SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL
  if (!raw) return null
  const host = raw.includes('://') ? new URL(raw).host : raw
  return host.replace(/^(www|docs|api|pay|dash|oauth)\./, '')
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

export function sitemap(origin: string, paths: string[]) {
  const today = new Date().toISOString().slice(0, 10)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths
    .map((p) => `  <url><loc>${xml(origin + p)}</loc><lastmod>${today}</lastmod></url>`).join('\n')}\n</urlset>\n`
}

export function robots(origin: string | null, disallow: string[]) {
  return ['User-agent: *', 'Allow: /', ...disallow.map((d) => `Disallow: ${d}`), ...(origin ? [`Sitemap: ${origin}/sitemap.xml`] : []), ''].join('\n')
}

/** The marketing site: only the landing page is public; the panel, payment links and invites stay out of search. */
export function webSeo(): Plugin {
  return {
    name: 'suypay-web-seo',
    apply: 'build',
    // index.html is written for suypay.com; another domain at build time gets its own canonical and preview image
    transformIndexHtml(html) {
      const root = siteRoot()
      return root && root !== 'suypay.com' ? html.replaceAll('https://www.suypay.com', `https://www.${root}`) : html
    },
    generateBundle() {
      const root = siteRoot()
      const origin = root ? `https://www.${root}` : null
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots(origin, ['/app', '/pay/', '/login', '/convite/', '/oauth/', '/api/']) })
      if (origin) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap(origin, ['/', '/marca', '/privacidade', '/termos']) })
      // AI assistants look for /llms.txt at the site's root: it points to the docs, where the full one lives
      const docs = `https://docs.${root ?? 'suypay.com'}`
      this.emitFile({ type: 'asset', fileName: 'llms.txt', source: `# SuyPay\n\n> Orquestrador de pagamentos brasileiro: uma API e um painel para receber por Pix, boleto e cartão em várias contas, com roteamento, Pix Automático, link de pagamento, saques, contestações (MED e chargeback) e webhooks.\n\n- [Documentação para IAs (índice)](${docs}/llms.txt)\n- [Documentação completa num arquivo](${docs}/llms-full.txt)\n- [Use com IA: Claude, Codex, ChatGPT, Lovable, Cursor](${docs}/ai)\n- [API (OpenAPI)](https://api.${root ?? 'suypay.com'}/openapi.json)\n` })
    },
  }
}
