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
      const origin = `https://docs.${root}`
      const app = `https://www.${root}`
      const api = `https://api.${root}`
      const oauth = `https://oauth.${root}`
      const checkout = `https://checkout.${root}`
      const pay = `https://pay.${root}`
      const real = (md: string) => md
        .replaceAll('https://oauth.SEU-DOMINIO', oauth)
        .replaceAll('https://checkout.SEU-DOMINIO', checkout)
        .replaceAll('https://pay.SEU-DOMINIO', pay)
        .replaceAll('checkout.SEU-DOMINIO', `checkout.${root}`)
        .replaceAll('pay.SEU-DOMINIO', `pay.${root}`)
        .replaceAll('https://SEU-DOMINIO/api/', `${api}/`)
        .replaceAll('https://SEU-DOMINIO/mcp', `${api}/mcp`)
        .replaceAll('https://SEU-DOMINIO', app)
      const navSource = readFileSync(new URL('./src/nav.ts', import.meta.url), 'utf8')
      const pages = [...navSource.matchAll(/\{ slug: '([^']+)', title: '([^']+)', desc: '([^']+)' \}/g)].map((m) => ({ slug: m[1], title: m[2], desc: m[3] }))
      const contentDir = new URL('./src/content/', import.meta.url)
      const known = new Set(readdirSync(contentDir).map((f) => f.replace(/\.md$/, '')))
      const shell = readFileSync(`${outDir}/index.html`, 'utf8')
      for (const p of pages.filter((p) => known.has(p.slug))) {
        const md = real(readFileSync(new URL(`${p.slug}.md`, contentDir), 'utf8'))
        const title = `${p.title} · Sarah Docs`
        const url = `${origin}/${p.slug}`
        const head = [
          `<title>${esc(title)}</title>`,
          `<meta name="description" content="${esc(p.desc)}" />`,
          `<meta property="og:type" content="article" />`, `<meta property="og:site_name" content="Sarah Docs" />`,
          `<meta property="og:title" content="${esc(title)}" />`, `<meta property="og:description" content="${esc(p.desc)}" />`,
          `<link rel="canonical" href="${url}" />`, `<meta property="og:url" content="${url}" />`,
        ].join('\n    ')
        const html = shell
          .replace(/<title>[\s\S]*?<\/title>/, '')
          .replace(/<meta name="description"[^>]*>/, '')
          .replace('</head>', `    ${head}\n  </head>`)
          .replace('<div id="root"></div>', `<div id="root"><main class="prerender">${marked.parse(md, { async: false }) as string}</main></div>`)
        mkdirSync(`${outDir}/${p.slug}`, { recursive: true })
        writeFileSync(`${outDir}/${p.slug}/index.html`, html)
      }
      // For AI assistants (llmstxt.org): an index with one line per page, every page in one file, and each page as
      // plain Markdown at /<slug>.md, all with the real addresses (apps/docs/src/content/ai.md explains them)
      const base = origin
      const markdownWithUrls = (md: string) => real(md)
        .replace(/\]\(\/(?!\/)([a-z0-9-]+)(#[^)]*)?\)/g, (_m, slug: string, hash = '') => `](${base}/${slug}.md${hash})`)
      const listed = pages.filter((p) => known.has(p.slug))
      const sections = [...navSource.matchAll(/section: '([^']+)', items: \[([\s\S]*?)\] \}/g)].map((m) => ({ section: m[1], slugs: [...m[2].matchAll(/slug: '([^']+)'/g)].map((x) => x[1]) }))
      const llms = [
        '# Sarah',
        '',
        '> Sarah é um orquestrador de pagamentos brasileiro: uma API e um painel para receber por Pix, boleto e cartão em várias contas (Mercado Pago, Asaas, Efí, Stripe, Pagar.me, PagBank, Woovi e outras), com roteamento, desvio de queda, Pix Automático, link de pagamento, saques, contestações (MED e chargeback) e webhooks. Serviço hospedado: não há nada para instalar.',
        '',
        `- API: ${api} (Bearer suy_test_... ou suy_live_...; valores em centavos; erros em português com código estável)`,
        `- OpenAPI: ${api}/openapi.json`,
        `- MCP: ${api}/mcp (mesmo Bearer)`,
        `- Tudo num arquivo: ${base}/llms-full.txt`,
        '',
        ...sections.flatMap((s) => ['', `## ${s.section}`, '', ...s.slugs.map((slug) => listed.find((p) => p.slug === slug)).filter(Boolean).map((p) => `- [${p!.title}](${base}/${p!.slug}.md): ${p!.desc}`)]),
        '',
      ].join('\n')
      writeFileSync(`${outDir}/llms.txt`, llms)
      const full: string[] = [`# Sarah: documentação completa\n\nGerado de ${base || 'docs'} para assistentes de IA. Índice: ${base}/llms.txt\n`]
      for (const p of listed) {
        const md = markdownWithUrls(readFileSync(new URL(`${p.slug}.md`, contentDir), 'utf8'))
        writeFileSync(`${outDir}/${p.slug}.md`, md)
        full.push(`\n---\n\n<!-- ${base}/${p.slug} -->\n\n${md.trim()}\n`)
      }
      writeFileSync(`${outDir}/llms-full.txt`, full.join(''))
      writeFileSync(`${outDir}/robots.txt`, robots(origin, []))
      writeFileSync(`${outDir}/sitemap.xml`, sitemap(origin, ['/', ...pages.filter((p) => known.has(p.slug)).map((p) => `/${p.slug}`)]))
    },
  }
}

// Served at the root of docs.<domain> by its own static service, so assets live at "/" too.
// UI components are shared from apps/web.
export default defineConfig(() => ({
  base: '/',
  plugins: [react(), docsSeo()],
  resolve: { dedupe: ['react', 'react-dom'] },
  publicDir: '../web/public', // same favicon + provider logos
}))
