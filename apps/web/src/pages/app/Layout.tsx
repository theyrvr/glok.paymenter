import { useEffect, useMemo, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate as useRNavigate } from 'react-router-dom'
import { NavLink, orgPath, panelSection, useAppNavigate as useNavigate } from '../../lib/router'
import { I, type Icon } from '../../components/icons'
import { ThemeToggle } from '../../components/ThemeToggle'
import { api } from '../../lib/api'
import { docsUrl } from '../../lib/format'
import { noticeToast, useLiveUpdates } from '../../lib/live'
import { API, live } from '../../lib/api'
import { useSession, type Org } from '../../lib/session'
import { roleLabel, useCan, type Permission } from '../../lib/perms'
import { Avatar, Badge, Button, CommandPalette, Dialog, Field, Glide, Input, Kbd, Logo, Popover, Segmented, Sheet, useConfirm, useIsMobile, useToast, type Command } from '../../ui'
import { NewPayment } from './NewPayment'
import { allowAppUpdates, appUpdaterStatus, checkAppUpdate, installAppUpdate, isDesktopApp, isNativeApp, openExternal, scrollPageTop, startDesktopNotifications, startNativeApp, type AppUpdate, type PushTap } from '../../lib/native'
import { isSale, playSaleSound } from '../../lib/sound'
import { acceptSaleNotice } from '../../lib/sale-notice'

type Item = { to: string; label: string; icon: Icon; end?: boolean; need?: Permission }
const MAIN: Item[] = [
  { to: '/app', label: 'Início', icon: I.home, end: true },
  { to: '/app/payments', label: 'Pagamentos', icon: I.card },
  { to: '/app/subscriptions', label: 'Assinaturas', icon: I.repeat },
  { to: '/app/disputes', label: 'Contestações', icon: I.alert },
  { to: '/app/payouts', label: 'Saques', icon: I.wallet, need: 'payouts.read' },
  { to: '/app/subaccounts', label: 'Subcontas', icon: I.split, need: 'payouts.read' },
  { to: '/app/wallet', label: 'Carteira', icon: I.wallet, need: 'payouts.read' },
  { to: '/app/customers', label: 'Clientes', icon: I.users },
]
const RECEIVING: Item[] = [
  { to: '/app/connections', label: 'Contas conectadas', icon: I.plug },
  { to: '/app/rules', label: 'Regras', icon: I.route },
  { to: '/app/reconciliation', label: 'Conferência', icon: I.scale },
  { to: '/app/protection', label: 'Proteção', icon: I.shield, need: 'payments.read' },
]
const DEV: Item[] = [
  { to: '/app/developers', label: 'Chaves e MCP', icon: I.code, need: 'developers.read' },
  { to: '/app/webhooks', label: 'Webhooks', icon: I.zap, need: 'developers.read' },
  { to: '/app/integrations', label: 'Integrações', icon: I.link, need: 'developers.read' },
  { to: '/app/events', label: 'Eventos', icon: I.layers, need: 'developers.read' },
]
/** Everything about how the company is set up: who is in it and which apps reach it */
const SETTINGS: Item[] = [
  { to: '/app/settings', label: 'Geral', icon: I.gear, end: true },
  { to: '/app/settings/billing', label: 'Plano', icon: I.receipt },
  { to: '/app/settings/team', label: 'Equipe', icon: I.users },
  { to: '/app/settings/oauth', label: 'OAuth', icon: I.shield, need: 'developers.read' },
]

/** Same name twice in the list: the address tells them apart */
const twin = (orgs: Org[], o: Org) => orgs.filter((x) => x.name.trim().toLowerCase() === o.name.trim().toLowerCase()).length > 1

