const files = import.meta.glob('./content/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
// Pages write `https://SEU-DOMINIO`; show the real address of the Sarah the reader is using.
// The public API lives on api.<domain> without the /api prefix, so API and MCP examples point there.
export const page = (slug: string) => files[`./content/${slug}.md`]
  ?.replaceAll('https://oauth.SEU-DOMINIO', oauthUrl())
  .replaceAll('https://checkout.SEU-DOMINIO', checkoutUrl())
  .replaceAll('https://pay.SEU-DOMINIO', payUrl())
  .replaceAll('checkout.SEU-DOMINIO', checkoutHost())
  .replaceAll('pay.SEU-DOMINIO', payHost())
  .replaceAll('https://SEU-DOMINIO/api/', `${apiUrl()}/`)
  .replaceAll('https://SEU-DOMINIO/mcp', `${apiUrl()}/mcp`)
  .replaceAll('https://SEU-DOMINIO', appUrl())

export interface NavItem { slug: string; title: string; desc?: string }
export type Tab = 'guides' | 'api'
export const TABS: { id: Tab; label: string; home: string }[] = [
  { id: 'guides', label: 'Guias', home: '/' },
  { id: 'api', label: 'Referência da API', home: '/api' },
]

// Two tabs, like most API docs: task-oriented guides, and the reference you look things up in.
export const NAV: { tab: Tab; section: string; items: NavItem[] }[] = [
  { tab: 'guides', section: 'Começando', items: [
    { slug: 'how-it-works', title: 'Como a Sarah funciona', desc: 'O caminho de uma venda e onde fica o seu dinheiro' },
    { slug: 'quickstart', title: 'Comece em 5 minutos', desc: 'Sua primeira cobrança de teste, do começo ao fim' },
    { slug: 'testing', title: 'Modo de teste', desc: 'Teste tudo sem dinheiro de verdade' },
  ] },
  { tab: 'guides', section: 'Receber', items: [
    { slug: 'payments', title: 'Criar cobranças', desc: 'Pix, boleto e cartão' },
    { slug: 'payment-links', title: 'Link de pagamento', desc: 'Uma página pronta para o cliente pagar' },
    { slug: 'checkout-embed', title: 'Checkout no seu site', desc: 'O pagamento por cima da sua página, sem sair dela' },
    { slug: 'cards', title: 'Cartão salvo', desc: 'Um cartão que serve em qualquer conta' },
    { slug: 'pix-automatico', title: 'Pix Automático', desc: 'Mensalidades que o cliente aprova uma vez' },
    { slug: 'card-subscriptions', title: 'Assinatura por cartão', desc: 'Mensalidades no cartão, com troca de conta e novas tentativas' },
    { slug: 'refunds', title: 'Devoluções', desc: 'Devolva tudo ou parte' },
    { slug: 'disputes', title: 'Contestações', desc: 'MED no Pix e chargeback no cartão' },
    { slug: 'payouts', title: 'Saques e transferências', desc: 'Tire dinheiro das contas com chaves salvas e limite diário' },
    { slug: 'wallet', title: 'Carteira', desc: 'Estado de disponibilidade, recebimentos, saldo e saques' },
    { slug: 'subaccounts', title: 'Subcontas e split', desc: 'Divida cada venda com vendedores e parceiros' },
  ] },
  { tab: 'guides', section: 'Contas e roteamento', items: [
    { slug: 'connections', title: 'Conectar contas', desc: 'Mercado Pago, Asaas, Efí, Stripe, Pagar.me, PagBank, Appmax, Woovi, Inter e AbacatePay' },
    { slug: 'rules', title: 'Regras', desc: 'Escolha por qual conta cada venda passa' },
    { slug: 'reconciliation', title: 'Conferência', desc: 'Tudo conferido com as contas, todo dia' },
    { slug: 'protection', title: 'Proteção contra fraude', desc: 'Teste de cartões, limites, lista de bloqueio e sinais de risco' },
  ] },
  { tab: 'guides', section: 'Integrar', items: [
    { slug: 'webhooks', title: 'Webhooks', desc: 'Avisos de pagamento no seu sistema' },
    { slug: 'integrations', title: 'UTMs e integrações', desc: 'Utmify e pixels da Meta e do TikTok: qual anúncio vendeu' },
    { slug: 'bots', title: 'Bots de vendas (Discord)', desc: 'Pix com QR Code em imagem e chave restrita para bots' },
    { slug: 'oauth', title: 'OAuth para apps', desc: 'Seu bot ou plugin autorizado por várias empresas' },
    { slug: 'ai', title: 'Use com IA', desc: 'Claude, Codex, ChatGPT, Lovable, Cursor e outras: llms.txt, MCP e pedido pronto' },
    { slug: 'mcp', title: 'Usar com IA (MCP)', desc: 'Crie cobranças e veja relatórios conversando' },
  ] },
  { tab: 'guides', section: 'Sua empresa', items: [
    { slug: 'team', title: 'Empresas e equipe', desc: 'Convites, cargos e o endereço de cada empresa' },
    { slug: 'app', title: 'Apps da Sarah', desc: 'Cada venda avisada na hora, no celular e no computador' },
    { slug: 'security', title: 'Segurança e privacidade', desc: 'Cofre de cartões, criptografia, LGPD e o que fica com você' },
  ] },
  { tab: 'api', section: 'Primeiros passos', items: [
    { slug: 'api', title: 'Visão geral', desc: 'Endereço, autenticação, valores e paginação' },
    { slug: 'errors', title: 'Erros', desc: 'O que cada código quer dizer' },
  ] },
  { tab: 'api', section: 'Recursos', items: [
    { slug: 'api-payments', title: 'Cobranças', desc: 'Criar, listar, devolver e simular' },
    { slug: 'api-cards', title: 'Cartões salvos', desc: 'Campos de cartão, salvar, listar e apagar' },
    { slug: 'api-recurring', title: 'Assinaturas e contestações', desc: 'Pix Automático, cartão, MED e chargeback' },
    { slug: 'api-accounts', title: 'Contas e regras', desc: 'Contas conectadas e roteamento' },
    { slug: 'api-payouts', title: 'Saques', desc: 'Saldo, saques e chaves Pix salvas' },
    { slug: 'api-wallet', title: 'Carteira', desc: 'Situação, saldo, saques e histórico isolados' },
    { slug: 'api-subaccounts', title: 'Subcontas e split', desc: 'Subcontas, link de cadastro, saldo, saques e splits' },
    { slug: 'api-events', title: 'Avisos e relatórios', desc: 'Eventos, webhooks, resumo e conferência' },
  ] },
]
export const FLAT = NAV.flatMap((s) => s.items.map((i) => ({ ...i, section: s.section, tab: s.tab })))
export const tabOf = (slug: string): Tab => FLAT.find((p) => p.slug === slug)?.tab ?? 'guides'

export function slugify(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/`/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

// INDEX runs at import time and calls page() → apiUrl() → rootHost(), so those must stay hoisted `function`s (a `const` arrow here blanked the docs).
/** Search index: every page + its ## headings */
export const INDEX = FLAT.flatMap((p) => {
  const md = page(p.slug) ?? ''
  const heads = [...md.matchAll(/^## (.+)$/gm)].map((m) => m[1].replace(/`/g, ''))
  return [{ slug: p.slug, title: p.title, hint: p.section, hash: '' }, ...heads.map((h) => ({ slug: p.slug, title: h, hint: p.title, hash: slugify(h) }))]
})

