import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AddressFields, emptyAddress } from '../../components/AddressFields'
import { AsaasDisclosure } from '../../components/AsaasDisclosure'
import { Amount } from '../../components/bits'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date, isValidDocument, maskDocument, maskPhone, money, relative, siteUrl } from '../../lib/format'
import { can } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Card, Chips, DataList, Dialog, Empty, Field, Input, MoneyInput, Notice, PageHeader, Select, Skeleton, SkeletonRows, Stepper, Switch, Textarea, useConfirm, useToast, type Tone } from '../../ui'

/** Kept only in this browser while a hosted Carteira checkout is open. */
export const WALLET_RETURN_ORG = 'suypay:wallet-return-org'

type WalletStatus = 'draft' | 'creating' | 'provisioning_uncertain' | 'pending_kyc' | 'under_review' | 'approved' | 'refused' | 'blocked' | 'closed'
type PayoutStatus = 'pending' | 'processing' | 'paid' | 'failed' | 'canceled'
type Method = 'pix' | 'card' | 'boleto'

type WalletRoute = {
  id: string
  label: string
  enabled: boolean
  priority: number
  methods: Method[]
  status: WalletStatus
  kyc_status: string
}

type Wallet = {
  id: string
  mode: 'test' | 'live'
  status: WalletStatus
  kyc_status: string
  display_name: string
  person_type: 'individual' | 'company'
  document_hint: string
  details: { login_email?: string; account_number?: string }
  balance: { available: number | null; held: number; blocked: number | null; checked_at: string | null }
  routing: WalletRoute | null
  blocked_at: string | null
  blocked_reason: string | null
  created_at: string
}

type WalletSubscription = {
  id: string
  amount: number
  interval: 'monthly'
  status: 'scheduled' | 'active' | 'past_due' | 'canceled'
  starts_at: string | null
  ends_at: string | null
  next_charge_at: string | null
  grace_until: string | null
  canceled_at: string | null
  can_cancel: boolean
}

type WalletSnapshot = {
  amount: number
  price: number
  interval: 'monthly'
  checkout_ready: boolean
  subscription: WalletSubscription | null
  pending_checkout?: { checkout_url: string | null; expires_at: string | null }
  readiness: { ready: boolean; baas_configured: boolean; operation_ready: boolean; disclosure_url: string | null; seal_url: string | null; reasons: string[] }
  wallet: Wallet | null
}

type WalletPayout = {
  id: string
  status: PayoutStatus
  amount: number
  fee: number | null
  destination: { label?: string; key?: string }
  description: string | null
  uncertain: boolean
  failure_reason: string | null
  end_to_end_id: string | null
  receipt_url: string | null
  paid_at: string | null
  created_at: string
}

type Destination = {
  id: string
  label: string
  key_type: KeyType
  key: string
  holder_name: string | null
  usable_at: string
  usable: boolean
  created_at: string
}

type WalletSettings = { api_enabled: boolean; daily_limit: number }
type WalletMovement = { id: string; kind: 'receipt' | 'refund' | 'payout' | 'payout_fee' | 'adjustment'; amount: number; provider_payment_id: string | null; occurred_at: string; created_at: string }
type WalletHold = { id: string; action: 'blocked' | 'released'; amount: number; reason: string; provider_payment_id: string | null; occurred_at: string }
type WalletDispute = { id: string; status: 'open' | 'hold_released' | 'closed'; amount: number | null; reason: string | null; payment_id: string | null; draft: { text: string | null; sent: false; note: string | null; source: 'ai' | 'template' | 'manual' | null; state: 'queued' | 'generating' | 'ready' | 'fallback' | null; updated_at: string | null } | null; created_at: string; updated_at: string }
type WalletReceivable = { id: string; provider_payment_id: string; method: 'card' | 'boleto'; amount: number | null; paid_at: string | null; description: string | null }
type WalletAnticipation = {
  payment_id: string
  provider_payment_id: string
  total_amount: number | null
  net_amount: number | null
  value: number | null
  fee: number | null
  anticipation_days: number | null
  anticipation_date: string | null
  due_date: string | null
  documentation_required: boolean
  requested: false
}

type KeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random'

const STATUS: Record<WalletStatus, { label: string; tone: Tone; text: string }> = {
  draft: { label: 'Não iniciada', tone: 'neutral', text: 'O cadastro ainda não foi enviado.' },
  creating: { label: 'Criando conta', tone: 'info', text: 'A abertura está sendo confirmada. Não envie o cadastro de novo.' },
  provisioning_uncertain: { label: 'Em conferência', tone: 'warn', text: 'A instituição não confirmou a abertura. A equipe precisa conferir antes de qualquer nova tentativa.' },
  pending_kyc: { label: 'Cadastro pendente', tone: 'warn', text: 'Envie os documentos pedidos para seguir com a análise.' },
  under_review: { label: 'Em análise', tone: 'warn', text: 'O Asaas está analisando o cadastro.' },
  approved: { label: 'Aprovada', tone: 'ok', text: 'O Asaas aprovou a conta de pagamento.' },
  refused: { label: 'Cadastro recusado', tone: 'bad', text: 'O Asaas não aprovou este cadastro.' },
  blocked: { label: 'Movimentação bloqueada', tone: 'bad', text: 'Há uma retenção ou revisão que impede novos movimentos.' },
  closed: { label: 'Encerrada', tone: 'neutral', text: 'Esta Carteira foi encerrada.' },
}

const PAYOUT_STATUS: Record<PayoutStatus, { label: string; tone: Tone }> = {
  pending: { label: 'Na fila', tone: 'neutral' },
  processing: { label: 'Confirmando', tone: 'warn' },
  paid: { label: 'Concluído', tone: 'ok' },
  failed: { label: 'Não enviado', tone: 'bad' },
  canceled: { label: 'Cancelado', tone: 'neutral' },
}

const KEY_TYPES: { value: KeyType; label: string }[] = [
  { value: 'cpf', label: 'CPF' },
  { value: 'cnpj', label: 'CNPJ' },
  { value: 'email', label: 'E-mail' },
  { value: 'phone', label: 'Celular' },
  { value: 'random', label: 'Chave aleatória' },
]

const METHOD_LABEL: Record<Method, string> = { pix: 'Pix', card: 'Cartão', boleto: 'Boleto' }
const MOVEMENT_LABEL: Record<WalletMovement['kind'], string> = {
  receipt: 'Recebimento',
  refund: 'Devolução',
  payout: 'Saque',
  payout_fee: 'Tarifa de saque do Asaas',
  adjustment: 'Ajuste',
}