function OrgSwitcher() {
  const s = useSession()
  const nav = useRNavigate()
  const loc = useLocation()
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const mobile = useIsMobile()
  const toast = useToast()
  const sameName = name.trim().length >= 2 && s.orgs.some((o) => o.name.trim().toLowerCase() === name.trim().toLowerCase())

  /** Same screen in the other company; a detail page (one payment) goes back to its list */
  const go = (o: Org) => {
    setOpen(false)
    if (o.id === s.org?.id) return
    const [section, sub] = panelSection(loc.pathname)
    nav(orgPath(o.slug, section ? `/${section}${section === 'settings' && sub ? `/${sub}` : ''}` : ''))
  }

  const create = async () => {
    setBusy(true)
    try {
      const o = await api('/v1/orgs', { body: { name } })
      await s.refresh(); setCreating(false); setName(''); toast(`${o.name} criada`); nav(orgPath(o.slug))
    } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(false) }
  }

  const list = (
    <div className="menu-list">
      {s.orgs.map((o) => (
        <button key={o.id} type="button" className="menu-item" aria-selected={o.id === s.org?.id} onClick={() => go(o)}>
          <Avatar src={o.logo_url} name={o.name} size={26} square />
          <span className="menu-text">{o.name}<small>{roleLabel(o.role)}{twin(s.orgs, o) && <> · <span className="mono">/{o.slug}</span></>}</small></span>
          {o.id === s.org?.id && <I.check width={16} className="menu-check" />}
        </button>
      ))}
      <button type="button" className="menu-item" onClick={() => { setOpen(false); setCreating(true) }}><span className="menu-ic"><I.plus /></span><span className="menu-text">Nova empresa</span></button>
    </div>
  )

  return (
    <>
      <button ref={ref} className={`org-btn ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        <Avatar src={s.org?.logo_url} name={s.org?.name} size={30} square />
        <span className="grow"><b className="ellipsis">{s.org?.name}</b><small className="ellipsis">{s.org && twin(s.orgs, s.org) ? `/${s.org.slug}` : s.orgs.length > 1 ? `${s.orgs.length} empresas` : 'Sua empresa'}</small></span>
        <I.chevron width={16} className="org-chev" />
      </button>
      {mobile ? <Sheet open={open} onClose={() => setOpen(false)} title="Empresas">{list}</Sheet>
        : <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} width="anchor" className="popover-menu">{list}</Popover>}
      <Dialog open={creating} onClose={() => setCreating(false)} title="Nova empresa" description="Cada empresa tem as próprias contas, equipe e dados." size="sm"
        footer={<><Button variant="ghost" onClick={() => setCreating(false)}>Cancelar</Button><Button variant="primary" loading={busy} disabled={name.trim().length < 2} onClick={create}>Criar empresa</Button></>}>
        <Field label="Nome" hint={sameName ? 'Você já tem uma empresa com esse nome. As duas ficam com endereços diferentes, mas um nome distinto evita confusão.' : undefined}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Loja da Maria" autoFocus onKeyDown={(e) => e.key === 'Enter' && name.trim().length >= 2 && create()} />
        </Field>
      </Dialog>
    </>
  )
}

/**
 * Inside the phone and computer apps: notifications of sales, and a tapped one opens its screen in its company and mode.
 * A notification that arrives with the app open shows as a toast. Sales arriving both through the live stream and
 * the device channel are matched before showing, so a connected but missed stream does not silence the notification.
 */
function useNativeApp() {
  const s = useSession()
  const rnav = useRNavigate()
  const toast = useToast()
  const confirm = useConfirm()
  const latest = useRef(s)
  latest.current = s
  // a newer app build (Android): the same signature, so it installs over this one and keeps the sign-in. Checked
  // when the app opens, when it comes back after a while, and when the "Nova versão do app" notification is tapped
  // (server/routes/releases.ts), even if "Depois" was chosen before. Once Android lets the app update itself
  // without asking (AppUpdater), nothing is asked: it installs when the app goes to the background.
  const asking = useRef(false)
  const pending = useRef<AppUpdate | null>(null)
  const checkedAt = useRef(0)
  const afterAllow = useRef(false)
  const offerUpdate = (insist = false) => {
    if (asking.current) return
    asking.current = true
    checkedAt.current = Date.now()
    void checkAppUpdate(API).then(async (u) => {
      if (!u) return
      const st = await appUpdaterStatus()
      if (st?.silent) { pending.current = u; return }
      try { if (!insist && sessionStorage.getItem('suypay:update-skip') === u.version) return } catch { /* ignore */ }
      const text = !st ? 'Baixe e toque em Instalar: o app atualiza por cima deste, sem sair da sua conta.'
        : !st.canInstall ? 'Permita que a Sarah instale as próprias atualizações (só esta vez). Depois as próximas versões entram sozinhas.'
          : 'O Android confirma esta vez. Depois as próximas versões entram sozinhas, sem sair da sua conta.'
      const ok = await confirm({ title: `Versão ${u.version} do app`, text: u.notes || text, confirm: 'Atualizar', cancel: 'Depois' })
      if (!ok) { try { sessionStorage.setItem('suypay:update-skip', u.version) } catch { /* ignore */ } return }
      if (!st) return void openExternal(u.url)
      // the phone's switch for this source: back from it, the offer comes again
      if (!st.canInstall) { afterAllow.current = true; return void allowAppUpdates() }
      toast('Baixando a versão nova. O app fecha sozinho para atualizar.', 'info')
      await installAppUpdate(u.url).catch(() => toast('Não deu para baixar a atualização. Tente de novo daqui a pouco.', 'bad'))
    }).finally(() => { asking.current = false })
  }
  useEffect(() => {
    if (!isNativeApp()) return
    offerUpdate()
    let sub: { remove(): Promise<void> } | null = null
    let gone = false
    void import('@capacitor/app').then(({ App }) => App.addListener('appStateChange', ({ isActive }) => {
      // in the background: a ready update installs now (Android closes the app, the next open is the new version)
      if (!isActive) return void (pending.current && installAppUpdate(pending.current.url).then(() => { pending.current = null }, () => null))
      if (afterAllow.current) { afterAllow.current = false; return offerUpdate(true) }
      if (Date.now() - checkedAt.current > 30 * 60_000) offerUpdate()
    })).then((s) => { if (gone) void s.remove(); else sub = s })
    return () => { gone = true; void sub?.remove() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!isNativeApp() && !isDesktopApp()) return
    const onForeground = (title: string, body: string, data: PushTap) => {
      if (data.kind === 'app.update') return offerUpdate(true)
      // A connected stream may have missed this sale; suppress only a notification actually seen through it.
      if (isSale(data.kind)) {
        if (!acceptSaleNotice('notification', data)) return
      } else if (live.connected && data.org && live.scope === `${data.org}:${data.mode}`) return
      if (isSale(data.kind)) playSaleSound()
      toast(noticeToast(title, body), /contesta|não concluído|atrasada|barrada/i.test(title) ? 'bad' : 'ok')
    }
    const onTap = (t: PushTap) => {
      if (t.kind === 'app.update') return offerUpdate(true)
      const cur = latest.current
      // a notification of a company this person is no longer in opens nothing: never its screen in another company
      const org = t.org ? cur.orgs.find((o) => o.id === t.org) : cur.org
      if (!org) return
      if (org.id !== cur.org?.id) cur.setOrg(org.id)
      if ((t.mode === 'test' || t.mode === 'live') && t.mode !== cur.mode) cur.setMode(t.mode)
      rnav(orgPath(org.slug, (t.url ?? '/app').replace(/^\/app/, '')))
    }
    // the computer app: its own stream of notifications (lib/native.ts), shown by Windows or Linux
    if (isDesktopApp()) return startDesktopNotifications(API, { onTap, onForeground })
    let stop = () => {}
    const asked = (() => { try { return localStorage.getItem('suypay:asked-push') === '1' } catch { return true } })()
    void startNativeApp({ ask: !asked, onForeground, onTap })
      .then((off) => { stop = off; try { localStorage.setItem('suypay:asked-push', '1') } catch { /* ignore */ } })
    return () => stop()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}

export function Layout() {
  const s = useSession()
  const nav = useNavigate()
  const loc = useLocation()
  const [more, setMore] = useState(false)
  const [cmdk, setCmdk] = useState(false)
  const [newPay, setNewPay] = useState(false)
  // a new screen starts at its top, like any other page; the menu keeps the page you are on in view, clear of the
  // sticky footer (a short window used to hide Integrações and Eventos under it)
  const side = useRef<HTMLElement>(null)
  useEffect(() => {
    scrollPageTop()
    const host = side.current, link = host?.querySelector<HTMLElement>('.nav .nav-link.active')
    if (!host || !link) return
    const foot = host.querySelector<HTMLElement>('.side-foot')?.offsetHeight ?? 0
    const top = link.offsetTop, bottom = top + link.offsetHeight
    if (bottom > host.scrollTop + host.clientHeight - foot) host.scrollTo({ top: bottom - host.clientHeight + foot + 12, behavior: 'smooth' })
    else if (top < host.scrollTop) host.scrollTo({ top: top - 12, behavior: 'smooth' })
  }, [loc.pathname])
  useLiveUpdates()
  useNativeApp()
  const can = useCan()
  const allowed = (i: Item) => !i.need || can(i.need)
  // a read-only role sees no "Nova cobrança" anywhere; the server refuses it anyway
  const sells = can('charges.create')
  const sellsNow = useRef(sells)
  sellsNow.current = sells

  useEffect(() => setMore(false), [loc.pathname])
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCmdk((v) => !v) }
      if (sellsNow.current && e.key === 'c' && !e.metaKey && !e.ctrlKey && !(e.target as HTMLElement).closest('input,textarea,[contenteditable]')) setNewPay(true)
    }
    const open = () => sellsNow.current && setNewPay(true)
    addEventListener('keydown', h)
    addEventListener('suypay:new-payment', open)
    return () => { removeEventListener('keydown', h); removeEventListener('suypay:new-payment', open) }
  }, [])

  const commands: Command[] = useMemo(() => [
    ...(sells ? [{ id: 'new', group: 'Ações', label: 'Nova cobrança', icon: <I.plus />, hint: 'Atalho: C', run: () => setNewPay(true), keywords: 'criar pix boleto cartão cobrar' }] : []),
    { id: 'sub', group: 'Ações', label: 'Nova assinatura', icon: <I.repeat />, run: () => nav('/app/subscriptions'), keywords: 'recorrente assinatura mensalidade pix automático cartão' },
    { id: 'mode', group: 'Ações', label: s.mode === 'test' ? 'Mudar para dados reais' : 'Mudar para modo de teste', icon: <I.eye />, run: () => s.setMode(s.mode === 'test' ? 'live' : 'test') },
    ...[...MAIN, ...RECEIVING, ...DEV, ...SETTINGS].filter(allowed).map((i) => ({ id: i.to, group: 'Ir para', label: i.label === 'Geral' ? 'Configuração geral' : i.label, icon: <i.icon />, run: () => nav(i.to) })),
    { id: 'docs', group: 'Ajuda', label: 'Abrir documentação', icon: <I.book />, run: () => window.open(docsUrl(), '_blank') },
  ], [s, nav])

  const link = (i: Item) => <NavLink key={i.to} to={i.to} end={i.end} className="nav-link"><i.icon duo />{i.label}</NavLink>
  const group = (title: string, items: Item[]) => {
    const visible = items.filter(allowed)
    return visible.length ? <><div className="nav-h">{title}</div><nav className="nav">{visible.map(link)}</nav></> : null
  }

  return (
    <div className={`shell ${s.mode === 'test' ? 'is-test' : ''}`}>
      <aside className="side" ref={side}>
        {/* one pink marker for the whole menu, gliding to the page you are on (design/MOTION.md) */}
        <Glide selector=".nav .nav-link.active" dep={loc.pathname} />
        <div className="side-top"><Logo /><ThemeToggle /></div>
        <OrgSwitcher />
        <button className="side-search" onClick={() => setCmdk(true)}><I.search width={16} /><span className="grow">Buscar</span><Kbd>⌘K</Kbd></button>
        <nav className="nav">{MAIN.filter(allowed).map(link)}</nav>
        {group('Recebimento', RECEIVING)}
        {group('Desenvolvedores', DEV)}
        {group('Configuração', SETTINGS)}
        <div className="side-foot">
          <a className="nav-link" href={docsUrl()} target="_blank" rel="noreferrer"><I.book />Documentação<I.external width={12} className="nav-ext" /></a>
          <div className="me">
            <Avatar src={s.user?.avatar_url} name={s.user?.login} size={32} />
            <span className="grow"><b className="ellipsis">{s.user?.name ?? s.user?.login}</b><small>@{s.user?.login}</small></span>
            <button className="icon-btn" onClick={s.logout} aria-label="Sair" title="Sair"><I.logout /></button>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-logo"><Logo height={20} /></div>
          <div className="topbar-mode" data-flow>
            <Segmented size="sm" value={s.mode} onChange={s.setMode} options={[{ value: 'test', label: 'Teste' }, { value: 'live', label: 'Real' }]} />
            {s.mode === 'test' && <Badge tone="warn"><span className="topbar-badge-long">Você está vendo dados de teste</span><span className="topbar-badge-short">Dados de teste</span></Badge>}
          </div>
          <div className="topbar-actions">
            <button className="icon-btn topbar-search" onClick={() => setCmdk(true)} aria-label="Buscar"><I.search /></button>
            {sells && <Button variant="primary" size="sm" icon={<I.plus />} onClick={() => setNewPay(true)} className="topbar-new">Nova cobrança</Button>}
          </div>
        </header>
        {/* keyed by the address too: each screen comes in with page-in, not only the first one */}
        {s.org?.suspended && <div className="suspended-bar" role="alert" data-flow-item><I.alert width={16} />Esta empresa está suspensa: cobranças e saques estão parados. <NavLink to="/app/protection" className="link">Ver detalhes</NavLink></div>}
        <main className="content" key={`${s.org?.id}:${s.mode}:${loc.pathname}`}>
          <Outlet />
        </main>
      </div>

      <nav className="tabbar">
        {MAIN.slice(0, 2).map((i) => <NavLink key={i.to} to={i.to} end={i.end} className="tab"><i.icon duo /><span>{i.label}</span></NavLink>)}
        {sells && <button className="tab tab-fab" onClick={() => setNewPay(true)} aria-label="Nova cobrança"><span><I.plus /></span></button>}
        <NavLink to="/app/connections" className="tab"><I.plug duo /><span>Contas</span></NavLink>
        <button className={`tab ${more ? 'active' : ''}`} onClick={() => setMore(true)}><I.menu duo /><span>Mais</span></button>
        <Glide selector=".tab.active" axis="x" dep={`${loc.pathname}:${more}`} />
      </nav>

      {/* the person and "Sair" sit in the sheet's footer, so they stay in view however many screens the grid has */}
      <Sheet open={more} onClose={() => setMore(false)} footer={
        <div className="me">
          <Avatar src={s.user?.avatar_url} name={s.user?.login} size={36} />
          <span className="grow"><b className="ellipsis">{s.user?.name ?? s.user?.login}</b><small>@{s.user?.login}</small></span>
          <ThemeToggle />
          <Button variant="ghost" size="sm" icon={<I.logout />} onClick={s.logout}>Sair</Button>
        </div>
      }>
        <OrgSwitcher />
        {/* Contas already has its own tab in the bar below */}
        {([['Vendas', MAIN.slice(2)], ['Recebimento', RECEIVING.filter((i) => i.to !== '/app/connections')], ['Desenvolvedores', DEV], ['Configuração', SETTINGS]] as const).map(([title, items]) => {
          const visible = items.filter(allowed)
          return visible.length ? (
            <section key={title} className="more-sec">
              <div className="nav-h">{title}</div>
              <div className="more-grid">
                {visible.map((i) => <NavLink key={i.to} to={i.to} end={i.end} className="more-item"><span><i.icon duo /></span>{i.label}</NavLink>)}
                {title === 'Configuração' && <a className="more-item" href={docsUrl()} target="_blank" rel="noreferrer"><span><I.book /></span>Documentação</a>}
              </div>
            </section>
          ) : null
        })}
      </Sheet>

      <CommandPalette open={cmdk} onClose={() => setCmdk(false)} commands={commands} />
      <NewPayment open={newPay} onClose={() => setNewPay(false)} />
    </div>
  )
}
