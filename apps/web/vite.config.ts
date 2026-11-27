import react from '@vitejs/plugin-react'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, defineConfig, type Plugin } from 'vite'
import { PUBLIC_WEB_PAGES, siteRoot, webSeo } from './seo'

const here = fileURLToPath(new URL('.', import.meta.url))

/**
 * After the browser build: build src/prerender.tsx for Node, render the landing and put the HTML inside #root.
 * Without this, the first thing anyone (or any crawler) saw was an unstyled fallback until the script loaded.
 */
function prerender(): Plugin {
  return {
    name: 'suypay-prerender',
    apply: 'build',
    async closeBundle() {
      if (process.env.SUYPAY_PRERENDER) return // the inner Node build below
      process.env.SUYPAY_PRERENDER = '1'
      const root = siteRoot()
      process.env.PRERENDER_ORIGIN = process.env.VITE_SITE_URL || (root ? `https://www.${root}` : 'https://www.sarah.rest')
      const out = `${here}.prerender`
      await build({
        configFile: false, root: here, logLevel: 'warn', plugins: [react()],
        build: { ssr: 'src/prerender.tsx', outDir: out, emptyOutDir: true, minify: false },
      })
      const { render } = await import(pathToFileURL(`${out}/prerender.js`).href)
      const index = `${here}dist/index.html`
      const shell = readFileSync(index, 'utf8')
      if (!shell.includes('<div id="root"><!--app--></div>')) throw new Error('index.html: #root must contain <!--app-->')
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
      const meta = (html: string, attr: 'name' | 'property', key: string, value: string) => html.replace(
        new RegExp(`<meta ${attr}="${key}"[^>]*>`), `<meta ${attr}="${key}" content="${esc(value)}" />`,
      )
      for (const page of PUBLIC_WEB_PAGES) {
        const canonical = `https://www.${root ?? 'sarah.rest'}${page.path}`
        let html = shell.replace('<div id="root"><!--app--></div>', `<div id="root" data-prerendered="${page.path}">${render(page.path)}</div>`)
        html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(page.title)}</title>`)
        html = meta(html, 'name', 'description', page.description)
        html = meta(html, 'name', 'robots', page.noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large')
        html = meta(html, 'property', 'og:title', page.title)
        html = meta(html, 'property', 'og:description', page.description)
        html = meta(html, 'property', 'og:url', canonical)
        html = meta(html, 'name', 'twitter:title', page.title)
        html = meta(html, 'name', 'twitter:description', page.description)
        html = html.replace(/<link rel="canonical" href="[^"]+" \/>/, `<link rel="canonical" href="${canonical}" />`)
        const file = page.path === '/' ? index : `${here}dist/${page.path.slice(1)}/index.html`
        if (page.path !== '/') mkdirSync(`${here}dist/${page.path.slice(1)}`, { recursive: true })
        writeFileSync(file, html)
      }
      rmSync(out, { recursive: true, force: true })
    },
  }
}

// Dev runs through scripts/dev.ts (one process, host-routed). Standalone `vite` still works for UI-only work.
export default defineConfig({
  plugins: [react(), webSeo(), prerender()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000', '/mcp': 'http://localhost:3000' } },
})