const entitlement = (subscription: WalletSubscription | null) => {
  if (!subscription) return false
  if (subscription.status === 'active') return true
  const future = (value: string | null) => !!value && new Date(value).getTime() > Date.now()
  return (subscription.status === 'past_due' && future(subscription.grace_until))
    || (subscription.status === 'canceled' && future(subscription.ends_at))
}
const walletStatus = (wallet: Wallet) => STATUS[wallet.status] ?? { label: wallet.status, tone: 'neutral' as Tone, text: '' }
const usableBalance = (wallet: Wallet) => wallet.balance.available == null ? null : Math.max(0, wallet.balance.available - wallet.balance.held)

export function Wallet() {
  const session = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const [params, setParams] = useSearchParams()
  const walletView = useApi<WalletSnapshot>('/v1/wallet')
  const snapshot = walletView.data
  const wallet = snapshot?.wallet ?? null
  const owner = session.org?.role === 'owner'
  const canPayout = can(session.org?.role, 'payouts.create')
  const canReadDisputes = can(session.org?.role, 'payments.read')
  const canRespondDisputes = can(session.org?.role, 'disputes.respond')
  const canSimulateReceivables = !!wallet && owner && wallet.mode === 'live' && wallet.status === 'approved' && !wallet.blocked_at
  const payouts = useApi<{ data: WalletPayout[] }>(wallet ? '/v1/wallet/payouts' : null)
  const destinations = useApi<{ data: Destination[] }>(wallet ? '/v1/wallet/payout-destinations' : null)
  const settings = useApi<WalletSettings>(wallet ? '/v1/wallet/payout-settings' : null)
  const movements = useApi<{ data: WalletMovement[] }>(wallet ? '/v1/wallet/movements' : null)
  const receivables = useApi<{ data: WalletReceivable[] }>(canSimulateReceivables ? '/v1/wallet/receivables' : null)
  const holds = useApi<{ data: WalletHold[] }>(wallet ? '/v1/wallet/holds' : null)
  const disputes = useApi<{ data: WalletDispute[] }>(wallet && canReadDisputes ? '/v1/wallet/disputes' : null)
  const [opening, setOpening] = useState(false)
  const [payoutOpen, setPayoutOpen] = useState(false)
  const [destinationOpen, setDestinationOpen] = useState(false)
  const [routingOpen, setRoutingOpen] = useState(false)
  const [draft, setDraft] = useState<WalletDispute | null>(null)
  const [billingBusy, setBillingBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const handledCheckoutReturn = useRef(false)

  useEffect(() => {
    const checkout = params.get('checkout')
    if (!checkout || handledCheckoutReturn.current || !['success', 'canceled', 'expired'].includes(checkout)) return
    handledCheckoutReturn.current = true
    toast(
      checkout === 'success'
        ? 'Pagamento enviado. Estamos confirmando a assinatura da Carteira.'
        : checkout === 'expired'
          ? 'Esse checkout expirou. Você pode abrir outro quando quiser.'
          : 'Você voltou sem concluir o checkout da Carteira.',
      checkout === 'success' ? 'info' : 'bad',
    )
    const next = new URLSearchParams(params)
    next.delete('checkout')
    setParams(next, { replace: true })
    void walletView.reload()
  }, [params, setParams, toast, walletView.reload])

  const reloadWallet = async () => {
    await Promise.all([walletView.reload(), payouts.reload(), destinations.reload(), settings.reload(), movements.reload(), receivables.reload(), holds.reload(), disputes.reload()])
  }

  const sync = async () => {
    setSyncing(true)
    try {
      await api('/v1/wallet/sync', { body: {} })
      await reloadWallet()
      toast('Cadastro atualizado')
    } catch (error) {
      toast((error as Error).message, 'bad')
    } finally {
      setSyncing(false)
    }
  }

  const beginCheckout = async () => {
    setBillingBusy(true)
    try {
      const result = await api<{ active?: boolean; pending?: boolean; checkout_url?: string }>('/v1/wallet/billing/checkout', { body: {} })
      if (result.checkout_url) {
        if (session.org?.slug) sessionStorage.setItem(WALLET_RETURN_ORG, session.org.slug)
        location.assign(result.checkout_url)
        return
      }
      toast(result.pending
        ? 'A assinatura da Carteira está em confirmação. Não abrimos outra cobrança.'
        : 'A assinatura da Carteira já está ativa.')
      await walletView.reload()
    } catch (error) {
      toast((error as Error).message, 'bad')
    } finally {
      setBillingBusy(false)
    }
  }

  const cancelSubscription = async () => {
    if (!snapshot?.subscription || !(await confirm({
      title: 'Cancelar a assinatura da Carteira?',
      text: snapshot.subscription.next_charge_at
        ? `A mensalidade da Sarah para de ser cobrada e o acesso continua até ${date(snapshot.subscription.next_charge_at, false)}. Para encerrar a conta de pagamento, fale com o Asaas.`
        : 'A mensalidade da Sarah para de ser cobrada. Para encerrar a conta de pagamento, fale com o Asaas.',
      confirm: 'Cancelar assinatura',
      danger: true,
    }))) return
    setBillingBusy(true)
    try {
      await api('/v1/wallet/billing/cancel', { body: {} })
      toast('Assinatura cancelada')
      await walletView.reload()
    } catch (error) {
      toast((error as Error).message, 'bad')
    } finally {
      setBillingBusy(false)
    }
  }

  const openOnboarding = async () => {
    try {
      const { url } = await api<{ url: string }>('/v1/wallet/onboarding-link')
      location.assign(url)
    } catch (error) {
      toast((error as Error).message, 'bad')
    }
  }

  const updateRouting = async (patch: Partial<Pick<WalletRoute, 'enabled' | 'priority' | 'methods'>>) => {
    try {
      await api('/v1/wallet/routing', { method: 'PATCH', body: patch })
      toast(patch.enabled === undefined ? 'Roteamento atualizado' : patch.enabled ? 'Carteira incluída no recebimento' : 'Carteira retirada do recebimento')
      await walletView.reload()
    } catch (error) {
      toast((error as Error).message, 'bad')
      throw error
    }
  }

  const updateSettings = async (patch: Partial<WalletSettings>) => {
    try {
      await api('/v1/wallet/payout-settings', { method: 'PATCH', body: patch })
      toast('Segurança atualizada')
      await settings.reload()
    } catch (error) {
      toast((error as Error).message, 'bad')
      throw error
    }
  }

  if (!snapshot) {
    return (
      <>
        <PageHeader title="Carteira" subtitle="Recebimentos, saldo e saques." />
        {walletView.error
          ? <Notice tone="bad" action={<Button variant="secondary" size="sm" onClick={() => void walletView.reload()}>Tentar de novo</Button>}>{walletView.error.message}</Notice>
          : <WalletLoading />}
      </>
    )
  }

  const pendingCheckout = snapshot.pending_checkout
  const activeEntitlement = entitlement(snapshot.subscription)
  const sealUrl = snapshot.readiness.seal_url
  const disclosureUrl = snapshot.readiness.disclosure_url ?? siteUrl('/carteira')
  const headerActions = wallet
    ? <Button variant="secondary" size="sm" icon={<I.refresh />} loading={syncing} onClick={sync}>Atualizar</Button>
    : undefined

  return (
    <>
      <PageHeader title="Carteira" subtitle="Acompanhe sua conta de pagamento no Asaas pela Sarah." actions={headerActions} />
      <AsaasDisclosure sealUrl={sealUrl} disclosureUrl={disclosureUrl}>
        {snapshot.readiness.ready || wallet
          ? 'Os serviços financeiros da Carteira são prestados pelo Asaas.'
          : 'Quando a Carteira estiver disponível, o Asaas será o prestador dos serviços financeiros.'}
      </AsaasDisclosure>
      {walletView.error && <Notice tone="bad" action={<Button variant="secondary" size="sm" onClick={() => void walletView.reload()}>Tentar de novo</Button>}>{walletView.error.message}</Notice>}

      {!snapshot.readiness.ready && (
        <Notice tone="warn">
          <b>Disponibilidade em preparação.</b> {snapshot.readiness.reasons[0] ?? 'A Carteira ainda não pode ser aberta neste modo.'}
        </Notice>
      )}
      {wallet && !activeEntitlement && <Notice tone="info">Para tratar do seu saldo ou da sua conta de pagamento enquanto a assinatura da Sarah estiver inativa, fale com o Asaas.</Notice>}

      {!snapshot.subscription ? (
        <WalletSubscriptionIntro
          snapshot={snapshot}
          owner={owner}
          busy={billingBusy}
          onCheckout={beginCheckout}
          pendingCheckout={pendingCheckout}
        />
      ) : !activeEntitlement ? (
        <WalletSubscriptionPending subscription={snapshot.subscription} />
      ) : !wallet ? (
        <WalletOpenState
          snapshot={snapshot}
          owner={owner}
          subscription={snapshot.subscription}
          busy={billingBusy}
          onOpen={() => setOpening(true)}
          onCancel={cancelSubscription}
        />
      ) : (
        <WalletDashboard
          wallet={wallet}
          subscription={snapshot.subscription}
          ready={snapshot.readiness.ready}
          owner={owner}
          canPayout={canPayout}
          canReadDisputes={canReadDisputes}
          canRespondDisputes={canRespondDisputes}
          payouts={payouts}
          destinations={destinations}
          settings={settings}
          movements={movements}
          receivables={receivables}
          holds={holds}
          disputes={disputes}
          billingBusy={billingBusy}
          onOnboarding={openOnboarding}
          onCancelSubscription={cancelSubscription}
          onOpenPayout={() => setPayoutOpen(true)}
          onOpenDestination={() => setDestinationOpen(true)}
          onOpenRouting={() => setRoutingOpen(true)}
          onUpdateRouting={updateRouting}
          onUpdateSettings={updateSettings}
          onOpenDraft={setDraft}
          onReload={reloadWallet}
        />
      )}

      {opening && snapshot.readiness.ready && <WalletOnboardingDialog sealUrl={sealUrl} disclosureUrl={disclosureUrl} onClose={() => setOpening(false)} onDone={async () => { setOpening(false); await reloadWallet(); toast('Cadastro enviado ao Asaas') }} />}
      {wallet && payoutOpen && <WalletPayoutDialog wallet={wallet} sealUrl={sealUrl} destinations={(destinations.data?.data ?? []) as Destination[]} onClose={() => setPayoutOpen(false)} onDone={async () => { setPayoutOpen(false); await reloadWallet() }} />}
      {wallet && destinationOpen && <WalletDestinationDialog onClose={() => setDestinationOpen(false)} onDone={async () => { setDestinationOpen(false); await destinations.reload() }} />}
      {wallet?.routing && routingOpen && <WalletRoutingDialog route={wallet.routing} onClose={() => setRoutingOpen(false)} onDone={async (patch) => { await updateRouting(patch); setRoutingOpen(false) }} />}
      {draft && <WalletMedDraftDialog dispute={draft} onClose={() => setDraft(null)} onDone={async () => { setDraft(null); await disputes.reload() }} />}
    </>
  )
}

function WalletLoading() {
  return (
    <>
      <section className="wallet-hero" aria-busy="true">
        <Skeleton h={42} w={42} r={12} />
        <div><Skeleton h={17} w={170} /><Skeleton h={12} w={260} /></div>
      </section>
      <section className="stats wallet-stats" aria-hidden>
        {[1, 2, 3].map((key) => <div key={key} className="stat"><Skeleton h={12} w="44%" /><Skeleton h={28} w="72%" /><Skeleton h={10} w="60%" /></div>)}
      </section>
      <Card><SkeletonRows n={3} /></Card>
    </>
  )
}

function WalletSubscriptionIntro({ snapshot, owner, busy, onCheckout, pendingCheckout }: {
  snapshot: WalletSnapshot
  owner: boolean
  busy: boolean
  onCheckout: () => Promise<void>
  pendingCheckout?: WalletSnapshot['pending_checkout']
}) {
  const resume = () => pendingCheckout?.checkout_url && location.assign(pendingCheckout.checkout_url)
  const canStart = owner && snapshot.checkout_ready && snapshot.readiness.ready
  return (
    <>
      <section className="wallet-hero">
        <div className="wallet-hero-mark"><I.wallet duo /></div>
        <div>
          <span className="wallet-eyebrow">Conta de recebimento</span>
          <h2>Receba vendas na Carteira.</h2>
          <p>Cadastre a empresa, complete a análise e escolha quando ela entra nas suas regras de recebimento.</p>
        </div>
        {owner && <Button variant="primary" loading={busy} disabled={!canStart || !!pendingCheckout} onClick={() => void onCheckout()}>Assinar por {money(snapshot.price)}/mês</Button>}
      </section>
      {!owner && <Notice tone="info">Só a dona da empresa pode contratar e abrir a Carteira.</Notice>}
      {owner && !snapshot.checkout_ready && <Notice tone="warn">A assinatura da Carteira na Sarah ainda não está disponível.</Notice>}
      {pendingCheckout && (
        <Notice tone="info" action={pendingCheckout.checkout_url ? <Button variant="secondary" size="sm" disabled={!canStart} onClick={resume}>Continuar checkout</Button> : undefined}>
          {pendingCheckout.checkout_url
            ? 'Você já tem um checkout da Carteira aberto. Ele fica disponível por uma hora.'
            : 'O checkout está sendo preparado com segurança. Aguarde antes de abrir outro.'}
        </Notice>
      )}
      <div className="wallet-intro-grid">
        <Card title="O que você faz" subtitle="Em três etapas, sem misturar com as suas contas conectadas.">
          <ol className="wallet-steps">
            <li><b>Assine o recurso na Sarah</b><span>A mensalidade de {money(snapshot.price)} é pelo acesso ao software.</span></li>
            <li><b>Envie o cadastro</b><span>O Asaas recebe os dados e analisa a abertura da conta.</span></li>
            <li><b>Escolha o recebimento</b><span>Depois da aprovação, você decide se a Carteira entra nas regras.</span></li>
          </ol>
        </Card>
        <Card title="Antes de abrir">
          <p className="wallet-muted">Os serviços financeiros da conta seguem as condições e tarifas do Asaas. A Sarah disponibiliza a interface da Carteira.</p>
        </Card>
      </div>
    </>
  )
}

function WalletSubscriptionPending({ subscription }: {
  subscription: WalletSubscription
}) {
  const message = subscription.status === 'scheduled'
    ? 'Estamos esperando a confirmação da primeira cobrança.'
    : subscription.status === 'past_due'
      ? `A confirmação da cobrança está pendente${subscription.grace_until ? `; o prazo informado é ${date(subscription.grace_until, false)}` : ''}.`
      : 'A assinatura da Carteira não libera uma nova abertura neste momento.'
  return (
    <>
      <section className="wallet-hero">
        <div className="wallet-hero-mark"><I.receipt duo /></div>
        <div><span className="wallet-eyebrow">Assinatura da Carteira</span><h2>{subscription.status === 'scheduled' ? 'Confirmação pendente.' : 'A assinatura precisa de atenção.'}</h2><p>{message}</p></div>
      </section>
      <Notice tone="info">Não abrimos outra cobrança enquanto a confirmação estiver pendente. Esta tela atualiza automaticamente.</Notice>
    </>
  )
}

function WalletOpenState({ snapshot, owner, subscription, busy, onOpen, onCancel }: {
  snapshot: WalletSnapshot
  owner: boolean
  subscription: WalletSubscription
  busy: boolean
  onOpen: () => void
  onCancel: () => Promise<void>
}) {
  const ending = subscription.status === 'canceled' && subscription.ends_at
  return (
    <>
      <section className="wallet-hero">
        <div className="wallet-hero-mark"><I.wallet duo /></div>
        <div>
          <span className="wallet-eyebrow">Assinatura ativa</span>
          <h2>Solicite a abertura no Asaas.</h2>
          <p>{ending ? `A assinatura foi cancelada e segue até ${date(subscription.ends_at, false)}.` : 'Envie os dados da empresa para análise do Asaas.'}</p>
        </div>
        {owner && <Button variant="primary" disabled={!snapshot.readiness.ready} onClick={onOpen}>Abrir Carteira</Button>}
      </section>
      {!owner && <Notice tone="info">Só a dona da empresa pode enviar os dados cadastrais da Carteira.</Notice>}
      {owner && subscription.can_cancel && <Card title="Assinatura da Carteira na Sarah" subtitle={subscription.next_charge_at ? `Próxima renovação em ${date(subscription.next_charge_at, false)}.` : 'Cobrança mensal pelo acesso ao software.'} actions={<Button variant="danger" size="sm" loading={busy} onClick={() => void onCancel()}>Cancelar assinatura</Button>} />}
    </>
  )
}

function WalletDashboard({ wallet, subscription, ready, owner, canPayout, canReadDisputes, canRespondDisputes, payouts, destinations, settings, movements, receivables, holds, disputes, billingBusy, onOnboarding, onCancelSubscription, onOpenPayout, onOpenDestination, onOpenRouting, onUpdateRouting, onUpdateSettings, onOpenDraft, onReload }: {
  wallet: Wallet
  subscription: WalletSubscription
  ready: boolean
  owner: boolean
  canPayout: boolean
  canReadDisputes: boolean
  canRespondDisputes: boolean
  payouts: ReturnType<typeof useApi<{ data: WalletPayout[] }>>
  destinations: ReturnType<typeof useApi<{ data: Destination[] }>>
  settings: ReturnType<typeof useApi<WalletSettings>>
  movements: ReturnType<typeof useApi<{ data: WalletMovement[] }>>
  receivables: ReturnType<typeof useApi<{ data: WalletReceivable[] }>>
  holds: ReturnType<typeof useApi<{ data: WalletHold[] }>>
  disputes: ReturnType<typeof useApi<{ data: WalletDispute[] }>>
  billingBusy: boolean
  onOnboarding: () => Promise<void>
  onCancelSubscription: () => Promise<void>
  onOpenPayout: () => void
  onOpenDestination: () => void
  onOpenRouting: () => void
  onUpdateRouting: (patch: Partial<Pick<WalletRoute, 'enabled' | 'priority' | 'methods'>>) => Promise<void>
  onUpdateSettings: (patch: Partial<WalletSettings>) => Promise<void>
  onOpenDraft: (dispute: WalletDispute) => void
  onReload: () => Promise<void>
}) {
  const status = walletStatus(wallet)
  const balance = usableBalance(wallet)
  const route = wallet.routing
  const openDisputes = (disputes.data?.data ?? []).filter((item) => item.status === 'open') as WalletDispute[]
  const currentDestinations = (destinations.data?.data ?? []) as Destination[]

  const syncPayout = async (payout: WalletPayout) => {
    try {
      await api(`/v1/wallet/payouts/${payout.id}/sync`, { body: {} })
      await onReload()
    } catch {
      // the page-level refresh is enough if a payout cannot be read right now
    }
  }

  return (
    <>
      <section className={`wallet-hero wallet-hero-status is-${wallet.status}`}>
        <div className="wallet-hero-mark"><I.wallet duo /></div>
        <div>
          <div className="row wrap" style={{ gap: 8 }}><span className="wallet-eyebrow">Carteira de {wallet.display_name}</span><Badge tone={status.tone} dot>{status.label}</Badge></div>
          <h2>{status.text}</h2>
          <p>{wallet.document_hint} · aberta em {date(wallet.created_at, false)}</p>
        </div>
        {['pending_kyc', 'under_review'].includes(wallet.status) && owner && <Button variant="primary" onClick={() => void onOnboarding()}>Enviar documentos ao Asaas</Button>}
      </section>

      {wallet.status === 'provisioning_uncertain' && <Notice tone="warn">Não tente abrir outra Carteira. A criação anterior precisa ser conferida pela equipe para evitar duas contas.</Notice>}
      {wallet.status === 'refused' && <Notice tone="bad">Confirme os dados e fale com o Asaas antes de iniciar outro cadastro.</Notice>}
      {wallet.status === 'blocked' && <Notice tone="bad">Os recebimentos e saques estão bloqueados{wallet.blocked_reason ? `: ${wallet.blocked_reason}.` : '.'} {wallet.blocked_at && `Desde ${date(wallet.blocked_at)}.`}</Notice>}
      {subscription.status === 'past_due' && <Notice tone="warn">A assinatura está em revisão. Regularize-a para não interromper os recebimentos e saques da Carteira.</Notice>}
      {subscription.status === 'canceled' && subscription.ends_at && <Notice tone="info">A assinatura foi cancelada e fica ativa até {date(subscription.ends_at, false)}.</Notice>}

      <section className="stats wallet-stats" aria-label="Saldo da Carteira">
        <div className="stat stat-hero"><span className="stat-label">Disponível para saque</span><strong className="stat-value num">{money(balance)}</strong><span className="stat-sub">{wallet.balance.checked_at ? `Atualizado ${relative(wallet.balance.checked_at)}` : 'Ainda sem consulta de saldo'}</span></div>
        <div className="stat"><span className="stat-label">Retido</span><strong className="stat-value num">{money(wallet.balance.held)}</strong><span className="stat-sub">Valor em análise ou proteção</span></div>
        <div className="stat"><span className="stat-label">Bloqueado</span><strong className="stat-value num">{money(wallet.balance.blocked)}</strong><span className="stat-sub">Informado pelo Asaas</span></div>
      </section>

      <div className="grid grid-main">
        <Card title="Recebimento pela Carteira" subtitle="Pagamentos encaminhados para esta conta são processados pelo Asaas."
          actions={owner && route && <Button size="sm" onClick={onOpenRouting}>Configurar</Button>}>
          {!route ? <Notice tone="warn">A rota privada ainda não foi criada. A equipe precisa conferir esta Carteira.</Notice>
            : <div className="wallet-routing">
              <div><b>{!ready ? 'Recebimento em preparação' : route.enabled ? 'Recebimento ligado' : 'Recebimento desligado'}</b><small>{route.enabled ? `Formas selecionadas: ${route.methods.map((method) => METHOD_LABEL[method]).join(', ')}. Prioridade ${route.priority}.` : 'A Carteira só entra no roteamento depois que você ligar esta opção.'}</small></div>
              {owner && <Switch checked={route.enabled} label="Recebimento pela Carteira" disabled={wallet.status !== 'approved' || (!ready && !route.enabled)} onChange={(enabled) => onUpdateRouting({ enabled })} />}
            </div>}
          {wallet.status !== 'approved' && <p className="wallet-muted">A aprovação cadastral é obrigatória antes de ligar o recebimento.</p>}
        </Card>

        <Card title="Assinatura da Carteira na Sarah" subtitle={subscription.next_charge_at ? `Próxima renovação em ${date(subscription.next_charge_at, false)}.` : 'Cobrança mensal pelo acesso ao software.'}
          actions={owner && subscription.can_cancel ? <Button variant="danger" size="sm" loading={billingBusy} onClick={() => void onCancelSubscription()}>Cancelar assinatura</Button> : undefined}>
          <div className="wallet-kv"><span>Mensalidade da Sarah</span><b>{money(subscription.amount)}/mês</b></div>
          <div className="wallet-kv"><span>Situação</span><Badge tone={subscription.status === 'active' ? 'ok' : subscription.status === 'past_due' ? 'warn' : 'neutral'}>{subscription.status === 'active' ? 'Ativa' : subscription.status === 'past_due' ? 'Em revisão' : 'Cancelada'}</Badge></div>
        </Card>
      </div>

      <Card title="Saques" subtitle="O dinheiro sai apenas para chaves Pix salvas nesta Carteira."
        actions={canPayout && <Button variant="primary" size="sm" icon={<I.plus />} disabled={wallet.status !== 'approved' || !currentDestinations.some((destination) => destination.usable)} onClick={onOpenPayout}>Novo saque</Button>} flush>
        {!payouts.data ? <SkeletonRows n={3} />
          : !payouts.data.data.length ? <Empty icon={<I.wallet />} title="Nenhum saque ainda" text={canPayout ? 'Salve uma chave Pix e escolha o valor que sai da Carteira.' : 'Os saques da Carteira aparecem aqui.'} />
            : <DataList rows={payouts.data.data} rowKey={(payout) => payout.id} onRow={(payout) => !['paid', 'failed', 'canceled'].includes(payout.status) ? void syncPayout(payout) : undefined} columns={[
              { key: 'amount', label: 'Valor', render: (payout) => <Amount cents={payout.amount} />, mobile: 'title' },
              { key: 'status', label: 'Situação', render: (payout) => <PayoutBadge payout={payout} />, mobile: 'meta' },
              { key: 'destination', label: 'Para', render: (payout) => <span className="small">{[payout.destination.label, payout.destination.key].filter(Boolean).join(' · ') || 'Chave Pix salva'}</span>, mobile: 'sub' },
              { key: 'detail', label: 'Detalhe', render: (payout) => payout.receipt_url ? <a className="link small" href={payout.receipt_url} target="_blank" rel="noreferrer">Comprovante do Asaas <I.external /></a> : <span className="small muted">{payout.uncertain ? 'Não repita: estamos conferindo.' : payout.failure_reason ?? (payout.fee ? `Tarifa do Asaas: ${money(payout.fee)}` : '—')}</span>, mobile: 'sub' },
              { key: 'when', label: 'Quando', render: (payout) => <span className="small" title={date(payout.created_at)}>{relative(payout.created_at)}</span>, mobile: 'sub' },
            ]} />}
      </Card>

      <div className="grid grid-main">
        <Card title="Chaves Pix salvas" subtitle="No modo real, uma chave nova espera uma hora antes de receber saques."
          actions={owner && <Button size="sm" icon={<I.plus />} onClick={onOpenDestination}>Salvar chave</Button>} flush>
          {!destinations.data ? <SkeletonRows n={2} />
            : !currentDestinations.length ? <Empty icon={<I.shield />} title="Nenhuma chave salva" text={owner ? 'Salve a chave Pix de quem pode receber o saldo.' : 'Só a dona da empresa pode salvar chaves.'} />
              : <ul className="dest-list">{currentDestinations.map((destination) => <li key={destination.id}>
                <span className="dest-main"><b>{destination.label}</b><small>{KEY_TYPES.find((key) => key.value === destination.key_type)?.label} · {destination.key}{destination.holder_name ? ` · ${destination.holder_name}` : ''}</small></span>
                {destination.usable ? <Badge tone="ok">Liberada</Badge> : <Badge tone="warn">Libera às {new Date(destination.usable_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</Badge>}
              </li>)}</ul>}
        </Card>

        <Card title="Segurança dos saques">
          {!settings.data ? <SkeletonRows n={2} />
            : <div className="stack">
              <div className="setting-row">
                <span><b>Saques pela API</b><small>Desligado, só pessoas no painel fazem saques. Ligado, uma chave de API completa só pode usar as chaves Pix salvas acima.</small></span>
                <Switch checked={settings.data.api_enabled} disabled={!owner} label="Saques pela API" onChange={(api_enabled) => onUpdateSettings({ api_enabled })} />
              </div>
              <div className="setting-row">
                <span><b>Limite de 24 horas</b><small>Soma de todos os saques da Carteira em 24 horas: {money(settings.data.daily_limit)}.</small></span>
                {owner && <WalletLimitEditor value={settings.data.daily_limit} onSave={(daily_limit) => onUpdateSettings({ daily_limit })} />}
              </div>
              {!owner && <Notice tone="neutral">Só a dona da empresa muda as chaves e estas regras.</Notice>}
            </div>}
        </Card>
      </div>

      <Card title="Movimentações" subtitle="Histórico imutável da Carteira: recebimentos, devoluções, saques e ajustes." flush>
        {!movements.data ? <SkeletonRows n={3} />
          : !movements.data.data.length ? <Empty icon={<I.receipt />} title="Nenhuma movimentação ainda" text="Os recebimentos e saques confirmados aparecem aqui." />
            : <DataList rows={movements.data.data} rowKey={(movement) => movement.id} columns={[
              { key: 'kind', label: 'Movimento', render: (movement) => <b>{MOVEMENT_LABEL[movement.kind]}</b>, mobile: 'title' },
              { key: 'amount', label: 'Valor', render: (movement) => <span className={`amount ${movement.amount < 0 ? 'is-negative' : ''}`}>{money(movement.amount)}</span>, align: 'right', mobile: 'meta' },
              { key: 'payment', label: 'Referência', render: (movement) => <span className="mono small">{movement.provider_payment_id ?? '—'}</span>, mobile: 'sub' },
              { key: 'when', label: 'Quando', render: (movement) => <span className="small" title={date(movement.occurred_at)}>{relative(movement.occurred_at)}</span>, mobile: 'sub' },
            ]} />}
      </Card>

      <WalletReceivables wallet={wallet} owner={owner} receivables={receivables} />

      {(wallet.status === 'blocked' || (holds.data?.data?.length ?? 0) > 0 || (canReadDisputes && (disputes.data?.data?.length ?? 0) > 0)) && (
        <div className="grid grid-main">
          <Card title="Retenções" subtitle="Bloqueios e liberações ficam registrados sem alterar o histórico.">
            {!holds.data ? <SkeletonRows n={2} />
              : !holds.data.data.length ? <p className="wallet-muted">Não há retenções registradas.</p>
                : <div className="wallet-records">{holds.data.data.slice(0, 5).map((hold) => <div key={hold.id} className="wallet-record">
                  <span><b>{hold.action === 'blocked' ? 'Saldo retido' : 'Saldo liberado'}</b><small>{hold.reason} · {date(hold.occurred_at)}</small></span>
                  <Amount cents={hold.amount} />
                </div>)}</div>}
          </Card>
          {canReadDisputes && <Card title="MED e proteção" subtitle="O texto abaixo é um rascunho; nenhuma defesa é enviada por esta tela.">
            {!disputes.data ? <SkeletonRows n={2} />
              : !openDisputes.length ? <p className="wallet-muted">Não há MEDs em aberto.</p>
                : <div className="wallet-records">{openDisputes.map((dispute) => <div key={dispute.id} className="wallet-record">
                  <span><b>MED em análise</b><small>{dispute.reason ?? 'Motivo não informado'} · {date(dispute.created_at)}</small></span>
                  <span className="row" style={{ gap: 8 }}><Amount cents={dispute.amount} />{canRespondDisputes && <Button size="sm" onClick={() => onOpenDraft(dispute)}>Ver rascunho</Button>}</span>
                </div>)}</div>}
          </Card>}
        </div>
      )}
    </>
  )
}

function WalletReceivables({ wallet, owner, receivables }: {
  wallet: Wallet
  owner: boolean
  receivables: ReturnType<typeof useApi<{ data: WalletReceivable[] }>>
}) {
  const rows = receivables.data?.data ?? []
  const [paymentId, setPaymentId] = useState('')
  const [simulation, setSimulation] = useState<WalletAnticipation | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const simulationAvailable = owner && wallet.mode === 'live' && wallet.status === 'approved' && !wallet.blocked_at

  useEffect(() => {
    if (paymentId && rows.some((row) => row.id === paymentId)) return
    setPaymentId(rows[0]?.id ?? '')
    setSimulation(null)
    setError(null)
  }, [paymentId, rows])

  useEffect(() => {
    if (simulationAvailable) return
    setSimulation(null)
    setError(null)
  }, [simulationAvailable])

  const choosePayment = (nextPaymentId: string) => {
    setPaymentId(nextPaymentId)
    setSimulation(null)
    setError(null)
  }

  const simulate = async () => {
    if (!paymentId || busy) return
    setBusy(true)
    setError(null)
    try {
      setSimulation(await api<WalletAnticipation>('/v1/wallet/anticipations/simulate', { body: { payment_id: paymentId } }))
    } catch (reason) {
      setError((reason as Error).message || 'Não foi possível simular as condições agora.')
      setSimulation(null)
    } finally {
      setBusy(false)
    }
  }

  const choices = rows.map((row) => ({
    value: row.id,
    label: `${money(row.amount)} · ${row.method === 'card' ? 'Cartão' : 'Boleto'}`,
    hint: row.description ?? (row.paid_at ? `Pago ${date(row.paid_at, false)}` : row.provider_payment_id),
  }))

  return (
    <Card title="Antecipar recebíveis" subtitle="Veja as condições antes de decidir. A simulação não movimenta dinheiro.">
      {!owner ? <Notice tone="info">Só a dona da empresa pode consultar as condições de antecipação.</Notice>
        : wallet.mode !== 'live' ? <Notice tone="neutral">O Asaas não oferece simulação de antecipação no modo de teste.</Notice>
          : !simulationAvailable ? <Notice tone="neutral">As condições de antecipação ficam disponíveis somente para uma Carteira aprovada e sem bloqueio.</Notice>
          : receivables.error ? <Notice tone="bad" action={<Button variant="secondary" size="sm" onClick={() => void receivables.reload()}>Tentar de novo</Button>}>{receivables.error.message || 'Não foi possível carregar os recebíveis da Carteira.'}</Notice>
          : !receivables.data ? <SkeletonRows n={2} />
            : !rows.length ? <Empty icon={<I.receipt />} title="Nenhum recebível para simular" text="Cartões e boletos pagos pela Carteira aparecem aqui quando puderem ser consultados." />
              : <div className="stack">
                <Field label="Recebível">
                  <Select block value={paymentId || null} onChange={choosePayment} label="Recebível para antecipar" options={choices} disabled={busy} />
                </Field>
                {error && <Notice tone="bad">{error}</Notice>}
                <div className="wallet-anticipation-action">
                  <Button variant="secondary" loading={busy} onClick={() => void simulate()}>Simular condições</Button>
                  <span>O Asaas confirma elegibilidade e documentos necessários.</span>
                </div>
                {simulation && <div className="wallet-anticipation-result" aria-live="polite">
                  <div><span>Valor da cobrança</span><b>{money(simulation.total_amount)}</b></div>
                  <div><span>Você receberia</span><b>{money(simulation.net_amount ?? simulation.value)}</b></div>
                  <div><span>Tarifa estimada pelo Asaas</span><b>{money(simulation.fee)}</b></div>
                  <div><span>Prazo antecipado</span><b>{simulation.anticipation_days === null ? '—' : `${simulation.anticipation_days} dias`}</b></div>
                  {simulation.anticipation_date && <div><span>Data da antecipação</span><b>{date(simulation.anticipation_date, false)}</b></div>}
                  {simulation.due_date && <div><span>Vencimento original</span><b>{date(simulation.due_date, false)}</b></div>}
                  {simulation.documentation_required && <Notice tone="warn">O Asaas pediu documentos para esta antecipação. A Sarah não envia documentos nem solicita a operação por esta tela.</Notice>}
                  {!simulation.documentation_required && <Notice tone="info">A simulação não solicitou a antecipação. Confira a proposta e o canal aplicável antes de qualquer operação.</Notice>}
                </div>}
              </div>}
    </Card>
  )
}

function PayoutBadge({ payout }: { payout: WalletPayout }) {
  if (payout.uncertain) return <Badge tone="warn" dot>Confirmando</Badge>
  const status = PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: 'neutral' as Tone }
  return <Badge tone={status.tone} dot>{status.label}</Badge>
}

function WalletLimitEditor({ value, onSave }: { value: number; onSave: (value: number) => Promise<void> }) {
  const [next, setNext] = useState(value)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { await onSave(next) } finally { setBusy(false) }
  }
  return <div className="limit-editor"><MoneyInput value={next} onChange={setNext} label="Limite de 24 horas" /><Button size="sm" loading={busy} disabled={next === value} onClick={() => void save()}>Salvar</Button></div>
}

function WalletOnboardingDialog({ sealUrl, disclosureUrl, onClose, onDone }: {
  sealUrl: string | null
  disclosureUrl: string
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const [form, setForm] = useState({
    person_type: 'individual' as 'individual' | 'company',
    name: '',
    email: '',
    document: '',
    phone: '',
    monthly_income: 0,
    birth_date: '',
    company_type: '',
    tax_regime: 'UNKNOWN',
    address: emptyAddress,
    complement: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const individual = form.person_type === 'individual'
  const validDocument = isValidDocument(form.document) && (individual ? form.document.replace(/\D/g, '').length === 11 : form.document.replace(/\D/g, '').length === 14)
  const addressReady = Object.values(form.address).every(Boolean)
  const ready = form.name.trim().length >= 2 && /^\S+@\S+\.\S+$/.test(form.email) && validDocument
    && form.phone.replace(/\D/g, '').length >= 10 && form.monthly_income >= 0 && addressReady
    && (individual ? /^\d{4}-\d{2}-\d{2}$/.test(form.birth_date) : form.company_type.trim().length > 0)
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }))

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await api('/v1/wallet', {
        body: {
          person_type: form.person_type,
          name: form.name,
          email: form.email,
          document: form.document,
          phone: form.phone,
          monthly_income: form.monthly_income,
          birth_date: individual ? form.birth_date : undefined,
          company_type: individual ? undefined : form.company_type,
          tax_regime: individual ? undefined : form.tax_regime,
          address: { ...form.address, complement: form.complement.trim() || undefined },
        },
      })
      await onDone()
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} size="lg" title="Solicitar conta no Asaas" description="Os dados deste cadastro são enviados ao Asaas para análise e abertura da conta de pagamento."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!ready} onClick={submit}>Enviar cadastro</Button></>}>
      <AsaasDisclosure sealUrl={sealUrl} disclosureUrl={disclosureUrl} />
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="Tipo de pessoa">
        <Select block value={form.person_type} onChange={(person_type) => set('person_type', person_type)} label="Tipo de pessoa" options={[{ value: 'individual', label: 'Pessoa física' }, { value: 'company', label: 'Pessoa jurídica' }]} />
      </Field>
      <div className="grid grid-2">
        <Field label={individual ? 'Nome completo' : 'Razão social'}><Input value={form.name} onChange={(event) => set('name', event.target.value)} autoFocus /></Field>
        <Field label="E-mail"><Input type="email" value={form.email} onChange={(event) => set('email', event.target.value)} autoComplete="email" /></Field>
      </div>
      <div className="grid grid-2">
        <Field label={individual ? 'CPF' : 'CNPJ'} error={form.document && !validDocument ? 'Confira os números.' : null}><Input value={form.document} onChange={(event) => set('document', maskDocument(event.target.value))} inputMode="numeric" autoComplete="off" /></Field>
        <Field label="Celular"><Input value={form.phone} onChange={(event) => set('phone', maskPhone(event.target.value))} inputMode="tel" autoComplete="tel" /></Field>
      </div>
      {individual
        ? <Field label="Data de nascimento" hint="Use AAAA-MM-DD."><Input value={form.birth_date} onChange={(event) => set('birth_date', event.target.value.replace(/[^\d-]/g, '').slice(0, 10))} inputMode="numeric" placeholder="1990-12-31" /></Field>
        : <div className="grid grid-2">
          <Field label="Tipo de empresa"><Input value={form.company_type} onChange={(event) => set('company_type', event.target.value)} placeholder="Ex.: LTDA, MEI" /></Field>
          <Field label="Regime tributário"><Select block value={form.tax_regime} onChange={(tax_regime) => set('tax_regime', tax_regime)} label="Regime tributário" options={[{ value: 'MEI', label: 'MEI' }, { value: 'NATIONAL_SIMPLE', label: 'Simples Nacional' }, { value: 'NORMAL_REGIME', label: 'Regime normal' }, { value: 'UNKNOWN', label: 'Ainda não informado' }]} /></Field>
        </div>}
      <Field label="Renda ou faturamento mensal"><MoneyInput value={form.monthly_income} onChange={(monthly_income) => set('monthly_income', monthly_income)} label="Renda ou faturamento mensal" /></Field>
      <AddressFields value={form.address} onChange={(address) => set('address', address)} />
      <Field label="Complemento" optional><Input value={form.complement} onChange={(event) => set('complement', event.target.value)} autoComplete="address-line2" /></Field>
      <Notice tone="neutral">Se o Asaas não confirmar a solicitação, ela fica em conferência para evitar uma conta duplicada.</Notice>
    </Dialog>
  )
}

