// Build-time SEO for both sites. Sarah's canonical domain is the safe default;
// SITE_URL / VERCEL_PROJECT_PRODUCTION_URL can still override it for another deployment.
import type { Plugin } from 'vite'
import { BILLING_PLAN_ORDER, billingAmount } from '../../shared/plans'

export const SITE_TITLE = 'Sarah: Pix, boleto e cartão em todas as suas contas de pagamento'
export const SITE_DESCRIPTION = 'Conecte Mercado Pago, Asaas, Efí, Stripe, Woovi, Inter e outras contas numa API só. A Sarah escolhe a conta mais barata para cada venda, troca de conta quando uma cai e cuida de devoluções, MED e saques.'

/** Public pages rendered at build time. `noindex` pages stay reachable but out of the sitemap. */
type PublicWebPage = { path: string; title: string; description: string; noindex?: boolean }
export const PUBLIC_WEB_PAGES: PublicWebPage[] = [
  { path: '/', title: SITE_TITLE, description: SITE_DESCRIPTION },
  { path: '/precos', title: 'Planos e preços · Sarah', description: 'Impulso, Fluxo e Escala: escolha o plano do software da Sarah. Pix, boleto e cartão continuam com as tarifas da conta que recebe cada venda.' },
  { path: '/marca', title: 'Marca · Sarah', description: 'A logo, as cores, a tipografia e o jeito de falar da Sarah: como usar e o que não fazer. Arquivos em SVG para baixar.' },
  { path: '/privacidade', title: 'Política de privacidade · Sarah', description: 'Como a Sarah trata dados pessoais de lojistas e compradores, segundo a LGPD.' },
  { path: '/termos', title: 'Termos de uso · Sarah', description: 'As regras para usar a Sarah: painel, API, página de pagamento e cofre de cartões.' },
  { path: '/carteira', title: 'Disponibilidade da Carteira · Sarah', description: 'Informações sobre a disponibilidade da Carteira na Sarah.', noindex: true },
]

/** Root domain without public-service subdomains. */
export function siteRoot(): string {
  const raw = process.env.SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL
  if (!raw) return 'sarah.rest'
  const host = raw.includes('://') ? new URL(raw).host : raw
  return host.replace(/^(www|docs|api|checkout|pay|dash|oauth|vault|vault-test)\./, '')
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
    name: 'sarah-web-seo',
    apply: 'build',
    // index.html is written for sarah.rest; another domain at build time gets its own canonical and preview image.
    // The offer range in the structured data comes from the same plan source as the pricing page.
    transformIndexHtml(html) {
      const root = siteRoot()
      const monthly = BILLING_PLAN_ORDER.map((id) => billingAmount(id, 'monthly') / 100)
      const low = Math.min(...monthly).toFixed(2)
      const high = Math.max(...monthly).toFixed(2)
      const withPlans = html
        .replaceAll('__PLAN_LOW_PRICE__', low)
        .replaceAll('__PLAN_HIGH_PRICE__', high)
        .replaceAll('__PLAN_COUNT__', String(BILLING_PLAN_ORDER.length))
      return root && root !== 'sarah.rest' ? withPlans.replaceAll('https://www.sarah.rest', `https://www.${root}`) : withPlans
    },
    generateBundle() {
      const root = siteRoot()
      const origin = root ? `https://www.${root}` : null
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots(origin, ['/app', '/pay', '/login', '/convite', '/oauth', '/api', '/.well-known']) })
      if (origin) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap(origin, PUBLIC_WEB_PAGES.filter((p) => !p.noindex).map((p) => p.path)) })
      // AI assistants look for /llms.txt at the site's root: it points to the docs, where the full one lives
      const domain = root ?? 'sarah.rest'
      const docs = `https://docs.${domain}`
      this.emitFile({ type: 'asset', fileName: 'llms.txt', source: `# Sarah\n\n> Orquestrador de pagamentos brasileiro: uma API e um painel para receber por Pix, boleto e cartão em várias contas, com roteamento, Pix Automático, link de pagamento, saques, contestações (MED e chargeback) e webhooks.\n\n- [Documentação para IAs (índice)](${docs}/llms.txt)\n- [Documentação completa num arquivo](${docs}/llms-full.txt)\n- [Use com IA: Claude, Codex, ChatGPT, Lovable, Cursor](${docs}/ai)\n- [API (OpenAPI)](https://api.${domain}/openapi.json)\n` })
    },
  }
}
