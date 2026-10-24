import { marked } from 'marked'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { I } from '../../web/src/components/icons'
import { ThemeToggle } from '../../web/src/components/ThemeToggle'
import { Kbd } from '../../web/src/ui/primitives'
import { Glide, Rise } from '../../web/src/ui/motion'
import { Sheet } from '../../web/src/ui/overlay'
import { Logo, ProviderLogo } from '../../web/src/ui/brand'
import { appUrl, dashUrl, FLAT, INDEX, NAV, page, slugify, TABS, tabOf, type Tab } from './nav'
import { setMeta } from '../../web/src/lib/seo'
import { AiLogos, AiTools, PageAi } from './AiTools'

/* ── markdown ─────────────────────────────────────────────── */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const KW = /\b(const|let|var|await|async|function|return|import|from|export|new|if|else|true|false|null|curl)\b/

/** Tiny single-pass highlighter: strings, comments, numbers, keywords, flags. Escapes everything it emits. */
function highlight(code: string, lang = '') {
  const re = /((?<=^|\s)\/\/[^\n]*|#\s[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d+(?:\.\d+)?\b)|(\b[a-zA-Z_]+\b)|(\s-{1,2}[a-zA-Z-]+)/g
  let out = '', last = 0
  for (const m of code.matchAll(re)) {
    out += esc(code.slice(last, m.index))
    const [t, com, str, num, word, flag] = m
    if (com && (lang !== 'json')) out += `<span class="t-c">${esc(com)}</span>`
    else if (str) out += `<span class="t-s">${esc(str)}</span>`
    else if (num) out += `<span class="t-n">${esc(num)}</span>`
    else if (word && KW.test(word)) out += `<span class="t-k">${esc(word)}</span>`
    else if (flag && lang === 'bash') out += `<span class="t-f">${esc(flag)}</span>`
    else out += esc(t)
    last = m.index! + t.length
  }
  return out + esc(code.slice(last))
}

const svg = (d: string) => `<svg class="callout-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const ICON_INFO = svg('<circle cx="12" cy="12" r="9.5"/><path d="M12 11v5.5M12 7.6h.01"/>')
const ICON_WARN = svg('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>')

const LANG: Record<string, string> = { bash: 'Terminal', json: 'JSON', js: 'JavaScript' }
const renderer = new marked.Renderer()
renderer.heading = ({ tokens, depth }) => {
  const text = marked.Parser.parseInline(tokens)
  const id = slugify(text.replace(/<[^>]+>/g, ''))
  if (depth === 1) return `<h1>${text}</h1>`
  return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-label="Link para esta seção">#</a>${text}</h${depth}>`
}
renderer.code = ({ text, lang }) =>
  `<figure class="codeblock"><figcaption><span>${LANG[lang ?? ''] ?? lang ?? ''}</span><button type="button" data-copy>Copiar</button></figcaption><pre><code>${highlight(text, lang)}</code></pre></figure>`
renderer.blockquote = ({ tokens }) => {
  const html = marked.Parser.parse(tokens)
  const warn = /^<p><strong>(Atenção|Cuidado)/.test(html)
  const body = html.replace(/^<p><strong>(Atenção|Cuidado|Dica):?<\/strong>:?\s*(.)/, (_, _l, c: string) => `<p>${c.toUpperCase()}`)
  // Same shape as the panel's Notice: text first, the tone's icon in the top-right corner
  return `<aside class="callout ${warn ? 'is-warn' : 'is-tip'}"><div class="callout-body">${body}</div>${warn ? ICON_WARN : ICON_INFO}</aside>`
}
renderer.table = function (t) {
  return `<div class="table-wrap">${marked.Renderer.prototype.table.call(this, t)}</div>`
}
renderer.link = ({ href, tokens }) => {
  const text = marked.Parser.parseInline(tokens)
  const external = /^https?:/.test(href) || href.startsWith('/app') || href.startsWith('/api')
  const url = href.startsWith('/app') ? dashUrl(href.slice(4) || '/') : href.startsWith('/api') ? appUrl(href) : href
  return `<a href="${url}"${external ? ' target="_blank" rel="noreferrer"' : ''}>${text}</a>`
}
marked.use({ renderer, gfm: true })

