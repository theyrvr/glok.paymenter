import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { I, type Icon } from '../../web/src/components/icons'
import { date, money } from '../../web/src/lib/format'
import { Logo, LogoSymbol } from '../../web/src/ui/brand'
import { Button, Card, Copy, Empty, Notice, Skeleton, SkeletonRows, Badge } from '../../web/src/ui/primitives'
import { Field, Input, Segmented, Switch, Textarea } from '../../web/src/ui/form'
import { ConfirmProvider, Dialog, ToastProvider, useConfirm, useToast } from '../../web/src/ui/overlay'
import { adminApi, adminDownload, setAdminCsrf } from './api'

type PlatformRole = 'owner' | 'operator' | 'viewer'

type Identity = {
  authenticated: boolean
  user?: { login: string; name: string | null; email: string | null }
  role?: PlatformRole | null
  pending_invite?: boolean
  csrf_token?: string
}

type FinanceSettings = {
  asaas_fee_bps: number
  tax_reserve_bps: number | null
  fiscal_enabled: boolean
  tax_regime: 'simples_nacional'
  legal_name: string | null
  legal_document: string | null
  municipal_service_id: string | null
  municipal_service_code: string | null
  municipal_service_name: string | null
  fiscal_description: string | null
  issue_ready: boolean
  updated_at: string
}

type Overview = {
  period_days: number
  as_of: string
  settings: FinanceSettings
  billing: {
    confirmed_count: number
    received_count: number
    estimated_fee_count: number
    gross_amount: number
    fee_amount: number
    net_amount: number
    tax_reserve_amount: number | null
    tax_reserve_bps: number | null
  }
  billing_funnel: { created: number; checkout_opened: number; payment_confirmed: number }
  invoices: Record<string, number>
  gateways: Array<{
    provider: string
    payments: number
    organizations: number
    gross_amount: number
    fee_amount: number
    net_amount: number
    fiscal: FiscalCapability
  }>
}

type ListAnswer<T> = {
  object: 'list'
  data: T[]
  has_more: boolean
  page: number | null
  limit: number
  next_page: number | null
}

type BillingPayment = {
  id: string
  asaas_payment_id: string
  billing_subscription_id: string | null
  plan: string | null
  organization: { id: string; name: string } | null
  status: string
  gross_amount: number
  fee_amount: number
  net_amount: number
  fee_source: 'reported' | 'configured'
  due_date: string | null
  paid_at: string | null
  created_at: string
}

type PlatformBillingDispute = {
  id: string
  billing_payment_id: string
  asaas_payment_id: string
  status: 'open' | 'under_review' | 'awaiting_reversal' | 'lost' | 'closed'
  reason: string | null
  amount: number | null
  plan: string | null
  organization: { id: string; name: string } | null
  paid_at: string | null
  created_at: string
  updated_at: string
  draft: { text: string | null; source: 'ai' | 'template' | null; state: 'queued' | 'generating' | 'ready' | 'fallback' | null; sent: false; updated_at: string | null } | null
}

type FiscalInvoice = {
  id: string
  billing_payment_id: string | null
  status: string
  amount: number
  description: string
  provider: string
  provider_invoice_id: string | null
  provider_number: string | null
  document_url: string | null
  last_error: string | null
  requested_at: string | null
  submitted_at: string | null
  authorized_at: string | null
  refund_review_required: boolean
  created_at: string
  payment: { id: string; status: string; gross_amount: number; net_amount: number } | null
  organization: { id: string; name: string } | null
}

type FiscalCapability = {
  provider: string
  document_flow: string
  label: string
  detail: string
  reconciliation: string
  source: string
  reviewed_on: string
}

type Access = {
  admins: Array<{
    user_id: string
    role: PlatformRole
    created_at: string
    login: string
    name: string | null
    email: string | null
    avatar_url: string | null
  }>
  invites: Array<{
    id: string
    email: string
    role: Exclude<PlatformRole, 'owner'>
    expires_at: string
    created_at: string
    created_by: string | null
  }>
}

type Audit = {
  id: string
  action: string
  target_type: string | null
  target_id: string | null
  detail: Record<string, unknown>
  created_at: string
  actor_login: string | null
  actor_name: string | null
}

type AdminWallet = {
  id: string
  organization: { id: string; name: string }
  mode: 'test' | 'live'
  status: string
  kyc_status: string
  display_name: string
  person_type: 'individual' | 'company'
  document_hint: string
  available_balance: number | null
  blocked_balance: number | null
  balance_checked_at: string | null
  blocked_at: string | null
  blocked_reason: string | null
  route_enabled: boolean
  created_at: string
  updated_at: string
}

type AdminWalletDetail = {
  wallet: AdminWallet & {
    balance: { available: number | null; held: number; blocked: number | null; checked_at: string | null }
    routing: { id: string; label: string; enabled: boolean; priority: number; methods: string[] } | null
  }
  kyc_events: Array<{ status: string; source: string; detail: Record<string, unknown>; created_at: string }>
  movements: Array<{ id: string; kind: string; amount: number; provider_payment_id: string | null; occurred_at: string }>
  holds: Array<{ id: string; action: 'blocked' | 'released'; amount: number; reason: string; provider_payment_id: string | null; occurred_at: string }>
  payouts: Array<{ id: string; status: string; amount: number; fee: number | null; destination: { label?: string; key?: string }; uncertain: boolean; failure_reason: string | null; created_at: string }>
  disputes: Array<{ id: string; status: string; amount: number | null; reason: string | null; created_at: string }>
  audit: Array<{ action: string; actor: string | null; detail: Record<string, unknown>; created_at: string }>
}

type QueryResult<T> = {
  data: T | null
  error: Error | null
  loading: boolean
  reload: () => Promise<void>
}

function useAdminQuery<T>(path: string | null): QueryResult<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [loading, setLoading] = useState(!!path)

  const reload = useCallback(async () => {
    if (!path) {
      setData(null)
      setError(null)
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      setData(await adminApi<T>(path))
      setError(null)
    } catch (reason) {
      setError(reason as Error)
    } finally {
      setLoading(false)
    }
  }, [path])

  useEffect(() => { void reload() }, [reload])
  return { data, error, loading, reload }
}

function pagePath(path: string, page: number, limit: number) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) })
  return `${path}${path.includes('?') ? '&' : '?'}${query}`
}

function usePagedAdmin<T>(path: string | null, limit = 30) {
  const [rows, setRows] = useState<T[]>([])
  const [nextPage, setNextPage] = useState<number | null>(null)
  const [loading, setLoading] = useState(!!path)
  const [moreLoading, setMoreLoading] = useState(false)
  const [error, setError] = useState<Error | null>(null)

  const load = useCallback(async (page: number, append: boolean) => {
    if (!path) {
      setRows([])
      setNextPage(null)
      setLoading(false)
      return
    }
    append ? setMoreLoading(true) : setLoading(true)
    try {
      const answer = await adminApi<ListAnswer<T>>(pagePath(path, page, limit))
      setRows((current) => append ? [...current, ...answer.data] : answer.data)
      setNextPage(answer.next_page)
      setError(null)
    } catch (reason) {
      setError(reason as Error)
    } finally {
      append ? setMoreLoading(false) : setLoading(false)
    }
  }, [limit, path])

  useEffect(() => {
    setRows([])
    setNextPage(null)
    void load(1, false)
  }, [load])

  return {
    rows,
    error,
    loading,
    moreLoading,
    hasMore: nextPage !== null,
    reload: () => load(1, false),
    more: () => nextPage && !moreLoading ? load(nextPage, true) : Promise.resolve(),
  }
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível carregar estes dados.'
}

