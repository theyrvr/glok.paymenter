import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { I } from '../../components/icons'
import { ThemeToggle } from '../../components/ThemeToggle'
import { api } from '../../lib/api'
import { docsUrl } from '../../lib/format'
import { useLiveUpdates } from '../../lib/live'
import { useSession } from '../../lib/session'
import { Avatar, Badge, Button, CommandPalette, Dialog, Field, Input, Kbd, Logo, Popover, Segmented, Sheet, useIsMobile, useToast, type Command } from '../../ui'
import { NewPayment } from './NewPayment'

type Item = { to: string; label: string; icon: (p: React.SVGProps<SVGSVGElement>) => React.ReactElement; end?: boolean }
const MAIN: Item[] = [
  { to: '/app', label: 'Início', icon: I.home, end: true },
  { to: '/app/payments', label: 'Pagamentos', icon: I.card },
  { to: '/app/subscriptions', label: 'Pix Automático', icon: I.repeat },
  { to: '/app/disputes', label: 'Contestações', icon: I.alert },
  { to: '/app/payouts', label: 'Saques', icon: I.wallet },
  { to: '/app/subaccounts', label: 'Subcontas', icon: I.split },
  { to: '/app/customers', label: 'Clientes', icon: I.users },
]
const SETUP: Item[] = [
  { to: '/app/connections', label: 'Contas conectadas', icon: I.plug },
  { to: '/app/rules', label: 'Regras', icon: I.route },
  { to: '/app/reconciliation', label: 'Conferência', icon: I.scale },
]
const DEV: Item[] = [
  { to: '/app/developers', label: 'Chaves e MCP', icon: I.code },
  { to: '/app/webhooks', label: 'Webhooks', icon: I.zap },
  { to: '/app/events', label: 'Eventos', icon: I.layers },
]