/* ── search ───────────────────────────────────────────────── */
function Search({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (open) { setQ(''); setI(0); setTimeout(() => input.current?.focus(), 10) } }, [open])
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const results = useMemo(() => (q.trim() ? INDEX.filter((r) => norm(`${r.title} ${r.hint}`).includes(norm(q.trim()))) : INDEX.filter((r) => !r.hash)).slice(0, 12), [q])
  useEffect(() => setI(0), [q])
  if (!open) return null
  const go = (r: (typeof INDEX)[number]) => { onClose(); nav(`/${r.slug}${r.hash ? `#${r.hash}` : ''}`) }
  return createPortal(
    <div className="layer" onPointerDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(results.length - 1, x + 1)) }
      if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)) }
      if (e.key === 'Enter' && results[i]) go(results[i])
    }}>
      <div className="cmdk" role="dialog" aria-label="Buscar na documentação">
        <div className="cmdk-input"><I.search /><input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar na documentação" /><Kbd>esc</Kbd></div>
        <div className="cmdk-list">
          {!results.length && <div className="empty" style={{ padding: 28 }}><p>Nada encontrado para “{q}”.</p></div>}
          {results.map((r, idx) => (
            <button key={r.slug + r.hash} type="button" className={`menu-item ${idx === i ? 'is-active' : ''}`} onMouseEnter={() => setI(idx)} onClick={() => go(r)}>
              <span className="menu-ic">{r.hash ? <I.layers /> : <I.book />}</span>
              <span className="menu-text">{r.title}<small>{r.hint}</small></span>
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/* ── pages ────────────────────────────────────────────────── */
const START = [
  { to: '/quickstart', t: 'Comece em 5 minutos', d: 'Uma cobrança de teste do começo ao fim, sem cadastro em conta nenhuma.' },
  { to: '/api', t: 'Referência da API', d: 'Autenticação, valores e todas as rotas, com exemplos.' },
  { to: '/pix-automatico', t: 'Pix Automático', d: 'Mensalidades que o cliente aprova uma vez e paga sozinho.' },
]

function Home({ onSearch }: { onSearch: () => void }) {
  useEffect(() => { setMeta({ title: 'Documentação · SuyPay', description: 'Guias e referência da API da SuyPay: cobranças Pix, boleto e cartão, link de pagamento, Pix Automático, saques, webhooks, MCP e bots de vendas.', path: '/' }) }, [])
  return (
    <div className="home">
      <section className="home-hero">
        <Rise as="h1" text="Documentação" />
        <p>Como receber com a SuyPay, do primeiro Pix de teste até a integração com o seu sistema.</p>
        <button className="home-search" onClick={onSearch}><I.search /><span>Buscar na documentação</span><Kbd>⌘K</Kbd></button>
      </section>
      <section className="home-start">
        {START.map((c) => (
          <Link key={c.to} to={c.to} className="start-card">
            <b>{c.t}</b><small>{c.d}</small><span className="start-go">Abrir <I.arrow width={14} /></span>
          </Link>
        ))}
      </section>
      <section className="home-sections">
        {NAV.filter((s) => s.tab === 'guides').map((s) => (
          <div key={s.section} className="home-sec">
            <h2><span className="sweep on-view">{s.section}</span></h2>
            <ul>{s.items.map((i) => <li key={i.slug}><Link to={`/${i.slug}`}><b>{i.title}</b><small>{i.desc}</small></Link></li>)}</ul>
          </div>
        ))}
      </section>
      <section className="home-api">
        <div>
          <h2>Referência da API</h2>
          <p>Endereço, autenticação e todas as rotas, recurso por recurso.</p>
        </div>
        <ul>{NAV.filter((s) => s.tab === 'api').flatMap((s) => s.items).map((i) => <li key={i.slug}><Link to={`/${i.slug}`}><b>{i.title}</b><small>{i.desc}</small></Link></li>)}</ul>
      </section>
      <section className="home-ai">
        <div>
          <h2>Use com IA</h2>
          <p>Docs em texto puro para assistentes (<a href="/llms.txt">llms.txt</a>), servidor MCP e um pedido pronto para quem cria apps com IA.</p>
          <Link to="/ai" className="link-arrow">Ver como conectar <I.arrow width={14} /></Link>
        </div>
        <AiLogos />
      </section>
      <section className="home-logos">
        <span>Contas que você pode conectar</span>
        <div>{['mercadopago', 'asaas', 'efi', 'stripe', 'woovi', 'inter', 'pagarme', 'pagbank', 'appmax', 'abacatepay'].map((p) => <ProviderLogo key={p} provider={p} size="md" />)}</div>
      </section>
    </div>
  )
}

/** A docs address that doesn't exist: say so, and offer the pages whose name looks like what was typed */
function DocNotFound({ slug }: { slug: string }) {
  const words = slug.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2)
  const score = (x: (typeof FLAT)[number]) => words.filter((w) => `${x.slug} ${x.title}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(w)).length
  const close = FLAT.map((x) => ({ x, n: score(x) })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 4).map((r) => r.x)
  const list = close.length ? close : FLAT.filter((x) => ['quickstart', 'payments', 'api', 'errors'].includes(x.slug))
  return (
    <article className="prose doc-404">
      <span className="doc-404-code">404</span>
      <h1>Esta página não existe.</h1>
      <p>Nada em <code>/{slug}</code>. Ela pode ter mudado de nome. {close.length ? 'Talvez seja uma destas:' : 'Comece por uma destas:'}</p>
      <div className="doc-404-list">
        {list.map((x) => <Link key={x.slug} to={`/${x.slug}`}><b>{x.title}</b>{x.desc && <span>{x.desc}</span>}</Link>)}
      </div>
      <p><Link to="/">Voltar para o início das docs</Link></p>
    </article>
  )
}

function Doc() {
  const { slug = '' } = useParams()
  const loc = useLocation()
  const nav = useNavigate()
  const md = page(slug)
  // HTTP verbs in route tables get a colored tag
  const html = useMemo(() => (md ? (marked.parse(md) as string).replace(/<code>(GET|POST|PATCH|DELETE)<\/code>/g, (_, v: string) => `<code class="verb verb-${v.toLowerCase()}">${v}</code>`) : ''), [md])
  const toc = useMemo(() => [...(md ?? '').matchAll(/^## (.+)$/gm)].map((m) => ({ title: m[1].replace(/`/g, ''), id: slugify(m[1]) })), [md])
  const tab = tabOf(slug)
  const LIST = FLAT.filter((x) => x.tab === tab)
  const i = LIST.findIndex((x) => x.slug === slug)
  const [active, setActive] = useState<string | null>(null)
  const article = useRef<HTMLElement>(null)

  useEffect(() => {
    setMeta(LIST[i] ? { title: `${LIST[i].title} · SuyPay Docs`, description: LIST[i].desc, path: `/${slug}` } : { title: 'Página não encontrada · SuyPay Docs', noindex: true })
    if (loc.hash) setTimeout(() => document.getElementById(decodeURIComponent(loc.hash.slice(1)))?.scrollIntoView({ behavior: 'smooth' }), 30)
    else window.scrollTo(0, 0)
  }, [slug, loc.hash]) // eslint-disable-line

  useEffect(() => {
    const heads = article.current?.querySelectorAll('h2[id]')
    if (!heads?.length) return
    const io = new IntersectionObserver((es) => { const v = es.filter((e) => e.isIntersecting); if (v[0]) setActive(v[0].target.id) }, { rootMargin: '-80px 0px -65% 0px' })
    heads.forEach((h) => io.observe(h))
    return () => io.disconnect()
  }, [html])

  if (!md) return <DocNotFound slug={slug} />
  return (
    <div className="doc">
      <div className="doc-main" key={slug}>
        <div className="doc-head">
          <div className="crumbs sweep"><Link to={TABS.find((t) => t.id === tab)!.home}>{TABS.find((t) => t.id === tab)!.label}</Link><I.chevron width={12} style={{ transform: 'rotate(-90deg)' }} /><span>{LIST[i]?.section}</span></div>
          <PageAi slug={slug} md={md} />
        </div>
        <article ref={article} className="prose" onClick={(e) => {
          const t = e.target as HTMLElement
          const btn = t.closest('[data-copy]') as HTMLButtonElement | null
          if (btn) {
            navigator.clipboard?.writeText(btn.closest('figure')!.querySelector('code')!.innerText)
            btn.textContent = 'Copiado'; btn.classList.add('is-ok')
            setTimeout(() => { btn.textContent = 'Copiar'; btn.classList.remove('is-ok') }, 1400)
            return
          }
          const a = t.closest('a') as HTMLAnchorElement | null
          const href = a?.getAttribute('href')
          // the plain-text versions (/llms.txt, /payments.md) are files, not pages of this app
          if (href && href.startsWith('/') && !/\.(txt|md)$/.test(href) && !a!.target && !e.metaKey && !e.ctrlKey) { e.preventDefault(); nav(href) }
        }}>
          {/* "Use com IA": the tool picker sits between the intro and the first section */}
          {slug === 'ai' ? <>
            <div dangerouslySetInnerHTML={{ __html: html.slice(0, html.indexOf('<h2')) }} />
            <AiTools />
            <div dangerouslySetInnerHTML={{ __html: html.slice(html.indexOf('<h2')) }} />
          </> : <div dangerouslySetInnerHTML={{ __html: html }} />}
        </article>
        <nav className="pager">
          {i > 0 ? <Link to={`/${LIST[i - 1].slug}`}><small>Anterior</small><span><I.back width={14} />{LIST[i - 1].title}</span></Link> : <span />}
          {i < LIST.length - 1 && <Link to={`/${LIST[i + 1].slug}`} className="next"><small>Próximo</small><span>{LIST[i + 1].title}<I.arrow width={14} /></span></Link>}
        </nav>
      </div>
      {toc.length > 1 && (
        <aside className="toc">
          <div className="toc-title">Nesta página</div>
          <Glide selector=".is-active" dep={active} />
          {toc.map((t) => <a key={t.id} href={`#${t.id}`} className={active === t.id ? 'is-active' : ''}>{t.title}</a>)}
        </aside>
      )}
    </div>
  )
}