function WalletRoutingDialog({ route, onClose, onDone }: {
  route: WalletRoute
  onClose: () => void
  onDone: (patch: Pick<WalletRoute, 'priority' | 'methods'>) => Promise<void>
}) {
  const [priority, setPriority] = useState(route.priority)
  const [methods, setMethods] = useState<Method[]>(route.methods)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setBusy(true)
    setError(null)
    try { await onDone({ priority, methods }) } catch (reason) { setError((reason as Error).message) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="Recebimento pela Carteira" description="Defina quando o roteamento da Sarah pode encaminhar cobranças para a conta no Asaas."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!methods.length} onClick={() => void save()}>Salvar</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="Formas de pagamento"><Chips value={methods} onChange={setMethods} options={(Object.keys(METHOD_LABEL) as Method[]).map((value) => ({ value, label: METHOD_LABEL[value] }))} /></Field>
      <Field label="Prioridade" hint="Quando uma regra usa prioridade, números menores são tentados primeiro."><Stepper value={priority} onChange={setPriority} min={1} max={1000} /></Field>
      <Notice tone="neutral">A Carteira não recebe vendas com split ou taxa de aplicativo. Essas vendas seguem pelas contas conectadas compatíveis.</Notice>
    </Dialog>
  )
}

function WalletPayoutDialog({ wallet, sealUrl, destinations, onClose, onDone }: {
  wallet: Wallet
  sealUrl: string | null
  destinations: Destination[]
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const toast = useToast()
  const [destination, setDestination] = useState(destinations.find((item) => item.usable)?.id ?? '')
  const [amount, setAmount] = useState(0)
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const idempotencyKey = useMemo(() => `dash_wallet_${crypto.randomUUID()}`, [])
  const available = usableBalance(wallet)
  const choices = destinations.filter((item) => item.usable)
  const valid = !!destination && amount > 0 && (available == null || amount <= available)

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const payout = await api<WalletPayout>('/v1/wallet/payouts', {
        body: { amount, destination: { destination_id: destination }, description: description.trim() || undefined },
        headers: { 'Idempotency-Key': idempotencyKey },
      })
      const message = payout.uncertain ? 'O Asaas ainda não confirmou o saque. Não repita: acompanhe o histórico.'
        : payout.status === 'paid' ? 'Saque concluído pelo Asaas'
          : payout.status === 'failed' ? 'Saque recusado pelo Asaas'
            : payout.status === 'canceled' ? 'Saque cancelado' : 'Saque enviado ao Asaas'
      toast(message, payout.status === 'failed' ? 'bad' : 'ok')
      await onDone()
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} title="Novo saque" description="O valor sai do saldo da Carteira para uma chave Pix já aprovada."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!valid} onClick={() => void submit()}>Sacar {amount ? money(amount) : ''}</Button></>}>
      <AsaasDisclosure sealUrl={sealUrl}>O saque por Pix é realizado pelo Asaas.</AsaasDisclosure>
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="Para onde" hint={!choices.length ? 'Não há uma chave Pix liberada para saque.' : undefined}><Select block value={destination || null} onChange={setDestination} label="Chave Pix" options={choices.map((item) => ({ value: item.id, label: item.label, hint: item.key }))} placeholder="Escolha a chave Pix" /></Field>
      <Field label="Valor" error={available != null && amount > available ? `Passa do disponível para saque (${money(available)}).` : null} hint={available != null ? `Disponível agora: ${money(available)}.` : 'O saldo será conferido antes do envio.'}><MoneyInput value={amount} onChange={setAmount} size="lg" label="Valor do saque" /></Field>
      <Field label="Descrição" optional><Input value={description} maxLength={140} onChange={(event) => setDescription(event.target.value)} placeholder="Ex.: Retirada de outubro" /></Field>
      <Notice tone="warn">Se o Asaas não confirmar o envio, o saque fica em conferência e não é repetido automaticamente.</Notice>
    </Dialog>
  )
}

