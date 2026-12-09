import { useEffect, useState } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { setMeta } from './lib/seo'
import { useSession } from './lib/session'
import { Landing } from './pages/Landing'
import { Pricing } from './pages/Pricing'
import { Login } from './pages/Login'
import { PasswordAuth } from './pages/PasswordAuth'
import { Invite } from './pages/Invite'
import { Pay } from './pages/Pay'
import { Privacy, Terms, WalletDisclosure } from './pages/Legal'
import { Brand } from './pages/Brand'
import { Subscriptions, SubscriptionDetail } from './pages/app/Subscriptions'
import { Disputes } from './pages/app/Disputes'
import { Layout } from './pages/app/Layout'
import { Overview } from './pages/app/Overview'
import { Payments } from './pages/app/Payments'
import { PaymentDetail } from './pages/app/PaymentDetail'
import { Customers } from './pages/app/Customers'
import { Connections } from './pages/app/Connections'
import { Rules } from './pages/app/Rules'
import { Reconciliation } from './pages/app/Reconciliation'
import { Developers } from './pages/app/Developers'
import { OAuthApps } from './pages/app/OAuthApps'
import { Team } from './pages/app/Team'
import { OAuthConsent } from './pages/OAuthConsent'
import { IS_DASH, onCheckoutHost, orgPath, PANEL, useInPageLinks, withOrg } from './lib/router'
import { NotFound, PanelNotFound } from './pages/NotFound'
import { api } from './lib/api'
import { inAppShell } from './lib/native'
import { Avatar, Button, Card, Field, Input, Logo, LogoSymbol, Notice } from './ui'
import { Webhooks } from './pages/app/Webhooks'
import { Integrations } from './pages/app/Integrations'
import { Events } from './pages/app/Events'
import { Protection } from './pages/app/Protection'
import { Settings } from './pages/app/Settings'
import { Payouts } from './pages/app/Payouts'
import { Subaccounts } from './pages/app/Subaccounts'
import { Billing, BILLING_RETURN_ORG } from './pages/app/Billing'
import { Wallet, WALLET_RETURN_ORG } from './pages/app/Wallet'
import { PUBLIC_WEB_PAGES, SITE_DESCRIPTION, SITE_TITLE } from '../seo'

/**
 * The breathing of every loading mark starts at the page's own start, not when each one is drawn: when one mark
 * replaces another (index.html's, then this one, then the panel's own) the symbol keeps its rhythm instead of
 * jumping back to full size, which read as a flash.
 */
export function alignBoot(el: Element | null) {
  el?.querySelectorAll('.logo-symbol').forEach((s) => s.getAnimations?.().forEach((a) => { a.startTime = 0 }))
}

/** While the session loads: the symbol, breathing once a second. Same look as the pre-JS screen in index.html. */
export function Boot() {
  return <div className="boot" role="status" aria-label="Carregando" ref={alignBoot}><LogoSymbol size={40} /></div>
}

function Protected({ children }: { children: React.ReactNode }) {
  const { status } = useSession()
  if (status === 'loading') return <Boot />
  if (status === 'anonymous') return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />
  return <>{children}</>
}

/** Words after /app/ that are screens, not companies: an old link like /app/payments goes to the open company */
const SECTIONS = new Set(['payments', 'subscriptions', 'disputes', 'customers', 'payouts', 'subaccounts', 'wallet', 'connections', 'rules', 'reconciliation', 'protection', 'developers', 'webhooks', 'integrations', 'events', 'settings', 'providers', 'routing'])

/** /app → the company opened last (or the first one) */
function OrgHome() {
  const s = useSession()
  const { search } = useLocation()
  const org = s.org ?? s.orgs[0]
  if (!org) return <FirstOrg />
  return <Navigate to={`${orgPath(org.slug)}${search}`} replace />
}

/**
 * The company comes from the address, so two tabs can show two companies, and a shared link opens the right one.
 * Names may repeat between companies; the slug never does.
 */