/* ── shell ────────────────────────────────────────────────── */
function currentTab(pathname: string): Tab {
  const slug = pathname.replace(/^\//, '')
  return slug ? tabOf(slug) : 'guides'
}

function TabLinks({ active }: { active: Tab }) {
  return (
    <nav className="docs-tabs" aria-label="Seções da documentação">
      {TABS.map((t) => <Link key={t.id} to={t.home} className={t.id === active ? 'is-active' : ''} aria-current={t.id === active ? 'page' : undefined}>{t.label}</Link>)}
    </nav>
  )
}

function SideNav({ tab }: { tab: Tab }) {
  const loc = useLocation()
  return (
    <nav className="side-nav">
      {/* the same gliding pink marker as the panel's sidebar (design/MOTION.md) */}
      <Glide selector="a.active" dep={loc.pathname} />
      {tab === 'guides' && <NavLink to="/" end className="side-home"><I.home duo width={16} />Início</NavLink>}
      {NAV.filter((s) => s.tab === tab).map((s) => (
        <div key={s.section} className="side-group">
          <div className="side-h">{s.section}</div>
          {s.items.map((i) => <NavLink key={i.slug} to={`/${i.slug}`}>{i.title}</NavLink>)}
        </div>
      ))}
    </nav>
  )
}

export function App() {
  const [menu, setMenu] = useState(false)
  const [search, setSearch] = useState(false)
  const loc = useLocation()
  const tab = currentTab(loc.pathname)
  useEffect(() => setMenu(false), [loc.pathname])
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch((v) => !v) }
      if (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea')) { e.preventDefault(); setSearch(true) }
    }
    addEventListener('keydown', h)
    return () => removeEventListener('keydown', h)
  }, [])

  return (
    <div className="docs">
      <i className="read-line" aria-hidden="true" />
      <header className="docs-top">
        <button className="icon-btn docs-menu" onClick={() => setMenu(true)} aria-label="Menu"><I.menu /></button>
        <Link to="/" className="docs-brand"><Logo height={20} /><span className="docs-badge">Docs</span></Link>
        <TabLinks active={tab} />
        <button className="docs-search" onClick={() => setSearch(true)}><I.search width={16} /><span>Buscar</span><Kbd>⌘K</Kbd></button>
        <div className="docs-actions">
          <button className="icon-btn docs-search-mobile" onClick={() => setSearch(true)} aria-label="Buscar"><I.search /></button>
          <ThemeToggle />
          <a href={dashUrl()} className="btn btn-primary btn-sm docs-cta">Abrir painel</a>
        </div>
      </header>
      <aside className="docs-side"><SideNav tab={tab} /></aside>
      <Sheet open={menu} onClose={() => setMenu(false)}>
        <TabLinks active={tab} />
        <SideNav tab={tab} />
        <a href={dashUrl()} className="btn btn-primary btn-lg btn-block">Abrir painel</a>
      </Sheet>
      <main className="docs-body">
        <Routes>
          <Route path="/" element={<Home onSearch={() => setSearch(true)} />} />
          <Route path="/:slug" element={<Doc />} />
          <Route path="*" element={<DocNotFound slug={location.pathname.slice(1)} />} />
        </Routes>
      </main>
      <Search open={search} onClose={() => setSearch(false)} />
    </div>
  )
}