function WalletDestinationDialog({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast()
  const [form, setForm] = useState({ label: '', key_type: 'cpf' as KeyType, key: '', holder_name: '', holder_document: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mask = (value: string) => form.key_type === 'cpf' || form.key_type === 'cnpj' ? maskDocument(value) : form.key_type === 'phone' ? maskPhone(value) : value
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await api('/v1/wallet/payout-destinations', { body: { ...form, holder_name: form.holder_name.trim() || undefined, holder_document: form.holder_document || undefined } })
      toast('Chave Pix salva')
      await onDone()
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={onClose} title="Salvar chave Pix" description="Uma chave nova fica em espera no modo real para dar tempo de perceber um acesso indevido."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!form.label.trim() || form.key.trim().length < 3} onClick={() => void submit()}>Salvar chave</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="Nome para reconhecer"><Input value={form.label} maxLength={60} onChange={(event) => setForm({ ...form, label: event.target.value })} placeholder="Ex.: Minha conta no banco" autoFocus /></Field>
      <Field label="Tipo da chave"><Select block value={form.key_type} onChange={(key_type) => setForm({ ...form, key_type, key: '' })} label="Tipo da chave Pix" options={KEY_TYPES} /></Field>
      <Field label="Chave" hint="Confira duas vezes: um Pix enviado para a chave errada não volta sozinho."><Input value={form.key} onChange={(event) => setForm({ ...form, key: mask(event.target.value) })} inputMode={['cpf', 'cnpj', 'phone'].includes(form.key_type) ? 'numeric' : undefined} autoComplete="off" /></Field>
      <Field label="Nome do titular" optional><Input value={form.holder_name} onChange={(event) => setForm({ ...form, holder_name: event.target.value })} /></Field>
      <Field label="CPF ou CNPJ do titular" optional><Input value={form.holder_document} onChange={(event) => setForm({ ...form, holder_document: maskDocument(event.target.value) })} inputMode="numeric" /></Field>
    </Dialog>
  )
}

function WalletMedDraftDialog({ dispute, onClose, onDone }: { dispute: WalletDispute; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast()
  const [text, setText] = useState(dispute.draft?.text ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await api(`/v1/wallet/disputes/${dispute.id}/draft`, { method: 'PATCH', body: { text } })
      toast('Rascunho salvo')
      await onDone()
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={onClose} title="Rascunho da MED" description={`${money(dispute.amount)}${dispute.reason ? ` · ${dispute.reason}` : ''}`}
      footer={<><Button variant="ghost" onClick={onClose}>Fechar</Button><Button variant="primary" loading={busy} disabled={text.trim().length < 20} onClick={() => void submit()}>Salvar rascunho</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      <Notice tone="warn">Este texto não foi enviado ao Asaas. Confira as provas e o canal indicado pelo Asaas antes de responder à contestação.</Notice>
      <Field label="Defesa em análise" hint={`${text.trim().length}/5000 · mínimo 20 caracteres.`}><Textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={5000} style={{ minHeight: 180 }} /></Field>
    </Dialog>
  )
}