function OrgScope() {
  const s = useSession()
  const { org: slug } = useParams()
  const loc = useLocation()
  const found = s.orgs.find((o) => o.slug === slug)
  useEffect(() => { if (found && s.org?.id !== found.id) s.setOrg(found.id) }, [found?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!found) {
    const current = s.org ?? s.orgs[0]
    if (slug && SECTIONS.has(slug) && current) return <Navigate to={`${orgPath(current.slug, loc.pathname.slice(PANEL.length))}${loc.search}`} replace />
    return (
      <div className="auth"><Card title="Empresa não encontrada" subtitle="Este endereço não é de uma empresa em que você está. Escolha uma:">
        <div className="menu-list">{s.orgs.map((o) => <a key={o.id} className="menu-item" href={orgPath(o.slug)}><Avatar name={o.name} size={26} /><span className="menu-text">{o.name}<small>/{o.slug}</small></span></a>)}</div>
      </Card></div>
    )
  }
  if (s.org?.id !== found.id) return <Boot />
  return <Outlet />
}

/** Someone without any company (they left the last one): start a new one */
function FirstOrg() {
  const s = useSession()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const create = async () => {
    setBusy(true); setError(null)
    try { const o = await api('/v1/orgs', { body: { name: name.trim() } }); await s.refresh(); location.assign(orgPath(o.slug)) }
    catch (e) { setError((e as Error).message); setBusy(false) }
  }
  return (
    <div className="auth"><div className="auth-card">
      <Logo />
      <div><h1>Crie uma empresa</h1><p>Você não participa de nenhuma empresa agora. Crie uma, ou peça um convite para quem já usa a Sarah.</p></div>
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="Nome"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Loja da Maria" autoFocus onKeyDown={(e) => e.key === 'Enter' && name.trim().length >= 2 && create()} /></Field>
      <Button variant="primary" size="lg" block loading={busy} disabled={name.trim().length < 2} onClick={create}>Criar empresa</Button>
    </div></div>
  )
}

/** dash.<domain>/app/acme → dash.<domain>/acme: old links and screens that still write /app */
function DropApp() {
  const { pathname, search, hash } = useLocation()
  return <Navigate to={`${pathname.slice(4) || '/'}${search}${hash}`} replace />
}

function OrgRedirect({ to }: { to: string }) {
  const s = useSession()
  return <Navigate to={withOrg(to, s.org?.slug) as string} replace />
}

/**
 * The hosted checkout returns here. The callback URL is deliberately generic,
 * so it does not disclose a company slug; the originating company is retained
 * only in this browser's session storage.
 */
function HostedCheckoutReturn({ storageKey, destination }: { storageKey: string; destination: string }) {
  const s = useSession()
  const loc = useLocation()
  const remembered = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(storageKey)
  const org = s.orgs.find((item) => item.slug === remembered) ?? s.org ?? s.orgs[0]
  // The callback URLs set this one state value. Do not carry arbitrary query
  // data from a third-party hosted checkout into the dashboard URL.
  const checkout = new URLSearchParams(loc.search).get('checkout')
  const search = checkout && ['success', 'canceled', 'expired'].includes(checkout) ? `?checkout=${checkout}` : ''
  if (remembered) sessionStorage.removeItem(storageKey)
  if (!org) return <Navigate to={IS_DASH ? '/' : '/app'} replace />
  return <Navigate to={`${orgPath(org.slug, destination)}${search}`} replace />
}

function BillingReturn() {
  return <HostedCheckoutReturn storageKey={BILLING_RETURN_ORG} destination="/settings/billing" />
}

function WalletReturn() {
  return <HostedCheckoutReturn storageKey={WALLET_RETURN_ORG} destination="/wallet" />
}

/** Only the public site is indexed; the panel, payment links and invites are private by nature */
function useRouteMeta() {
  const { pathname } = useLocation()
  useEffect(() => {
    const pay = onCheckoutHost() || pathname.startsWith('/pay/')
    const oauth = window.location.hostname.startsWith('oauth.') || pathname.startsWith('/oauth/')
    const publicPage = PUBLIC_WEB_PAGES.find((page) => page.path === pathname)
    if (publicPage && !pay && !oauth) return setMeta({ ...publicPage, noindex: publicPage.noindex ?? false })
    setMeta({
      title: pay ? 'Pagamento · Sarah' : oauth ? 'Autorizar app · Sarah' : pathname.startsWith('/login') ? 'Entrar · Sarah' : pathname.startsWith('/convite') ? 'Convite · Sarah' : 'Painel · Sarah',
      description: pay ? 'Página segura de pagamento por Pix, boleto ou cartão.' : oauth ? 'Autorize um app a usar a sua conta Sarah.' : SITE_DESCRIPTION,
      noindex: true,
    })
  }, [pathname])
}

export function App() {
  useRouteMeta()
  useInPageLinks()
  if (window.location.hostname.startsWith('oauth.')) return <Routes><Route path="*" element={<OAuthConsent />} /></Routes>
  if (onCheckoutHost()) return <Routes>
    <Route path="/privacidade" element={<Privacy />} />
    <Route path="/termos" element={<Terms />} />
    <Route path="/carteira" element={<WalletDisclosure />} />
    <Route path="/:id" element={<Pay />} />
    <Route path="/pay/:id" element={<Pay />} />
    <Route path="*" element={<Pay />} />
  </Routes>
  const org = (
    <Route element={<Layout />}>
      <Route index element={<Overview />} />
      <Route path="payments" element={<Payments />} />
      <Route path="payments/:id" element={<PaymentDetail />} />
      <Route path="subscriptions" element={<Subscriptions />} />
      <Route path="subscriptions/:id" element={<SubscriptionDetail />} />
      <Route path="disputes" element={<Disputes />} />
      <Route path="customers" element={<Customers />} />
      <Route path="payouts" element={<Payouts />} />
      <Route path="subaccounts" element={<Subaccounts />} />
      <Route path="wallet" element={<Wallet />} />
      <Route path="connections" element={<Connections />} />
      <Route path="rules" element={<Rules />} />
      <Route path="reconciliation" element={<Reconciliation />} />
      <Route path="protection" element={<Protection />} />
      <Route path="webhooks" element={<Webhooks />} />
      <Route path="integrations" element={<Integrations />} />
      <Route path="events" element={<Events />} />
      <Route path="settings" element={<Settings />} />
      <Route path="settings/billing" element={<Billing />} />
      <Route path="settings/team" element={<Team />} />
      <Route path="settings/oauth" element={<OAuthApps />} />
      <Route path="developers" element={<Developers />} />
      <Route path="settings/keys" element={<OrgRedirect to="/app/developers" />} />
      <Route path="providers" element={<OrgRedirect to="/app/connections" />} />
      <Route path="routing" element={<OrgRedirect to="/app/rules" />} />
      <Route path="*" element={<PanelNotFound />} />
    </Route>
  )
  // dash.<domain>: the panel at the root, nothing of the public site
  if (IS_DASH) return (
    <Routes>
      <Route path="/" element={<Protected><OrgHome /></Protected>} />
      <Route path="/login" element={<Login />} />
      <Route path="/login/cadastro" element={<PasswordAuth key="register" page="register" />} />
      <Route path="/login/verificar" element={<PasswordAuth key="verify" page="verify" />} />
      <Route path="/login/esqueci" element={<PasswordAuth key="forgot" page="forgot" />} />
      <Route path="/login/redefinir" element={<PasswordAuth key="reset" page="reset" />} />
      <Route path="/convite/:token" element={<Invite />} />
      <Route path="/billing-return" element={<Protected><BillingReturn /></Protected>} />
      <Route path="/wallet-return" element={<Protected><WalletReturn /></Protected>} />
      <Route path="/app/*" element={<DropApp />} />
      <Route path="/:org" element={<Protected><OrgScope /></Protected>}>{org}</Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
  return (
    <Routes>
      {/* the phone app is the panel only: an app pointed at a host without dash. (a preview) opens /app */}
      <Route path="/" element={inAppShell() ? <Navigate to="/app" replace /> : <Landing />} />
      <Route path="/precos" element={<Pricing />} />
      <Route path="/privacidade" element={<Privacy />} />
      <Route path="/termos" element={<Terms />} />
      <Route path="/carteira" element={<WalletDisclosure />} />
      <Route path="/marca" element={<Brand />} />
      <Route path="/login" element={<Login />} />
      <Route path="/login/cadastro" element={<PasswordAuth key="register" page="register" />} />
      <Route path="/login/verificar" element={<PasswordAuth key="verify" page="verify" />} />
      <Route path="/login/esqueci" element={<PasswordAuth key="forgot" page="forgot" />} />
      <Route path="/login/redefinir" element={<PasswordAuth key="reset" page="reset" />} />
      <Route path="/convite/:token" element={<Invite />} />
      <Route path="/pay/:id" element={<Pay />} />
      <Route path="/oauth/authorize" element={<OAuthConsent />} />
      <Route path="/app" element={<Protected><OrgHome /></Protected>} />
      <Route path="/app/billing-return" element={<Protected><BillingReturn /></Protected>} />
      <Route path="/app/wallet-return" element={<Protected><WalletReturn /></Protected>} />
      <Route path="/app/:org" element={<Protected><OrgScope /></Protected>}>{org}</Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
