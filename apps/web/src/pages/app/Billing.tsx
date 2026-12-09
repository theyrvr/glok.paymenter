import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date, money } from '../../lib/format'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Card, Notice, PageHeader, Segmented, Skeleton, useConfirm, useToast } from '../../ui'
import { BILLING_PLANS, isBillingPlan, type BillingInterval, type BillingPlan } from '../../lib/plans'

/** Set before leaving for the hosted checkout; the callback carries no organization data. */
export const BILLING_RETURN_ORG = 'suypay:billing-return-org'

type PlanId = BillingPlan
type Plan = {
  id: PlanId
  name: string
  amount: number
  annual_amount: number
  description: string
  features: string[]
  featured?: boolean
}
type PendingPlan = {
  plan: PlanId
  plan_name: string
  interval: BillingInterval
  amount: number
  effective_on: string
}
type Subscription = {
  id: string
  plan: PlanId
  plan_name: string
  interval: BillingInterval
  amount: number
  status: 'scheduled' | 'active' | 'past_due' | 'canceled'
  source: 'subscription' | 'grant'
  starts_at: string | null
  ends_at: string | null
  next_charge_at: string | null
  grace_until: string | null
  canceled_at: string | null
  pending: PendingPlan | null
  can_cancel: boolean
}
type Billing = {
  plans: Plan[]
  subscription: Subscription | null
  scheduled_subscription: Subscription | null
  checkout_ready: boolean
  can_manage: boolean
  pending_checkout?: { plan: PlanId; interval: BillingInterval; starts_at: string | null; checkout_url: string | null; expires_at: string | null }
}

const intervalLabel = (interval: BillingInterval) => interval === 'annual' ? 'anual' : 'mensal'
const intervalUnit = (interval: BillingInterval) => interval === 'annual' ? 'ano' : 'mês'

const status = (subscription: Subscription) => {
  if (subscription.status === 'past_due') return { tone: 'warn' as const, label: 'Cobrança em revisão' }
  if (subscription.status === 'canceled') return { tone: 'neutral' as const, label: 'Cancelado' }
  if (subscription.source === 'grant') return { tone: 'brand' as const, label: 'Cortesia' }
  return { tone: 'ok' as const, label: 'Ativo' }
}

