import react from '@vitejs/plugin-react'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, defineConfig, type Plugin } from 'vite'
import { siteRoot, webSeo } from './seo'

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
      process.env.PRERENDER_ORIGIN = process.env.VITE_SITE_URL || (root ? `https://www.${root}` : 'https://www.suypay.com')
      const out = `${here}.prerender`
      await build({
        configFile: false, root: here, logLevel: 'warn', plugins: [react()],
        build: { ssr: 'src/prerender.tsx', outDir: out, emptyOutDir: true, minify: false },
      })
      const { render } = await import(pathToFileURL(`${out}/prerender.js`).href)
      const file = `${here}dist/index.html`
      const html = readFileSync(file, 'utf8')
      if (!html.includes('<div id="root"><!--app--></div>')) throw new Error('index.html: #root must contain <!--app-->')
      writeFileSync(file, html.replace('<div id="root"><!--app--></div>', `<div id="root" data-prerendered="/">${render('/')}</div>`))
      rmSync(out, { recursive: true, force: true })
    },
  }
}

// Dev runs through scripts/dev.ts (one process, host-routed). Standalone `vite` still works for UI-only work.
export default defineConfig({
  plugins: [react(), webSeo(), prerender()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000', '/mcp': 'http://localhost:3000' } },
})