function OrgSwitcher() {
  const s = useSession()
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const mobile = useIsMobile()
  const toast = useToast()

  const create = async () => {
    setBusy(true)
    try {
      const o = await api('/v1/orgs', { body: { name } })
      await s.refresh(); s.setOrg(o.id); setCreating(false); setName(''); toast(`${o.name} criada`)
    } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(false) }
  }

  const list = (
    <div className="menu-list">
      {s.orgs.map((o) => (
        <button key={o.id} type="button" className="menu-item" aria-selected={o.id === s.org?.id} onClick={() => { s.setOrg(o.id); setOpen(false) }}>
          <Avatar name={o.name} size={26} />
          <span className="menu-text">{o.name}<small>{o.role === 'owner' ? 'Dona' : o.role === 'admin' ? 'Admin' : 'Membro'}</small></span>
          {o.id === s.org?.id && <I.check width={16} className="menu-check" />}
        </button>
      ))}
      <button type="button" className="menu-item" onClick={() => { setOpen(false); setCreating(true) }}><span className="menu-ic"><I.plus /></span><span className="menu-text">Nova empresa</span></button>
    </div>
  )

  return (
    <>
      <button ref={ref} className={`org-btn ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        <Avatar name={s.org?.name} size={30} />
        <span className="grow"><b className="ellipsis">{s.org?.name}</b><small>{s.orgs.length > 1 ? `${s.orgs.length} empresas` : 'Sua empresa'}</small></span>
        <I.chevron width={16} className="org-chev" />
      </button>
      {mobile ? <Sheet open={open} onClose={() => setOpen(false)} title="Empresas">{list}</Sheet>
        : <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} width="anchor" className="popover-menu">{list}</Popover>}
      <Dialog open={creating} onClose={() => setCreating(false)} title="Nova empresa" description="Cada empresa tem as próprias contas, equipe e dados." size="sm"
        footer={<><Button variant="ghost" onClick={() => setCreating(false)}>Cancelar</Button><Button variant="primary" loading={busy} disabled={name.trim().length < 2} onClick={create}>Criar empresa</Button></>}>
        <Field label="Nome"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Loja da Maria" autoFocus onKeyDown={(e) => e.key === 'Enter' && name.trim().length >= 2 && create()} /></Field>
      </Dialog>
    </>
  )
}

export function Layout() {
  const s = useSession()
  const nav = useNavigate()
  const loc = useLocation()
  const [more, setMore] = useState(false)
  const [cmdk, setCmdk] = useState(false)
  const [newPay, setNewPay] = useState(false)
  useLiveUpdates()

  useEffect(() => { setMore(false); window.scrollTo({ top: 0 }) }, [loc.pathname])
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCmdk((v) => !v) }
      if (e.key === 'c' && !e.metaKey && !e.ctrlKey && !(e.target as HTMLElement).closest('input,textarea,[contenteditable]')) setNewPay(true)
    }
    const open = () => setNewPay(true)
    addEventListener('keydown', h)
    addEventListener('glok:new-payment', open)
    return () => { removeEventListener('keydown', h); removeEventListener('glok:new-payment', open) }
  }, [])

  const commands: Command[] = useMemo(() => [
    { id: 'new', group: 'Ações', label: 'Nova cobrança', icon: <I.plus />, hint: 'Atalho: C', run: () => setNewPay(true), keywords: 'criar pix boleto cartão cobrar' },
    { id: 'sub', group: 'Ações', label: 'Novo Pix Automático', icon: <I.repeat />, run: () => nav('/app/subscriptions'), keywords: 'recorrente assinatura mensalidade' },
    { id: 'mode', group: 'Ações', label: s.mode === 'test' ? 'Mudar para dados reais' : 'Mudar para modo de teste', icon: <I.eye />, run: () => s.setMode(s.mode === 'test' ? 'live' : 'test') },
    ...[...MAIN, ...SETUP, ...DEV, { to: '/app/settings', label: 'Equipe e empresa', icon: I.gear }].map((i) => ({ id: i.to, group: 'Ir para', label: i.label, icon: <i.icon />, run: () => nav(i.to) })),
    { id: 'docs', group: 'Ajuda', label: 'Abrir documentação', icon: <I.book />, run: () => window.open(docsUrl(), '_blank') },
  ], [s, nav])

  const link = (i: Item) => <NavLink key={i.to} to={i.to} end={i.end} className="nav-link"><i.icon />{i.label}</NavLink>

  return (
    <div className={`shell ${s.mode === 'test' ? 'is-test' : ''}`}>
      <aside className="side">
        <div className="side-top"><Logo /><ThemeToggle /></div>
        <OrgSwitcher />
        <button className="side-search" onClick={() => setCmdk(true)}><I.search width={16} /><span className="grow">Buscar</span><Kbd>⌘K</Kbd></button>
        <nav className="nav">{MAIN.map(link)}</nav>
        <div className="nav-h">Configuração</div>
        <nav className="nav">{SETUP.map(link)}</nav>
        <div className="nav-h">Desenvolvedores</div>
        <nav className="nav">{DEV.map(link)}</nav>
        <div className="side-foot">
          <a className="nav-link" href={docsUrl()} target="_blank" rel="noreferrer"><I.book />Documentação<I.external width={12} className="nav-ext" /></a>
          {link({ to: '/app/settings', label: 'Equipe e empresa', icon: I.gear })}
          <div className="me">
            <Avatar src={s.user?.avatar_url} name={s.user?.login} size={32} />
            <span className="grow"><b className="ellipsis">{s.user?.name ?? s.user?.login}</b><small>@{s.user?.login}</small></span>
            <button className="icon-btn" onClick={s.logout} aria-label="Sair" title="Sair"><I.logout /></button>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-mobile"><Logo height={20} /></div>
          <div className="topbar-mode">
            <Segmented size="sm" value={s.mode} onChange={s.setMode} options={[{ value: 'test', label: 'Teste' }, { value: 'live', label: 'Real' }]} />
            {s.mode === 'test' && <Badge tone="warn">Você está vendo dados de teste</Badge>}
          </div>
          <div className="topbar-actions">
            <button className="icon-btn topbar-search" onClick={() => setCmdk(true)} aria-label="Buscar"><I.search /></button>
            <Button variant="primary" size="sm" icon={<I.plus />} onClick={() => setNewPay(true)} className="topbar-new">Nova cobrança</Button>
          </div>
        </header>
        <main className="content" key={`${s.org?.id}:${s.mode}`}>
          <Outlet />
        </main>
      </div>

      <nav className="tabbar">
        {MAIN.slice(0, 2).map((i) => <NavLink key={i.to} to={i.to} end={i.end} className="tab"><i.icon /><span>{i.label}</span></NavLink>)}
        <button className="tab tab-fab" onClick={() => setNewPay(true)} aria-label="Nova cobrança"><span><I.plus /></span></button>
        <NavLink to="/app/connections" className="tab"><I.plug /><span>Contas</span></NavLink>
        <button className={`tab ${more ? 'active' : ''}`} onClick={() => setMore(true)}><I.menu /><span>Mais</span></button>
      </nav>

      <Sheet open={more} onClose={() => setMore(false)}>
        <OrgSwitcher />
        <div className="more-grid">
          {/* Contas already has its own tab in the bar below */}
          {[...MAIN.slice(2), ...SETUP.filter((i) => i.to !== '/app/connections'), ...DEV, { to: '/app/settings', label: 'Equipe', icon: I.gear }].map((i) => (
            <NavLink key={i.to} to={i.to} className="more-item"><span><i.icon /></span>{i.label}</NavLink>
          ))}
          <a className="more-item" href={docsUrl()} target="_blank" rel="noreferrer"><span><I.book /></span>Documentação</a>
        </div>
        <div className="me">
          <Avatar src={s.user?.avatar_url} name={s.user?.login} size={36} />
          <span className="grow"><b>{s.user?.name ?? s.user?.login}</b><small>@{s.user?.login}</small></span>
          <ThemeToggle />
          <Button variant="ghost" size="sm" icon={<I.logout />} onClick={s.logout}>Sair</Button>
        </div>
      </Sheet>

      <CommandPalette open={cmdk} onClose={() => setCmdk(false)} commands={commands} />
      <NewPayment open={newPay} onClose={() => setNewPay(false)} />
    </div>
  )
}