/** The domain without docs./www. (docs.meudominio.com.br → meudominio.com.br) */
function rootHost() { return location.host.replace(/^(docs|www)\./, '') }

export function apiUrl(path = '') {
  const env = import.meta.env.VITE_API_URL as string | undefined
  const base = env || `${location.protocol}//api.${rootHost()}`
  return `${base.replace(/\/$/, '')}${path}`
}

export function appUrl(path = '') {
  const env = import.meta.env.VITE_APP_URL as string | undefined
  const base = env || `${location.protocol}//${location.host.replace(/^docs\./, '')}`
  return `${base.replace(/\/$/, '')}${path}`
}

function checkoutHost() {
  const env = import.meta.env.VITE_CHECKOUT_URL as string | undefined
  return env ? new URL(env).host : `checkout.${rootHost()}`
}

function payHost() {
  const env = import.meta.env.VITE_PAY_URL as string | undefined
  return env ? new URL(env).host : `pay.${rootHost()}`
}

function checkoutUrl() {
  const env = import.meta.env.VITE_CHECKOUT_URL as string | undefined
  return (env || `${location.protocol}//${checkoutHost()}`).replace(/\/$/, '')
}

function payUrl() {
  const env = import.meta.env.VITE_PAY_URL as string | undefined
  return (env || `${location.protocol}//${payHost()}`).replace(/\/$/, '')
}

/** The panel: dash.<domain> (VITE_DASH_URL overrides). localhost and previews keep it at /app on the site. */
export function dashUrl(path = '/') {
  const env = import.meta.env.VITE_DASH_URL as string | undefined
  if (env) return `${env.replace(/\/$/, '')}${path}`
  const h = location.hostname
  if (h.endsWith('localhost') || h.endsWith('.vercel.app') || !h.includes('.') || /^127\./.test(h)) return appUrl(`/app${path === '/' ? '' : path}`)
  return `${location.protocol}//dash.${rootHost()}${path}`
}

/** Where companies authorize apps: oauth.<domain> */
export function oauthUrl() {
  const env = import.meta.env.VITE_OAUTH_URL as string | undefined
  return (env || `${location.protocol}//oauth.${rootHost()}`).replace(/\/$/, '')
}