export function Billing() {
  const session = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const [params, setParams] = useSearchParams()
  const { data, error, reload } = useApi<Billing>('/v1/billing/plan')
  // /precos sends the plan and cycle the person chose, so the hand-off does not
  // stop at a generic "choose a plan" screen.
  const wanted = params.get('plan')
  const chosenPlan = wanted && isBillingPlan(wanted) ? wanted : null
  const [interval, setInterval] = useState<BillingInterval>(params.get('interval') === 'annual' ? 'annual' : 'monthly')
  const [busy, setBusy] = useState<PlanId | 'cancel' | null>(null)
  const handledReturn = useRef(false)
  const current = data?.subscription ?? null
  const scheduled = data?.scheduled_subscription ?? null
  const pendingCheckout = data?.pending_checkout

  useEffect(() => {
    const checkout = params.get('checkout')
    if (!checkout || handledReturn.current) return
    handledReturn.current = true
    const text = checkout === 'success'
      ? 'Pagamento enviado. Estamos confirmando a renovação.'
      : checkout === 'expired'
        ? 'Esse checkout expirou. Você pode abrir outro quando quiser.'
        : 'Você voltou sem concluir o checkout.'
    toast(text, checkout === 'success' ? 'info' : 'bad')
    const next = new URLSearchParams(params)
    next.delete('checkout')
    setParams(next, { replace: true })
    void reload()
  }, [params, reload, setParams, toast])

  const choosePlan = async (plan: Plan) => {
    const amount = interval === 'annual' ? plan.annual_amount : plan.amount
    const changesCurrentRenewal = current?.source === 'subscription' && ['active', 'past_due'].includes(current.status) && current.can_cancel
    const changesScheduledRenewal = !!scheduled
    if ((changesCurrentRenewal || changesScheduledRenewal) && !(await confirm({
      title: `Programar ${plan.name} ${intervalLabel(interval)}?`,
      text: `A próxima renovação será de ${money(amount)} por ${intervalUnit(interval)}. Seus recursos atuais não mudam antes da confirmação da cobrança.`,
      confirm: 'Programar renovação',
    }))) return

    setBusy(plan.id)
    try {
      const result = await api<{ checkout_url?: string; scheduled?: boolean; effective_at?: string }>('/v1/billing/checkout', {
        body: { plan: plan.id, interval },
      })
      if (result.checkout_url) {
        if (session.org?.slug) sessionStorage.setItem(BILLING_RETURN_ORG, session.org.slug)
        location.assign(result.checkout_url)
        return
      }
      toast(result.effective_at ? `Próxima renovação programada para ${date(result.effective_at, false)}.` : 'Próxima renovação programada.')
      void reload()
    } catch (e) {
      toast((e as Error).message, 'bad')
    } finally {
      setBusy(null)
    }
  }

  const resume = () => {
    const url = data?.pending_checkout?.checkout_url
    if (url) location.assign(url)
  }

  const cancel = async () => {
    if (!current || !(await confirm({
      title: `Cancelar o plano ${current.plan_name}?`,
      text: current.next_charge_at ? `Nenhuma nova cobrança será criada. O acesso continua até ${date(current.next_charge_at, false)}.` : 'Nenhuma nova cobrança será criada.',
      confirm: 'Cancelar plano',
      danger: true,
    }))) return
    setBusy('cancel')
    try {
      await api('/v1/billing/cancel', { body: {} })
      toast('Plano cancelado')
      void reload()
    } catch (e) {
      toast((e as Error).message, 'bad')
    } finally {
      setBusy(null)
    }
  }

  const currentStatus = current ? status(current) : null
  const upcoming = current?.pending ?? scheduled

  return (
    <>
      <PageHeader title="Plano" subtitle="Escolha o plano e a renovação que a sua operação precisa. A cobrança é feita só no cartão." />

      {chosenPlan && !current && (
        <Notice tone="info">Você veio pelo plano <b>{BILLING_PLANS[chosenPlan].name}</b>. Confira a renovação e use o botão do plano para continuar.</Notice>
      )}

      <section className="billing-cycle">
        <div>
          <strong>Renovação</strong>
          <p>Escolha mensal ou anual. Uma mudança em um plano ativo entra na próxima renovação.</p>
        </div>
        <Segmented
          value={interval}
          onChange={setInterval}
          options={[{ value: 'monthly', label: 'Mensal' }, { value: 'annual', label: 'Anual' }]}
        />
      </section>

      {!data ? (
        <section className="billing-summary billing-summary-loading" aria-busy="true">
          <Skeleton h={42} w={42} r={12} /><span><Skeleton h={16} w={180} /><Skeleton h={12} w={250} /></span>
        </section>
      ) : current ? (
        <section className="billing-summary">
          <div className="billing-summary-mark"><I.receipt duo /></div>
          <div className="billing-summary-copy">
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="billing-summary-kicker">Plano {current.plan_name}</span>
              <Badge tone={currentStatus!.tone} dot>{currentStatus!.label}</Badge>
            </div>
            <strong>{current.source === 'grant' ? 'Escala liberado como cortesia.' : 'Sua operação está coberta.'}</strong>
            <p>
              {current.source === 'grant'
                ? `Você tem todos os recursos do Escala até ${date(current.ends_at, false)}.`
                : current.status === 'past_due'
                  ? `Ainda estamos confirmando a última cobrança. O acesso segue até ${date(current.grace_until, false)}.`
                  : current.status === 'canceled'
                    ? `Nenhuma nova cobrança será criada. O acesso segue até ${date(current.ends_at, false)}.`
                    : current.pending
                      ? `Na próxima renovação, você terá o ${current.pending.plan_name} ${intervalLabel(current.pending.interval)} por ${money(current.pending.amount)}.`
                      : current.next_charge_at
                        ? `Próxima renovação ${intervalLabel(current.interval)} em ${date(current.next_charge_at, false)}.`
                        : `Renovação ${intervalLabel(current.interval)} no cartão cadastrado.`}
            </p>
          </div>
          {current.can_cancel && data.can_manage && <Button variant="ghost" size="sm" loading={busy === 'cancel'} onClick={cancel}>Cancelar plano</Button>}
        </section>
      ) : scheduled ? (
        <section className="billing-summary">
          <div className="billing-summary-mark"><I.card duo /></div>
          <div className="billing-summary-copy">
            <span className="billing-summary-kicker">Próxima renovação</span>
            <strong>{scheduled.status === 'past_due' ? 'A confirmação da cobrança está pendente.' : `${scheduled.plan_name} ${intervalLabel(scheduled.interval)} programado.`}</strong>
            <p>{scheduled.status === 'past_due'
              ? 'Assim que a cobrança for confirmada, os recursos do plano ficam disponíveis.'
              : scheduled.status === 'active'
                ? `O acesso começa em ${date(scheduled.starts_at, false)}.`
                : `O plano começa em ${date(scheduled.starts_at, false)} depois da confirmação da cobrança.`}</p>
          </div>
        </section>
      ) : (
        <section className="billing-summary billing-summary-empty">
          <div className="billing-summary-mark"><I.card duo /></div>
          <div className="billing-summary-copy">
            <span className="billing-summary-kicker">Plano necessário</span>
            <strong>Escolha como sua empresa vai operar.</strong>
            <p>Depois da confirmação do pagamento, os recursos do plano ficam disponíveis.</p>
          </div>
        </section>
      )}

      {error && <Notice tone="bad">{error.message}</Notice>}
      {data && !data.can_manage && <Notice tone="info">Só a dona da empresa pode escolher ou cancelar o plano.</Notice>}
      {data?.can_manage && !data.checkout_ready && <Notice tone="warn">A contratação de planos está temporariamente indisponível.</Notice>}
      {current && upcoming && <Notice tone="info">
        {current.pending
          ? <>Próxima renovação: <b>{current.pending.plan_name} {intervalLabel(current.pending.interval)}</b> por {money(current.pending.amount)}, em {date(current.pending.effective_on, false)}.</>
          : <>Próxima renovação: <b>{scheduled!.plan_name} {intervalLabel(scheduled!.interval)}</b> em {date(scheduled!.starts_at, false)}.</>}
      </Notice>}
      {pendingCheckout && (
        <Notice tone="info" action={pendingCheckout.checkout_url ? <Button size="sm" variant="secondary" onClick={resume}>Continuar checkout</Button> : undefined}>
          {pendingCheckout.checkout_url
            ? <>Você já tem um checkout aberto para o plano {data?.plans.find((plan) => plan.id === pendingCheckout.plan)?.name} {intervalLabel(pendingCheckout.interval)}. Ele fica disponível por uma hora.</>
            : <>Seu checkout está sendo preparado com segurança. Aguarde uma hora antes de tentar abrir outro.</>}
        </Notice>
      )}

      <div className="billing-plan-grid">
        {(data?.plans ?? []).map((plan) => {
          const amount = interval === 'annual' ? plan.annual_amount : plan.amount
          const selectedCurrent = current?.plan === plan.id && current.interval === interval && !current.pending
          const selectedUpcoming = current?.pending
            ? current.pending.plan === plan.id && current.pending.interval === interval
            : scheduled?.plan === plan.id && scheduled.interval === interval
          const disabled = !data?.can_manage || !data.checkout_ready || !!busy || !!data.pending_checkout
          const label = selectedUpcoming ? 'Renovação programada'
            : current?.source === 'subscription' && ['active', 'past_due'].includes(current.status) ? 'Programar próxima renovação'
              : scheduled ? 'Atualizar programação'
                : selectedCurrent ? 'Renovação atual'
                  : 'Escolher plano'
          return (
            <section key={plan.id} className={`billing-plan ${plan.featured ? 'is-featured' : ''} ${selectedCurrent ? 'is-current' : ''} ${chosenPlan === plan.id ? 'is-chosen' : ''}`}>
              <header className="billing-plan-head">
                <div>
                  <span className="billing-plan-name">{plan.name}</span>
                  <p>{plan.description}</p>
                </div>
                {plan.featured && <Badge tone="brand">Mais escolhido</Badge>}
              </header>
              <div className="billing-price"><span>{money(amount)}</span><small>/ {intervalUnit(interval)}</small></div>
              <ul className="billing-features">
                {plan.features.map((feature) => <li key={feature}><I.check width={16} />{feature}</li>)}
              </ul>
              <Button
                block
                variant={plan.featured || selectedCurrent ? 'primary' : 'secondary'}
                disabled={disabled || selectedUpcoming}
                loading={busy === plan.id}
                onClick={() => void choosePlan(plan)}
              >{label}</Button>
            </section>
          )
        })}
      </div>

      <Card className="billing-footnote">
        <div className="billing-footnote-icon"><I.shield /></div>
        <div><strong>Checkout seguro, confirmação interna.</strong><p>O cartão é informado em um checkout seguro. Não enviamos dados da sua empresa para essa etapa, e o plano só fica disponível depois da confirmação do pagamento.</p></div>
      </Card>
    </>
  )
}
