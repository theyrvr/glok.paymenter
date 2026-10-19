// Build-time SEO for both sites: robots.txt and sitemap.xml with the real domain, which only exists at build time
// (SITE_URL, or the production domain Vercel exposes as VERCEL_PROJECT_PRODUCTION_URL).
import type { Plugin } from 'vite'

/** "suypay.com" from SITE_URL / VERCEL_PROJECT_PRODUCTION_URL, without www. or docs. */
export function siteRoot(): string | null {
  const raw = process.env.SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL
  if (!raw) return null
  const host = raw.includes('://') ? new URL(raw).host : raw
  return host.replace(/^(www|docs|api|pay)\./, '')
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
    generateBundle() {
      const root = siteRoot()
      const origin = root ? `https://www.${root}` : null
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots(origin, ['/app', '/pay/', '/login', '/convite/', '/api/']) })
      if (origin) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap(origin, ['/']) })
    },
  }
}