function asBps(value: number | null | undefined) {
  return value === null || value === undefined ? 'Não definido' : `${(value / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
}

function titleCase(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (part) => part.toUpperCase())
}

function paymentStatus(status: string) {
  const items: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'info' | 'neutral' }> = {
    pending: { label: 'Pendente', tone: 'info' },
    confirmed: { label: 'Confirmado', tone: 'ok' },
    received: { label: 'Recebido', tone: 'ok' },
    overdue: { label: 'Em atraso', tone: 'warn' },
    refused: { label: 'Recusado', tone: 'bad' },
    refunded: { label: 'Devolvido', tone: 'neutral' },
    chargeback: { label: 'Contestação', tone: 'bad' },
  }
  return items[status] ?? { label: titleCase(status), tone: 'neutral' as const }
}

function billingDisputeStatus(status: PlatformBillingDispute['status']) {
  const items: Record<PlatformBillingDispute['status'], { label: string; tone: 'ok' | 'warn' | 'bad' | 'info' | 'neutral' }> = {
    open: { label: 'Aberta', tone: 'bad' },
    under_review: { label: 'Em análise', tone: 'warn' },
    awaiting_reversal: { label: 'Aguarda reversão', tone: 'warn' },
    lost: { label: 'Perdida', tone: 'bad' },
    closed: { label: 'Encerrada', tone: 'neutral' },
  }
  return items[status]
}

function fiscalStatus(status: string) {
  const items: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'info' | 'neutral' }> = {
    draft: { label: 'Rascunho', tone: 'neutral' },
    review: { label: 'Em revisão', tone: 'warn' },
    issuing: { label: 'Em preparação', tone: 'info' },
    submitted: { label: 'Enviada', tone: 'info' },
    authorized: { label: 'Autorizada', tone: 'ok' },
    error: { label: 'Com pendência', tone: 'bad' },
    refund_review: { label: 'Revisar estorno', tone: 'warn' },
    cancellation_pending: { label: 'Cancelamento em análise', tone: 'warn' },
    canceled: { label: 'Cancelada', tone: 'neutral' },
    cancellation_denied: { label: 'Cancelamento negado', tone: 'bad' },
    voided: { label: 'Anulada', tone: 'neutral' },
  }
  return items[status] ?? { label: titleCase(status), tone: 'neutral' as const }
}

function walletStatus(status: string) {
  const items: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'info' | 'neutral' }> = {
    draft: { label: 'Não iniciada', tone: 'neutral' },
    creating: { label: 'Criando', tone: 'info' },
    provisioning_uncertain: { label: 'Em conferência', tone: 'warn' },
    pending_kyc: { label: 'Cadastro pendente', tone: 'warn' },
    under_review: { label: 'Em análise', tone: 'warn' },
    approved: { label: 'Aprovada', tone: 'ok' },
    refused: { label: 'Recusada', tone: 'bad' },
    blocked: { label: 'Bloqueada', tone: 'bad' },
    closed: { label: 'Encerrada', tone: 'neutral' },
  }
  return items[status] ?? { label: titleCase(status), tone: 'neutral' as const }
}

function walletPayoutStatus(status: string) {
  const items: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'info' | 'neutral' }> = {
    pending: { label: 'Na fila', tone: 'neutral' },
    processing: { label: 'Confirmando', tone: 'warn' },
    paid: { label: 'Concluído', tone: 'ok' },
    failed: { label: 'Não enviado', tone: 'bad' },
    canceled: { label: 'Cancelado', tone: 'neutral' },
  }
  return items[status] ?? { label: titleCase(status), tone: 'neutral' as const }
}

function kycStatus(status: string) {
  const items: Record<string, string> = {
    not_started: 'Não iniciado',
    pending: 'Pendente',
    under_review: 'Em análise',
    approved: 'Aprovado',
    refused: 'Recusado',
    expired: 'Vencido',
  }
  return items[status] ?? titleCase(status)
}

function adminJson(value: unknown) {
  if (!value || typeof value !== 'object' || !Object.keys(value as Record<string, unknown>).length) return '—'
  return JSON.stringify(value)
}

function PageTitle({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return (
    <header className="admin-head">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="admin-actions">{actions}</div>}
    </header>
  )
}

function QueryError({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <Notice tone="bad" action={retry ? <Button variant="secondary" size="sm" onClick={retry}>Tentar de novo</Button> : undefined}>
      {messageOf(error)}
    </Notice>
  )
}

function MoreRows({ onMore, busy }: { onMore: () => Promise<void>; busy: boolean }) {
  return <div className="admin-more"><Button variant="secondary" loading={busy} onClick={() => void onMore()}>Mostrar mais</Button></div>
}

function AdminBoot() {
  return <div className="admin-boot" role="status" aria-label="Carregando"><LogoSymbol size={42} /></div>
}

function LoginPage() {
  const location = useLocation()
  const error = new URLSearchParams(location.search).get('error')
  const returnPath = `${location.pathname === '/login' ? '/' : location.pathname}${location.search && !location.search.includes('error=') ? location.search : ''}`
  const loginUrl = `/api/admin/auth/login?return=${encodeURIComponent(returnPath)}`
  return (
    <main className="admin-auth">
      <section className="admin-auth-card">
        <div className="admin-auth-mark"><Logo height={24} /><span className="admin-eyebrow">Administração privada</span></div>
        <div>
          <h1>Operação da plataforma.</h1>
          <p>Entre com a conta GitHub que recebeu acesso. Esta área não usa a sessão das empresas.</p>
        </div>
        {error && <Notice tone="bad">Não foi possível confirmar esse acesso. Entre novamente com a conta autorizada.</Notice>}
        <a className="btn btn-primary btn-lg" href={loginUrl}><span className="btn-label">Entrar com GitHub</span></a>
      </section>
    </main>
  )
}

function InvitePage({ reload }: { reload: () => Promise<void> }) {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const valid = /^[A-Za-z0-9]{40}$/.test(token)

  const accept = async () => {
    if (!valid || busy) return
    setBusy(true)
    try {
      await adminApi(`/access/${token}/accept`, { method: 'POST', body: {} })
      await reload()
      toast('Acesso aceito.')
      navigate('/', { replace: true })
    } catch (error) {
      toast(messageOf(error), 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="admin-auth">
      <section className="admin-auth-card">
        <div className="admin-auth-mark"><Logo height={24} /><span className="admin-eyebrow">Convite nominal</span></div>
        <div>
          <h1>Confirmar acesso.</h1>
          <p>O convite é vinculado ao e-mail verificado na sua conta GitHub e pode ser aceito uma vez.</p>
        </div>
        {!valid ? <Notice tone="bad">Este link de acesso não é válido.</Notice> : <Button variant="primary" size="lg" loading={busy} onClick={() => void accept()}>Aceitar acesso</Button>}
      </section>
    </main>
  )
}

function AwaitingAccess({ pending }: { pending: boolean }) {
  return (
    <main className="admin-auth">
      <section className="admin-auth-card">
        <div className="admin-auth-mark"><Logo height={24} /><span className="admin-eyebrow">Administração privada</span></div>
        <div>
          <h1>{pending ? 'Abra o convite.' : 'Acesso indisponível.'}</h1>
          <p>{pending
            ? 'Esta conta tem um convite pendente. Abra o link nominal que você recebeu para confirmá-lo.'
            : 'O acesso desta conta à administração foi removido ou não está ativo.'}</p>
        </div>
      </section>
    </main>
  )
}

type NavItem = { to: string; label: string; icon: Icon; show?: (role: PlatformRole) => boolean }

const NAV: NavItem[] = [
  { to: '/', label: 'Visão geral', icon: I.home },
  { to: '/billing', label: 'Cobranças', icon: I.receipt },
  { to: '/wallets', label: 'Carteiras', icon: I.wallet },
  { to: '/fiscal', label: 'NFS-e', icon: I.doc },
  { to: '/reports', label: 'Relatórios', icon: I.download },
  { to: '/settings', label: 'Configuração', icon: I.gear, show: (role) => role !== 'viewer' },
  { to: '/access', label: 'Acessos', icon: I.users, show: (role) => role === 'owner' },
  { to: '/audit', label: 'Auditoria', icon: I.shield, show: (role) => role === 'owner' },
]

type AuthenticatedAdmin = { user: NonNullable<Identity['user']>; role: PlatformRole }

function AdminShell({ identity, reloadIdentity }: { identity: AuthenticatedAdmin; reloadIdentity: () => Promise<void> }) {
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  const role = identity.role
  const logout = async () => {
    try {
      await adminApi('/auth/logout', { method: 'POST', body: {} })
      setAdminCsrf(null)
      await reloadIdentity()
      navigate('/login', { replace: true })
    } catch (error) {
      toast(messageOf(error), 'bad')
    }
  }

  const items = NAV.filter((item) => !item.show || item.show(role))
  return (
    <div className="admin-shell">
      <aside className="admin-side">
        <div className="admin-brand"><Logo height={22} /><small>Administração privada</small></div>
        <nav className="admin-nav" aria-label="Navegação administrativa">
          {items.map((item) => {
            const Icon = item.icon
            return <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => isActive ? 'is-active active' : ''}><Icon duo />{item.label}</NavLink>
          })}
        </nav>
        <div className="admin-side-foot">
          <div className="admin-identity">
            <strong>{identity.user.name ?? identity.user.login}</strong>
            <span>{role === 'owner' ? 'Dona' : role === 'operator' ? 'Operadora' : 'Leitora'}</span>
          </div>
          <Button variant="ghost" size="sm" icon={<I.logout />} onClick={() => void logout()}>Sair</Button>
        </div>
      </aside>
      <div className="admin-main">
        <header className="admin-bar">
          <div className="admin-tabs">
            {items.map((item) => <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => isActive ? 'is-active' : ''}>{item.label}</NavLink>)}
          </div>
          <span className="admin-bar-meta">Dados operacionais</span>
        </header>
        <main className="admin-page" key={location.pathname}>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/billing" element={<BillingPage />} />
            <Route path="/wallets" element={<WalletsPage />} />
            <Route path="/wallets/:id" element={<WalletDetailPage role={role} />} />
            <Route path="/fiscal" element={<FiscalPage role={role} />} />
            <Route path="/reports" element={<ReportsPage role={role} />} />
            <Route path="/settings" element={role === 'viewer' ? <Forbidden /> : <SettingsPage role={role} />} />
            <Route path="/access" element={role === 'owner' ? <AccessPage /> : <Forbidden />} />
            <Route path="/audit" element={role === 'owner' ? <AuditPage /> : <Forbidden />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
      </div>
    </div>
  )
}

function OverviewPage() {
  const { data, error, loading, reload } = useAdminQuery<Overview>('/overview?days=30')
  return (
    <>
      <PageTitle title="Visão da operação" description="Cobranças da plataforma e sinais de emissão nos últimos 30 dias." actions={<Button variant="secondary" size="sm" icon={<I.refresh />} onClick={() => void reload()}>Atualizar</Button>} />
      {error && <QueryError error={error} retry={() => void reload()} />}
      {loading && !data ? <OverviewLoading /> : data && <OverviewContent overview={data} />}
    </>
  )
}

function OverviewLoading() {
  return (
    <>
      <section className="admin-stats" aria-busy="true" aria-label="Carregando">
        {Array.from({ length: 4 }, (_, index) => <div className="admin-stat" key={index}><Skeleton h={12} w="48%" /><Skeleton h={30} w="72%" /></div>)}
      </section>
      <div className="admin-grid"><Card><SkeletonRows n={4} /></Card><Card><SkeletonRows n={4} /></Card></div>
    </>
  )
}

function OverviewContent({ overview }: { overview: Overview }) {
  const invoices: Array<[string, number]> = [
    ['Em revisão', overview.invoices.review ?? 0],
    ['Enviadas', overview.invoices.submitted ?? 0],
    ['Autorizadas', overview.invoices.authorized ?? 0],
    ['Com pendência', overview.invoices.error ?? 0],
  ]
  return (
    <>
      <section className="admin-stats">
        <Stat label="Cobranças confirmadas" value={String(overview.billing.confirmed_count)} note={`${overview.billing.received_count} recebidas`} />
        <Stat label="Bruto confirmado" value={money(overview.billing.gross_amount)} note="Cobranças da plataforma" />
        <Stat label="Taxas de processamento" value={money(overview.billing.fee_amount)} note={overview.billing.estimated_fee_count ? `${overview.billing.estimated_fee_count} por estimativa` : 'Líquido informado pelo provedor'} />
        <Stat label="Líquido operacional" value={money(overview.billing.net_amount)} note={overview.billing.tax_reserve_amount === null ? 'Sem reserva de planejamento' : `Reserva de planejamento: ${money(overview.billing.tax_reserve_amount)}`} />
      </section>

      <div className="admin-grid">
        <Card title="Funil dos planos" subtitle="Fatos operacionais de billing">
          <div className="admin-list">
            <MetricRow label="Cobranças iniciadas" value={overview.billing_funnel.created} />
            <MetricRow label="Checkout aberto" value={overview.billing_funnel.checkout_opened} />
            <MetricRow label="Pagamento confirmado" value={overview.billing_funnel.payment_confirmed} />
          </div>
          <p className="admin-note">Visitas e abandono não são inferidos de webhooks financeiros. Para medir tráfego, é preciso registrar eventos próprios de página e campanha.</p>
        </Card>
        <Card title="Fila de NFS-e" subtitle={overview.settings.issue_ready ? 'Dados mínimos do perfil foram preenchidos.' : 'O perfil fiscal ainda não está completo.'}>
          <div className="admin-list">
            {invoices.map(([label, value]) => <MetricRow key={label} label={label} value={value as number} />)}
          </div>
          <p className="admin-note">Uma cobrança aprovada não significa NFS-e autorizada. O estado autorizado só vem da emissora.</p>
        </Card>
      </div>

      <div className="admin-grid">
        <Card title="Taxa e reserva" subtitle="Premissas editáveis, não apuração de imposto.">
          <div className="admin-kv">
            <div><span>Custo de processamento configurado</span><strong>{asBps(overview.settings.asaas_fee_bps)}</strong></div>
            <div><span>Reserva de planejamento</span><strong>{asBps(overview.billing.tax_reserve_bps)}</strong></div>
            <div><span>Regime registrado</span><strong>Simples Nacional</strong></div>
          </div>
        </Card>
        <Card title="Dados até" subtitle="A leitura é atualizada quando esta tela é carregada.">
          <div className="admin-kv">
            <div><span>Consulta</span><strong>{date(overview.as_of)}</strong></div>
            <div><span>Período</span><strong>{overview.period_days} dias</strong></div>
            <div><span>Perfil fiscal</span><strong>{overview.settings.fiscal_enabled ? 'Em configuração' : 'Desligado'}</strong></div>
          </div>
        </Card>
      </div>

      <Card title="Operação por conta" subtitle="Vendas reais das empresas conectadas. A capacidade fiscal é apenas informativa.">
        {overview.gateways.length ? <div className="admin-table-wrap"><table className="admin-table">
          <thead><tr><th>Conta</th><th className="r">Vendas</th><th className="r">Bruto</th><th className="r">Líquido</th><th>Rota fiscal</th></tr></thead>
          <tbody>{overview.gateways.map((gateway) => <tr key={gateway.provider}>
            <td data-label="Conta"><strong>{titleCase(gateway.provider)}</strong><small>{gateway.organizations} empresas</small></td>
            <td className="r" data-label="Vendas">{gateway.payments}</td>
            <td className="r" data-label="Bruto">{money(gateway.gross_amount)}</td>
            <td className="r" data-label="Líquido">{money(gateway.net_amount)}</td>
            <td data-label="Rota fiscal">{gateway.fiscal.label}</td>
          </tr>)}</tbody>
        </table></div> : <Empty icon={<I.wallet />} title="Ainda não há vendas reais no período." text="Quando as empresas receberem vendas reais, esta tabela mostra os totais por conta." />}
      </Card>
    </>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return <div className="admin-stat"><label>{label}</label><strong className="num">{value}</strong><small>{note}</small></div>
}

function MetricRow({ label, value }: { label: string; value: number }) {
  return <div className="admin-list-row"><span>{label}</span><strong className="num">{value.toLocaleString('pt-BR')}</strong></div>
}

function BillingPage() {
  const list = usePagedAdmin<BillingPayment>('/billing/payments')
  const disputes = useAdminQuery<ListAnswer<PlatformBillingDispute>>('/billing/disputes?limit=12')
  const [review, setReview] = useState<PlatformBillingDispute | null>(null)
  return (
    <>
      <PageTitle title="Cobranças da plataforma" description="Lançamentos operacionais do billing, sem dados de cartão ou pagador." actions={<Button variant="secondary" size="sm" icon={<I.refresh />} onClick={() => void Promise.all([list.reload(), disputes.reload()])}>Atualizar</Button>} />
      {list.error && <QueryError error={list.error} retry={() => void list.reload()} />}
      <Card flush>
        {list.loading ? <SkeletonRows n={7} /> : list.rows.length ? <div className="admin-table-wrap"><table className="admin-table">
          <thead><tr><th>Empresa e plano</th><th>Situação</th><th className="r">Bruto</th><th className="r">Taxa</th><th className="r">Líquido</th><th>Data</th></tr></thead>
          <tbody>{list.rows.map((payment) => {
            const status = paymentStatus(payment.status)
            return <tr key={payment.id}>
              <td data-label="Empresa e plano"><strong>{payment.organization?.name ?? 'Empresa removida'}</strong><small>{payment.plan ? titleCase(payment.plan) : 'Plano não identificado'} · <code>{payment.asaas_payment_id}</code></small></td>
              <td data-label="Situação"><Badge tone={status.tone} dot>{status.label}</Badge></td>
              <td className="r" data-label="Bruto">{money(payment.gross_amount)}</td>
              <td className="r" data-label="Taxa">{money(payment.fee_amount)}<small>{payment.fee_source === 'reported' ? 'informada' : 'estimada'}</small></td>
              <td className="r" data-label="Líquido">{money(payment.net_amount)}</td>
              <td data-label="Data">{payment.paid_at ? date(payment.paid_at) : payment.due_date ? date(payment.due_date, false) : date(payment.created_at)}</td>
            </tr>
          })}</tbody>
        </table></div> : <Empty icon={<I.receipt />} title="Nenhuma cobrança foi registrada." text="O razão recebe apenas cobranças relacionadas à assinatura da plataforma." />}
      </Card>
      {list.hasMore && <MoreRows onMore={list.more} busy={list.moreLoading} />}
      {disputes.error && <QueryError error={disputes.error} retry={() => void disputes.reload()} />}
      <Card title="Contestações do billing" subtitle="Rascunhos de revisão interna. Nenhuma defesa é enviada automaticamente.">
        {disputes.loading && !disputes.data ? <SkeletonRows n={3} />
          : disputes.data?.data.length ? <div className="admin-list">
            {disputes.data.data.map((dispute) => {
              const status = billingDisputeStatus(dispute.status)
              const source = dispute.draft?.source === 'ai'
                ? 'IA'
                : dispute.draft?.source === 'template'
                  ? 'modelo determinístico'
                  : ['awaiting_reversal', 'lost', 'closed'].includes(dispute.status)
                    ? 'sem rascunho necessário'
                    : 'rascunho pendente'
              return <div className="admin-list-row admin-dispute-row" key={dispute.id}>
                <span>
                  <strong>{dispute.organization?.name ?? 'Empresa removida'} · {money(dispute.amount)}</strong>
                  <small>{dispute.plan ? titleCase(dispute.plan) : 'Plano não identificado'} · <code>{dispute.asaas_payment_id}</code>{dispute.reason ? ` · ${dispute.reason}` : ''}</small>
                  {dispute.draft?.text && <small className="admin-draft">{dispute.draft.text}</small>}
                </span>
                <span className="admin-value admin-dispute-actions">
                  <Badge tone={status.tone} dot>{status.label}</Badge>
                  <small>{source}</small>
                  {dispute.draft?.text && <Button variant="secondary" size="sm" onClick={() => setReview(dispute)}>Ver rascunho</Button>}
                </span>
              </div>
            })}
          </div> : <Empty icon={<I.shield />} title="Nenhuma contestação registrada." text="Quando a Asaas informar uma contestação de assinatura, ela aparece aqui para revisão." />}
      </Card>
      {review?.draft?.text && <Dialog
        open
        onClose={() => setReview(null)}
        title="Rascunho da contestação"
        description={`${review.organization?.name ?? 'Empresa removida'} · ${money(review.amount)}`}
        size="lg"
        footer={<Button variant="secondary" onClick={() => setReview(null)}>Fechar</Button>}
      >
        <Notice tone="warn">Este texto é só uma revisão interna. A Sarah não envia defesa ao Asaas por esta tela.</Notice>
        <Field label="Rascunho para revisar">
          <Textarea value={review.draft.text} readOnly rows={10} aria-label="Rascunho da contestação" />
        </Field>
        <div className="admin-copy"><Copy text={review.draft.text} label="Copiar rascunho" /></div>
      </Dialog>}
    </>
  )
}

type WalletListFilter = '' | 'under_review' | 'blocked' | 'provisioning_uncertain'

const WALLET_FILTERS: Array<{ value: WalletListFilter; label: string }> = [
  { value: '', label: 'Todas' },
  { value: 'under_review', label: 'Em análise' },
  { value: 'blocked', label: 'Bloqueadas' },
  { value: 'provisioning_uncertain', label: 'Em conferência' },
]

function WalletsPage() {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<WalletListFilter>('')
  const [applied, setApplied] = useState({ q: '', status: '' as WalletListFilter })
  const params = new URLSearchParams({ limit: '100' })
  if (applied.q) params.set('q', applied.q)
  if (applied.status) params.set('status', applied.status)
  const wallets = useAdminQuery<{ data: AdminWallet[] }>(`/wallets?${params.toString()}`)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setApplied({ q: search.trim(), status: filter })
  }
  const chooseFilter = (status: WalletListFilter) => {
    setFilter(status)
    setApplied({ q: search.trim(), status })
  }

  return (
    <>
      <PageTitle
        title="Carteiras"
        description="Aberturas BaaS, aprovação cadastral e bloqueios operacionais. Esta área não mostra chaves, dados cadastrais completos ou payloads recebidos."
        actions={<Button variant="secondary" size="sm" icon={<I.refresh />} onClick={() => void wallets.reload()}>Atualizar</Button>}
      />
      <form className="admin-wallet-filters" onSubmit={submit}>
        <Field label="Buscar por empresa, titular, documento mascarado ou ID">
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Ex.: Loja da Maria" />
        </Field>
        <div className="admin-wallet-filter-actions">
          <Segmented value={filter} onChange={chooseFilter} options={WALLET_FILTERS} size="sm" />
          <Button variant="secondary" icon={<I.search />}>Buscar</Button>
        </div>
      </form>
      {wallets.error && <QueryError error={wallets.error} retry={() => void wallets.reload()} />}
      <Card flush>
        {wallets.loading && !wallets.data ? <SkeletonRows n={7} />
          : wallets.data?.data.length ? <div className="admin-table-wrap admin-wallet-list-table-wrap"><table className="admin-table admin-wallet-table">
            <thead><tr><th>Empresa e titular</th><th>Situação</th><th>Modo</th><th>Recebimento</th><th className="r">Disponível</th><th>Atualização</th></tr></thead>
            <tbody>{wallets.data.data.map((wallet) => {
              const status = walletStatus(wallet.status)
              return <tr key={wallet.id}>
                <td data-label="Empresa">
                  <NavLink className="admin-row-link" to={`/wallets/${wallet.id}`}><strong>{wallet.organization.name}</strong><small>{wallet.display_name} · {wallet.document_hint}<br /><code>{wallet.id}</code></small></NavLink>
                </td>
                <td data-label="Situação"><span className="admin-cell-stack"><Badge tone={status.tone} dot>{status.label}</Badge><small>Cadastro: {kycStatus(wallet.kyc_status)}</small></span></td>
                <td data-label="Modo">{wallet.mode === 'live' ? 'Real' : 'Teste'}</td>
                <td data-label="Recebimento"><Badge tone={wallet.route_enabled ? 'ok' : 'neutral'}>{wallet.route_enabled ? 'Ligado' : 'Desligado'}</Badge></td>
                <td className="r" data-label="Disponível">{money(wallet.available_balance)}</td>
                <td data-label="Atualização">{date(wallet.updated_at)}</td>
              </tr>
            })}</tbody>
          </table></div> : <Empty icon={<I.wallet />} title="Nenhuma Carteira encontrada." text={applied.q || applied.status ? 'Tente outro filtro.' : 'As Carteiras abertas pelas empresas aparecem aqui.'} />}
      </Card>
    </>
  )
}

function WalletDetailPage({ role }: { role: PlatformRole }) {
  const { id } = useParams()
  const query = useAdminQuery<AdminWalletDetail>(id ? `/wallets/${encodeURIComponent(id)}` : null)
  const toast = useToast()
  const confirm = useConfirm()
  const [syncing, setSyncing] = useState(false)
  const [suspendOpen, setSuspendOpen] = useState(false)
  const [suspendReason, setSuspendReason] = useState('')
  const [suspending, setSuspending] = useState(false)
  const [reinstating, setReinstating] = useState(false)
  const detail = query.data
  const wallet = detail?.wallet
  const canOperate = role === 'owner' || role === 'operator'
  const canReinstate = role === 'owner' && wallet?.status === 'blocked' && wallet.blocked_reason?.startsWith('PLATFORM_REVIEW:')

  const sync = async () => {
    if (!id || !canOperate) return
    setSyncing(true)
    try {
      await adminApi(`/wallets/${encodeURIComponent(id)}/sync`, { method: 'POST', body: {} })
      await query.reload()
      toast('Situação da Carteira atualizada.')
    } catch (error) {
      toast(messageOf(error), 'bad')
    } finally {
      setSyncing(false)
    }
  }

  const suspend = async () => {
    if (!id || !canOperate || suspendReason.trim().length < 5) return
    setSuspending(true)
    try {
      await adminApi(`/wallets/${encodeURIComponent(id)}/suspend`, { method: 'POST', body: { reason: suspendReason.trim() } })
      setSuspendOpen(false)
      setSuspendReason('')
      await query.reload()
      toast('Carteira suspensa para revisão.')
    } catch (error) {
      toast(messageOf(error), 'bad')
    } finally {
      setSuspending(false)
    }
  }

  const reinstate = async () => {
    if (!id || !canReinstate || !(await confirm({
      title: 'Remover a suspensão administrativa?',
      text: 'A rota continua desligada. A Carteira volta para análise e a situação será consultada na instituição.',
      confirm: 'Remover suspensão',
      danger: true,
    }))) return
    setReinstating(true)
    try {
      await adminApi(`/wallets/${encodeURIComponent(id)}/reinstate`, { method: 'POST', body: {} })
      await query.reload()
      toast('Suspensão administrativa removida.')
    } catch (error) {
      toast(messageOf(error), 'bad')
    } finally {
      setReinstating(false)
    }
  }

  if (!id) return <NotFound />
  if (query.loading && !query.data) {
    return <><PageTitle title="Carteira" description="Carregando operação." /><section className="admin-stats" aria-busy="true">{Array.from({ length: 4 }, (_, index) => <div className="admin-stat" key={index}><Skeleton h={12} w="48%" /><Skeleton h={30} w="72%" /></div>)}</section><div className="admin-grid"><Card><SkeletonRows n={4} /></Card><Card><SkeletonRows n={4} /></Card></div></>
  }
  if (query.error && !query.data) return <><PageTitle title="Carteira" description="Não foi possível carregar esta operação." /><QueryError error={query.error} retry={() => void query.reload()} /></>
  if (!wallet || !detail) return <NotFound />

  const status = walletStatus(wallet.status)
  const platformBlock = wallet.blocked_reason?.startsWith('PLATFORM_REVIEW:')
  const canSuspend = canOperate && wallet.status !== 'closed' && !wallet.blocked_at && wallet.status !== 'blocked'
  return (
    <>
      <PageTitle
        title={wallet.display_name}
        description={`${wallet.organization.name} · ${wallet.mode === 'live' ? 'modo real' : 'modo de teste'} · ${wallet.document_hint}`}
        actions={<>
          {canOperate && <Button variant="secondary" size="sm" icon={<I.refresh />} loading={syncing} onClick={() => void sync()}>Conferir situação</Button>}
          {canReinstate && <Button variant="secondary" size="sm" loading={reinstating} onClick={() => void reinstate()}>Remover suspensão</Button>}
          {canSuspend && <Button variant="danger" size="sm" onClick={() => setSuspendOpen(true)}>Suspender</Button>}
        </>}
      />
      <NavLink to="/wallets" className="link admin-back">Voltar para Carteiras</NavLink>
      {query.error && <QueryError error={query.error} retry={() => void query.reload()} />}
      {wallet.status === 'provisioning_uncertain' && <Notice tone="warn">A abertura não foi confirmada. Não inicie outra tentativa: confira a conta na instituição antes de qualquer ação.</Notice>}
      {wallet.status === 'blocked' && <Notice tone="bad">{platformBlock ? 'Esta Carteira está suspensa pela operação. Recebimentos e saques estão desligados.' : 'Esta Carteira tem um bloqueio que não pode ser removido por esta tela.'}</Notice>}

      <section className="admin-stats" aria-label="Resumo da Carteira">
        <Stat label="Situação" value={status.label} note={`Cadastro ${kycStatus(wallet.kyc_status).toLowerCase()}`} />
        <Stat label="Disponível" value={money(wallet.balance.available)} note={wallet.balance.checked_at ? `Consultado ${date(wallet.balance.checked_at)}` : 'Sem consulta de saldo'} />
        <Stat label="Retido" value={money(wallet.balance.held)} note={wallet.balance.held ? 'Aguarda liberação' : 'Sem retenção registrada'} />
        <Stat label="Bloqueado" value={money(wallet.balance.blocked)} note={wallet.blocked_at ? `Desde ${date(wallet.blocked_at)}` : 'Sem bloqueio informado'} />
      </section>

      <div className="admin-grid">
        <Card title="Recebimento pela Carteira" subtitle="Rota interna, separada das conexões de cada empresa.">
          <div className="admin-kv">
            <div><span>Rota</span><strong>{wallet.routing?.enabled ? 'Ligada' : 'Desligada'}</strong></div>
            <div><span>Formas</span><strong>{wallet.routing?.methods.length ? wallet.routing.methods.map(titleCase).join(', ') : '—'}</strong></div>
            <div><span>Prioridade</span><strong>{wallet.routing?.priority ?? '—'}</strong></div>
          </div>
        </Card>
        <Card title="Bloqueio e revisão" subtitle="Uma suspensão da operação não apaga o histórico financeiro.">
          <div className="admin-kv">
            <div><span>Motivo</span><strong>{wallet.blocked_reason ?? 'Sem bloqueio'}</strong></div>
            <div><span>Criada em</span><strong>{date(wallet.created_at)}</strong></div>
            <div><span>Última atualização</span><strong>{date(wallet.updated_at)}</strong></div>
          </div>
        </Card>
      </div>

      <Card title="Eventos de cadastro" subtitle="Estados enviados ou consultados; os documentos não ficam expostos aqui.">
        {detail.kyc_events.length ? <div className="admin-list">{detail.kyc_events.map((event, index) => <div className="admin-list-row" key={`${event.created_at}:${index}`}>
          <span><strong>{kycStatus(event.status)}</strong><small>{event.source === 'provider' ? 'Instituição' : 'Cadastro da empresa'} · {adminJson(event.detail)}</small></span>
          <span className="admin-muted">{date(event.created_at)}</span>
        </div>)}</div> : <Empty icon={<I.doc />} title="Nenhum evento cadastral." />}
      </Card>

      <div className="admin-grid">
        <Card title="Retenções" subtitle="Bloqueios e liberações são lançamentos separados.">
          {detail.holds.length ? <div className="admin-list">{detail.holds.map((hold) => <div className="admin-list-row" key={hold.id}>
            <span><strong>{hold.action === 'blocked' ? 'Saldo retido' : 'Saldo liberado'}</strong><small>{hold.reason}{hold.provider_payment_id ? ` · ${hold.provider_payment_id}` : ''}</small></span>
            <span className="admin-value"><strong>{money(hold.amount)}</strong><small>{date(hold.occurred_at)}</small></span>
          </div>)}</div> : <Empty icon={<I.shield />} title="Nenhuma retenção registrada." />}
        </Card>
        <Card title="MED e proteção" subtitle="Rascunhos não são enviados automaticamente.">
          {detail.disputes.length ? <div className="admin-list">{detail.disputes.map((dispute) => <div className="admin-list-row" key={dispute.id}>
            <span><strong>{dispute.status === 'open' ? 'MED em análise' : titleCase(dispute.status)}</strong><small>{dispute.reason ?? 'Motivo não informado'}</small></span>
            <span className="admin-value"><strong>{money(dispute.amount)}</strong><small>{date(dispute.created_at)}</small></span>
          </div>)}</div> : <Empty icon={<I.alert />} title="Nenhuma MED registrada." />}
        </Card>
      </div>

      <Card title="Movimentações" subtitle="Histórico imutável de recebimentos, devoluções, saques e ajustes." flush>
        {detail.movements.length ? <div className="admin-table-wrap admin-wallet-detail-table-wrap"><table className="admin-table admin-wallet-detail-table">
          <thead><tr><th>Movimento</th><th className="r">Valor</th><th>Referência</th><th>Quando</th></tr></thead>
          <tbody>{detail.movements.map((movement) => <tr key={movement.id}>
            <td data-label="Movimento"><strong>{titleCase(movement.kind)}</strong></td>
            <td className="r" data-label="Valor">{money(movement.amount)}</td>
            <td data-label="Referência"><code>{movement.provider_payment_id ?? '—'}</code></td>
            <td data-label="Quando">{date(movement.occurred_at)}</td>
          </tr>)}</tbody>
        </table></div> : <Empty icon={<I.receipt />} title="Nenhuma movimentação registrada." />}
      </Card>

      <Card title="Saques" subtitle="Uma criação sem confirmação fica em conferência e não é repetida automaticamente." flush>
        {detail.payouts.length ? <div className="admin-table-wrap admin-wallet-detail-table-wrap"><table className="admin-table admin-wallet-detail-table">
          <thead><tr><th>Situação</th><th className="r">Valor</th><th>Destino</th><th>Detalhe</th><th>Quando</th></tr></thead>
          <tbody>{detail.payouts.map((payout) => {
            const payoutState = payout.uncertain ? { label: 'Confirmando', tone: 'warn' as const } : walletPayoutStatus(payout.status)
            return <tr key={payout.id}>
              <td data-label="Situação"><Badge tone={payoutState.tone} dot>{payoutState.label}</Badge></td>
              <td className="r" data-label="Valor">{money(payout.amount)}{payout.fee !== null && <small>Taxa {money(payout.fee)}</small>}</td>
              <td data-label="Destino">{payout.destination.label ?? 'Chave Pix salva'}<small>{payout.destination.key ?? '—'}</small></td>
              <td data-label="Detalhe">{payout.failure_reason ?? '—'}</td>
              <td data-label="Quando">{date(payout.created_at)}</td>
            </tr>
          })}</tbody>
        </table></div> : <Empty icon={<I.wallet />} title="Nenhum saque registrado." />}
      </Card>

      <Card title="Auditoria da Carteira" subtitle="Ações registradas sem credenciais, documentos completos ou payloads de webhook." flush>
        {detail.audit.length ? <div className="admin-table-wrap admin-wallet-detail-table-wrap"><table className="admin-table admin-wallet-detail-table">
          <thead><tr><th>Quando</th><th>Ação</th><th>Quem</th><th>Detalhes</th></tr></thead>
          <tbody>{detail.audit.map((entry, index) => <tr key={`${entry.created_at}:${entry.action}:${index}`}>
            <td data-label="Quando">{date(entry.created_at)}</td>
            <td data-label="Ação"><code>{entry.action}</code></td>
            <td data-label="Quem">{entry.actor ?? 'Sistema'}</td>
            <td data-label="Detalhes"><code>{adminJson(entry.detail)}</code></td>
          </tr>)}</tbody>
        </table></div> : <Empty icon={<I.shield />} title="Nenhuma ação registrada." />}
      </Card>

      <Dialog
        open={suspendOpen}
        onClose={() => { if (!suspending) setSuspendOpen(false) }}
        title="Suspender Carteira"
        description="Isso bloqueia recebimentos e saques e desliga a rota privada. O histórico continua preservado."
        size="sm"
        footer={<><Button variant="ghost" disabled={suspending} onClick={() => setSuspendOpen(false)}>Cancelar</Button><Button variant="danger" loading={suspending} disabled={suspendReason.trim().length < 5} onClick={() => void suspend()}>Suspender Carteira</Button></>}
      >
        <Field label="Motivo da revisão" hint={`${suspendReason.trim().length}/300 · mínimo 5 caracteres.`}>
          <Textarea aria-label="Motivo da revisão" value={suspendReason} maxLength={300} rows={5} autoFocus onChange={(event) => setSuspendReason(event.target.value)} placeholder="Explique o que a operação precisa revisar." />
        </Field>
      </Dialog>
    </>
  )
}

function FiscalPage({ role }: { role: PlatformRole }) {
  const capabilities = useAdminQuery<{ reviewed_on: string; data: FiscalCapability[] }>('/fiscal/capabilities')
  const invoices = usePagedAdmin<FiscalInvoice>(role === 'viewer' ? null : '/fiscal/invoices')
  return (
    <>
      <PageTitle title="NFS-e em revisão" description="Documento fiscal, pagamento e declaração tributária são trilhas diferentes." actions={role !== 'viewer' ? <NavLink to="/settings" className="btn btn-secondary btn-sm"><span className="btn-label">Ver configuração</span></NavLink> : undefined} />
      <Notice tone="warn">Não há emissão automática nesta área. Uma cobrança confirmada pode criar uma fila de revisão, mas só a resposta da emissora confirma uma NFS-e autorizada.</Notice>
      {role !== 'viewer' && <>
        {invoices.error && <QueryError error={invoices.error} retry={() => void invoices.reload()} />}
        <Card title="Fila da plataforma" subtitle="Registros criados a partir das cobranças da plataforma.">
          {invoices.loading ? <SkeletonRows n={5} /> : invoices.rows.length ? <div className="admin-table-wrap"><table className="admin-table">
            <thead><tr><th>Empresa</th><th>Situação</th><th className="r">Valor</th><th>Documento</th><th>Atualização</th></tr></thead>
            <tbody>{invoices.rows.map((invoice) => {
              const status = fiscalStatus(invoice.status)
              return <tr key={invoice.id}>
                <td data-label="Empresa"><strong>{invoice.organization?.name ?? 'Empresa removida'}</strong><small><code>{invoice.payment?.id ?? invoice.billing_payment_id ?? invoice.id}</code></small></td>
                <td data-label="Situação"><Badge tone={status.tone} dot>{status.label}</Badge>{invoice.refund_review_required && <small className="admin-danger-row">Revisar estorno ou contestação</small>}</td>
                <td className="r" data-label="Valor">{money(invoice.amount)}</td>
                <td data-label="Documento">{invoice.provider_number ? <>{invoice.document_url ? <a className="link" href={invoice.document_url} target="_blank" rel="noreferrer">Nº {invoice.provider_number}</a> : `Nº ${invoice.provider_number}`}</> : <span className="admin-muted">Sem número</span>}<small>{invoice.last_error ?? invoice.description}</small></td>
                <td data-label="Atualização">{date(invoice.authorized_at ?? invoice.submitted_at ?? invoice.created_at)}</td>
              </tr>
            })}</tbody>
          </table></div> : <Empty icon={<I.doc />} title="A fila está vazia." text="Cobranças confirmadas podem aparecer em revisão quando o perfil fiscal estiver configurado." />}
        </Card>
        {invoices.hasMore && <MoreRows onMore={invoices.more} busy={invoices.moreLoading} />}
      </>}

      {capabilities.error && <QueryError error={capabilities.error} retry={() => void capabilities.reload()} />}
      <Card title="Caminhos fiscais das contas" subtitle={capabilities.data ? `Revisado em ${date(capabilities.data.reviewed_on, false)}` : 'Capacidades documentadas por conta.'}>
        {capabilities.loading ? <SkeletonRows n={6} /> : capabilities.data && <div className="admin-table-wrap"><table className="admin-table">
          <thead><tr><th>Conta</th><th>Caminho</th><th>Como conciliar</th></tr></thead>
          <tbody>{capabilities.data.data.map((capability) => <tr key={capability.provider}>
            <td data-label="Conta"><strong>{titleCase(capability.provider)}</strong></td>
            <td data-label="Caminho"><strong>{capability.label}</strong><small>{capability.detail}</small></td>
            <td data-label="Como conciliar">{capability.source ? <a className="link" href={capability.source} target="_blank" rel="noreferrer">Fonte consultada</a> : <span className="admin-muted">Sem emissão fiscal</span>}<small>{capability.reconciliation}</small></td>
          </tr>)}</tbody>
        </table></div>}
      </Card>
    </>
  )
}

function ReportsPage({ role }: { role: PlatformRole }) {
  const toast = useToast()
  const [from, setFrom] = useState(() => monthStart())
  const [to, setTo] = useState(() => tomorrow())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const allowed = role === 'owner' || role === 'operator'

  const download = async (event: FormEvent) => {
    event.preventDefault()
    if (!allowed || busy) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from >= to) {
      setError('Informe um período válido, com a data final posterior à inicial.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await adminDownload('/reports/operational-export', { from, to }, `sarah-operacional-${from}-${to}.csv`)
      toast('Relatório baixado. A exportação foi registrada na auditoria.')
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageTitle title="Relatório operacional" description="Dados para conciliação. Não substitui declaração, PGDAS-D, DAS, escrituração ou NFS-e." />
      <div className="admin-grid">
        <Card title="Exportar CSV" subtitle="Valores em centavos, com período e estado operacional.">
          <form className="admin-form" onSubmit={download}>
            <div className="admin-form-grid">
              <Field label="Início"><Input value={from} onChange={(event) => setFrom(event.target.value)} inputMode="numeric" placeholder="AAAA-MM-DD" aria-label="Data inicial" disabled={!allowed} /></Field>
              <Field label="Fim exclusivo"><Input value={to} onChange={(event) => setTo(event.target.value)} inputMode="numeric" placeholder="AAAA-MM-DD" aria-label="Data final" disabled={!allowed} /></Field>
            </div>
            {error && <span className="field-msg is-error" role="alert">{error}</span>}
            <p className="admin-note">O período usa UTC e aceita até 366 dias. “Fim exclusivo” evita repetir a última data ao exportar períodos consecutivos.</p>
            <div className="admin-form-foot"><Button variant="primary" loading={busy} disabled={!allowed} icon={<I.download />}>Baixar CSV</Button></div>
          </form>
        </Card>
        <Card title="O que entra" subtitle="Somente billing da plataforma">
          <div className="admin-kv">
            <div><span>Identificadores</span><strong>cobrança e assinatura</strong></div>
            <div><span>Valores</span><strong>bruto, taxa e líquido</strong></div>
            <div><span>Situação fiscal</span><strong>referência, se houver</strong></div>
            <div><span>Dados pessoais</span><strong>não incluídos</strong></div>
          </div>
        </Card>
      </div>
      {!allowed && <Notice tone="info">Seu acesso permite consultar os dados, mas não gerar exportações.</Notice>}
      <Notice tone="info">A data de pagamento é um fato operacional. Ela não determina competência, receita tributável, imposto ou declaração.</Notice>
    </>
  )
}

function SettingsPage({ role }: { role: PlatformRole }) {
  const query = useAdminQuery<FinanceSettings>('/settings')
  const toast = useToast()
  const [form, setForm] = useState<FinanceSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const canEdit = role === 'owner'

  useEffect(() => { if (query.data) setForm(query.data) }, [query.data])

  const set = <K extends keyof FinanceSettings>(key: K, value: FinanceSettings[K]) => setForm((current) => current ? { ...current, [key]: value } : current)
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!canEdit || !form || busy) return
    setBusy(true)
    try {
      const updated = await adminApi<FinanceSettings>('/settings', {
        method: 'PATCH',
        body: {
          asaas_fee_bps: form.asaas_fee_bps,
          tax_reserve_bps: form.tax_reserve_bps,
          fiscal_enabled: form.fiscal_enabled,
          legal_name: form.legal_name,
          legal_document: form.legal_document,
          municipal_service_id: form.municipal_service_id,
          municipal_service_code: form.municipal_service_code,
          municipal_service_name: form.municipal_service_name,
          fiscal_description: form.fiscal_description,
        },
      })
      setForm(updated)
      toast('Configuração salva.')
    } catch (error) {
      toast(messageOf(error), 'bad')
    } finally {
      setBusy(false)
    }
  }

  if (query.error) return <><PageTitle title="Configuração fiscal" description="Parâmetros da operação própria da plataforma." /><QueryError error={query.error} retry={() => void query.reload()} /></>
  if (!form) return <><PageTitle title="Configuração fiscal" description="Parâmetros da operação própria da plataforma." /><div className="admin-grid"><Card><SkeletonRows n={6} /></Card><Card><SkeletonRows n={5} /></Card></div></>

  return (
    <>
      <PageTitle title="Configuração fiscal" description="Dados mínimos da emissora própria. Não ativa emissão nem preenche regras tributárias." />
      {!canEdit && <Notice tone="info">Você pode consultar esta configuração. Apenas a dona pode alterá-la.</Notice>}
      <form className="admin-form" onSubmit={save}>
        <div className="admin-grid">
          <Card title="Premissas operacionais" subtitle="A taxa é um cenário de planejamento; o líquido informado pelo provedor continua prevalecendo.">
            <div className="admin-form">
              <Field label="Custo de processamento (%)" hint="A configuração inicial é 1,99%. Não representa uma tarifa contratada.">
                <Input value={(form.asaas_fee_bps / 100).toFixed(2).replace('.', ',')} onChange={(event) => set('asaas_fee_bps', Math.max(0, Math.min(10_000, Math.round(Number(event.target.value.replace(',', '.')) * 100) || 0)))} inputMode="decimal" disabled={!canEdit} />
              </Field>
              <Field label="Reserva de planejamento (%)" hint="Opcional. Não calcula imposto, DAS ou PGDAS-D.">
                <Input value={form.tax_reserve_bps === null ? '' : (form.tax_reserve_bps / 100).toFixed(2).replace('.', ',')} onChange={(event) => {
                  const raw = event.target.value.trim()
                  set('tax_reserve_bps', raw ? Math.max(0, Math.min(10_000, Math.round(Number(raw.replace(',', '.')) * 100) || 0)) : null)
                }} inputMode="decimal" placeholder="Ex.: 6,00" disabled={!canEdit} />
              </Field>
              <div className="admin-switch">
                <Switch checked={form.fiscal_enabled} onChange={(value) => set('fiscal_enabled', value)} label="Ativar perfil fiscal" disabled={!canEdit} />
                <div><strong>Manter perfil fiscal em revisão</strong><small>Registrar os dados mínimos não envia nenhuma NFS-e. A habilitação externa, o emitente e os parâmetros precisam ser validados antes de qualquer emissão.</small></div>
              </div>
            </div>
          </Card>
          <Card title="Estado do perfil" subtitle="Checagem de preenchimento, não confirmação de habilitação.">
            <div className="admin-kv">
              <div><span>Regime</span><strong>Simples Nacional</strong></div>
              <div><span>Dados mínimos</span><strong>{form.issue_ready ? 'Preenchidos' : 'Pendentes'}</strong></div>
              <div><span>Emissão automática</span><strong>Nunca</strong></div>
              <div><span>Atualizado</span><strong>{date(form.updated_at)}</strong></div>
            </div>
          </Card>
        </div>

        <Card title="Emitente e serviço" subtitle="Confirme estas informações com o emitente e sua contabilidade; não infira pelo pagamento.">
          <div className="admin-form">
            <div className="admin-form-grid">
              <Field label="Razão social"><Input value={form.legal_name ?? ''} onChange={(event) => set('legal_name', event.target.value || null)} disabled={!canEdit} /></Field>
              <Field label="CNPJ do emitente"><Input value={form.legal_document ?? ''} onChange={(event) => set('legal_document', event.target.value || null)} inputMode="numeric" disabled={!canEdit} /></Field>
              <Field label="Identificador municipal do serviço" optional><Input value={form.municipal_service_id ?? ''} onChange={(event) => set('municipal_service_id', event.target.value || null)} disabled={!canEdit} /></Field>
              <Field label="Código municipal do serviço" optional><Input value={form.municipal_service_code ?? ''} onChange={(event) => set('municipal_service_code', event.target.value || null)} disabled={!canEdit} /></Field>
              <Field label="Nome do serviço" optional><Input value={form.municipal_service_name ?? ''} onChange={(event) => set('municipal_service_name', event.target.value || null)} disabled={!canEdit} /></Field>
            </div>
            <Field label="Descrição padrão"><Textarea value={form.fiscal_description ?? ''} onChange={(event) => set('fiscal_description', event.target.value || null)} placeholder="Descreva o serviço prestado pela plataforma." disabled={!canEdit} rows={4} /></Field>
          </div>
        </Card>
        {canEdit && <div className="admin-form-foot"><Button variant="primary" loading={busy} icon={<I.check />}>Salvar configuração</Button></div>}
      </form>
    </>
  )
}

function AccessPage() {
  const query = useAdminQuery<Access>('/access')
  const toast = useToast()
  const confirm = useConfirm()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Exclude<PlatformRole, 'owner'>>('viewer')
  const [days, setDays] = useState(7)
  const [busy, setBusy] = useState(false)
  const [invite, setInvite] = useState<{ email: string; url: string; expires_at: string } | null>(null)

  const invitePerson = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const result = await adminApi<{ email: string; url: string; expires_at: string }>('/access/invites', { method: 'POST', body: { email, role, expires_in_days: days } })
      setInvite(result)
      setEmail('')
      await query.reload()
      toast('Convite criado. Copie o link antes de sair desta tela.')
    } catch (error) {
      toast(messageOf(error), 'bad')
    } finally {
      setBusy(false)
    }
  }

  const revokeInvite = async (id: string) => {
    if (!(await confirm({ title: 'Revogar este convite?', text: 'O link deixa de funcionar imediatamente.', confirm: 'Revogar convite', danger: true }))) return
    try {
      await adminApi(`/access/invites/${id}`, { method: 'DELETE', body: {} })
      await query.reload()
      toast('Convite revogado.')
    } catch (error) {
      toast(messageOf(error), 'bad')
    }
  }

  const revokeAccess = async (userId: string, name: string) => {
    if (!(await confirm({ title: `Revogar acesso de ${name}?`, text: 'As sessões administrativas dessa pessoa serão encerradas.', confirm: 'Revogar acesso', danger: true }))) return
    try {
      await adminApi(`/access/${userId}`, { method: 'DELETE', body: {} })
      await query.reload()
      toast('Acesso revogado.')
    } catch (error) {
      toast(messageOf(error), 'bad')
    }
  }

  return (
    <>
      <PageTitle title="Acessos administrativos" description="Convites nominais, curtos e vinculados ao e-mail verificado no GitHub." />
      {query.error && <QueryError error={query.error} retry={() => void query.reload()} />}
      <div className="admin-grid">
        <Card title="Convidar pessoa" subtitle="Escolha o menor acesso necessário.">
          <form className="admin-form" onSubmit={invitePerson}>
            <Field label="E-mail verificado no GitHub"><Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nome@empresa.com" required /></Field>
            <Field label="Acesso"><Segmented value={role} onChange={setRole} options={[{ value: 'viewer', label: 'Leitura' }, { value: 'operator', label: 'Operação' }]} /></Field>
            <Field label="Validade"><Segmented value={days} onChange={setDays} options={[{ value: 7, label: '7 dias' }, { value: 14, label: '14 dias' }, { value: 30, label: '30 dias' }]} /></Field>
            <p className="admin-note">Leitura consulta cobranças e relatórios. Operação também revisa a fila fiscal, mas não muda configuração ou acesso.</p>
            <div className="admin-form-foot"><Button variant="primary" loading={busy} icon={<I.plus />}>Criar convite</Button></div>
          </form>
          {invite && <div className="admin-invite-created">
            <Notice tone="warn">Este link aparece somente agora. Compartilhe por um canal seguro e não o envie em grupos.</Notice>
            <div className="admin-copy"><Copy text={invite.url} label={invite.url} /></div>
            <p className="admin-note">Para {invite.email}, até {date(invite.expires_at)}.</p>
          </div>}
        </Card>
        <Card title="Pessoas com acesso" subtitle="Revogar encerra as sessões administrativas ativas.">
          {query.loading ? <SkeletonRows n={4} /> : query.data?.admins.length ? <div className="admin-list">
            {query.data.admins.map((admin) => <div className="admin-list-row" key={admin.user_id}>
              <span><strong>{admin.name ?? admin.login}</strong><small>{admin.email ?? `@${admin.login}`} · {admin.role === 'owner' ? 'Dona' : admin.role === 'operator' ? 'Operação' : 'Leitura'}</small></span>
              {admin.role === 'owner' ? <span className="admin-muted">Protegida</span> : <Button variant="danger" size="sm" onClick={() => void revokeAccess(admin.user_id, admin.name ?? admin.login)}>Revogar</Button>}
            </div>)}
          </div> : <Empty icon={<I.users />} title="Não há pessoas ativas." />}
        </Card>
      </div>
      <Card title="Convites pendentes" subtitle="Criar outro convite para o mesmo e-mail invalida o anterior.">
        {query.loading ? <SkeletonRows n={3} /> : query.data?.invites.length ? <div className="admin-list">
          {query.data.invites.map((item) => <div className="admin-list-row" key={item.id}>
            <span><strong>{item.email}</strong><small>{item.role === 'operator' ? 'Operação' : 'Leitura'} · expira {date(item.expires_at)}</small></span>
            <Button variant="danger" size="sm" onClick={() => void revokeInvite(item.id)}>Revogar</Button>
          </div>)}
        </div> : <Empty icon={<I.link />} title="Nenhum convite pendente." text="Convites aceitos ou vencidos não aparecem aqui." />}
      </Card>
    </>
  )
}

function AuditPage() {
  const list = usePagedAdmin<Audit>('/audit', 40)
  return (
    <>
      <PageTitle title="Auditoria" description="Ações administrativas registradas sem segredos, dados de cartão ou payloads de pagadores." actions={<Button variant="secondary" size="sm" icon={<I.refresh />} onClick={() => void list.reload()}>Atualizar</Button>} />
      {list.error && <QueryError error={list.error} retry={() => void list.reload()} />}
      <Card flush>
        {list.loading ? <SkeletonRows n={7} /> : list.rows.length ? <div className="admin-table-wrap"><table className="admin-table">
          <thead><tr><th>Quando</th><th>Ação</th><th>Quem</th><th>Alvo</th><th>Detalhes</th></tr></thead>
          <tbody>{list.rows.map((entry) => <tr key={entry.id}>
            <td data-label="Quando">{date(entry.created_at)}</td>
            <td data-label="Ação"><code>{entry.action}</code></td>
            <td data-label="Quem">{entry.actor_name ?? entry.actor_login ?? 'Sistema'}</td>
            <td data-label="Alvo"><small>{entry.target_type ?? '—'}</small><code>{entry.target_id ?? '—'}</code></td>
            <td data-label="Detalhes"><code>{Object.keys(entry.detail).length ? JSON.stringify(entry.detail) : '—'}</code></td>
          </tr>)}</tbody>
        </table></div> : <Empty icon={<I.shield />} title="Ainda não há eventos para mostrar." />}
      </Card>
      {list.hasMore && <MoreRows onMore={list.more} busy={list.moreLoading} />}
    </>
  )
}

function Forbidden() {
  return <><PageTitle title="Acesso limitado" description="Seu papel não permite abrir esta área." /><Notice tone="info">Peça à dona da plataforma o acesso necessário.</Notice></>
}

function NotFound() {
  return <><PageTitle title="Página não encontrada" description="Este endereço não existe na administração." /><NavLink to="/" className="btn btn-secondary"><span className="btn-label">Voltar ao início</span></NavLink></>
}

function AdminGate() {
  const identity = useAdminQuery<Identity>('/auth/identity')
  const location = useLocation()
  useEffect(() => { setAdminCsrf(identity.data?.authenticated ? identity.data.csrf_token ?? null : null) }, [identity.data])

  if (identity.loading && !identity.data) return <AdminBoot />
  if (identity.error) {
    return <main className="admin-auth"><section className="admin-auth-card"><Logo height={24} /><div><h1>Não foi possível abrir o painel.</h1><p>{messageOf(identity.error)}</p></div><Button variant="secondary" onClick={() => void identity.reload()}>Tentar de novo</Button></section></main>
  }
  if (!identity.data?.authenticated) return <LoginPage />
  const role = identity.data.role
  const user = identity.data.user
  if (!role) {
    if (location.pathname.startsWith('/access/')) return <InvitePage reload={identity.reload} />
    return <AwaitingAccess pending={!!identity.data.pending_invite} />
  }
  if (!user) return <LoginPage />
  return <AdminShell identity={{ user, role }} reloadIdentity={identity.reload} />
}

export function AdminApp() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AdminGate />
      </ConfirmProvider>
    </ToastProvider>
  )
}

function monthStart() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

function tomorrow() {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
