import react from '@vitejs/plugin-react'
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { marked } from 'marked'
import { defineConfig, type Plugin } from 'vite'
import { robots, siteRoot, sitemap } from '../web/seo'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Every docs page also ships as static HTML (dist/<slug>/index.html) with its own title, description, canonical
 * and the page text, so search engines and link previews read it without running JavaScript. The browser still
 * loads the app, which takes over the same address. Plus robots.txt and sitemap.xml with the real domain.
 */
function docsSeo(): Plugin {
  let outDir = 'dist'
  return {
    name: 'suypay-docs-seo',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir },
    closeBundle() {
      const root = siteRoot()
      const origin = root ? `https://docs.${root}` : null
      const app = root ? `https://www.${root}` : 'https://SEU-DOMINIO'
      const api = root ? `https://api.${root}` : 'https://SEU-DOMINIO/api'
      const navSource = readFileSync(new URL('./src/nav.ts', import.meta.url), 'utf8')
      const pages = [...navSource.matchAll(/\{ slug: '([^']+)', title: '([^']+)', desc: '([^']+)' \}/g)].map((m) => ({ slug: m[1], title: m[2], desc: m[3] }))
      const contentDir = new URL('./src/content/', import.meta.url)
      const known = new Set(readdirSync(contentDir).map((f) => f.replace(/\.md$/, '')))
      const shell = readFileSync(`${outDir}/index.html`, 'utf8')
      for (const p of pages.filter((p) => known.has(p.slug))) {
        const md = readFileSync(new URL(`${p.slug}.md`, contentDir), 'utf8')
          .replaceAll('https://SEU-DOMINIO/api/', `${api}/`).replaceAll('https://SEU-DOMINIO/mcp', `${api}/mcp`).replaceAll('https://SEU-DOMINIO', app)
        const title = `${p.title} · SuyPay Docs`
        const url = origin ? `${origin}/${p.slug}` : null
        const head = [
          `<title>${esc(title)}</title>`,
          `<meta name="description" content="${esc(p.desc)}" />`,
          `<meta property="og:type" content="article" />`, `<meta property="og:site_name" content="SuyPay Docs" />`,
          `<meta property="og:title" content="${esc(title)}" />`, `<meta property="og:description" content="${esc(p.desc)}" />`,
          ...(url ? [`<link rel="canonical" href="${url}" />`, `<meta property="og:url" content="${url}" />`] : []),
        ].join('\n    ')
        const html = shell
          .replace(/<title>[\s\S]*?<\/title>/, '')
          .replace(/<meta name="description"[^>]*>/, '')
          .replace('</head>', `    ${head}\n  </head>`)
          .replace('<div id="root"></div>', `<div id="root"><main class="prerender">${marked.parse(md, { async: false }) as string}</main></div>`)
        mkdirSync(`${outDir}/${p.slug}`, { recursive: true })
        writeFileSync(`${outDir}/${p.slug}/index.html`, html)
      }
      writeFileSync(`${outDir}/robots.txt`, robots(origin, []))
      if (origin) writeFileSync(`${outDir}/sitemap.xml`, sitemap(origin, ['/', ...pages.filter((p) => known.has(p.slug)).map((p) => `/${p.slug}`)]))
    },
  }
}

// Served at the root of docs.<domain> by its own Vercel service, so assets live at "/" too.
// UI components are shared from apps/web.
export default defineConfig(() => ({
  base: '/',
  plugins: [react(), docsSeo()],
  resolve: { dedupe: ['react', 'react-dom'] },
  publicDir: '../web/public', // same favicon + provider logos
}))
