import { useAppNavigate as useNavigate } from '../../lib/router'
import { PaymentRow, Via } from '../../components/bits'
import { I } from '../../components/icons'
import { VolumeChart } from '../../components/VolumeChart'
import { money, pct } from '../../lib/format'
import { rangeQuery, useRange } from '../../lib/range'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { useProvidersWith } from '../../lib/accounts'
import { Button, Card, CountUp, DateRangePicker, Empty, Notice, PageHeader, seriesVar, Skeleton } from '../../ui'

export function Overview() {
  const s = useSession()
  const nav = useNavigate()
  const [range, setRange] = useRange()
  const providers = useProvidersWith(() => true)
  const { data } = useApi(`/v1/analytics/overview?${rangeQuery(range)}`)
  const { data: recent } = useApi('/v1/payments?limit=6')
  const { data: accounts } = useApi('/v1/provider-accounts')
  const { data: keys } = useApi('/v1/api-keys')
  const { data: disputes } = useApi('/v1/disputes?status=open&limit=20')
  const openDisputes = disputes?.data?.length ?? 0
  const t = data?.totals
  const env = s.mode === 'live' ? 'production' : 'sandbox'
  const connected = (accounts?.data ?? []).filter((a: any) => a.environment === env)
  const hasKey = (keys?.data ?? []).some((k: any) => k.mode === s.mode && !k.revoked_at)
  const hasPayment = (recent?.data ?? []).length > 0
  const showOnboarding = accounts && recent && (!connected.length || !hasPayment)
  const first = s.user?.name?.split(' ')[0] ?? s.user?.login

  return (
    <>
      <PageHeader title={`Olá, ${first}`} subtitle="Aqui está o resumo das suas vendas." actions={<DateRangePicker value={range} onChange={setRange} />} />

      {showOnboarding && (
        <section className="onboard">
          <h2>{s.mode === 'test' ? 'Faça sua primeira venda de teste em 2 minutos' : 'Conecte sua conta para vender de verdade'}</h2>
          <p>{s.mode === 'test' ? 'Nada aqui movimenta dinheiro. Experimente à vontade.' : 'Use as contas que você já tem. O dinheiro cai direto nelas.'}</p>
          <div className="steps">
            <div className={`step ${connected.length ? 'is-done' : ''}`}><span className="step-n">{connected.length ? <I.check width={14} /> : 1}</span><span><b>Conecte uma conta</b><small>{s.mode === 'test' ? 'Use a conta de teste, sem cadastro' : providers.ready ? `Qualquer uma das ${providers.names.length} contas que a SuyPay liga` : 'Uma das contas que a SuyPay liga'}</small></span></div>
            <div className={`step ${hasPayment ? 'is-done' : ''}`}><span className="step-n">{hasPayment ? <I.check width={14} /> : 2}</span><span><b>Crie uma cobrança</b><small>Pix, boleto ou cartão</small></span></div>
            <div className={`step ${hasKey ? 'is-done' : ''}`}><span className="step-n">{hasKey ? <I.check width={14} /> : 3}</span><span><b>Ligue no seu sistema</b><small>Opcional: pela API, sem precisar de painel</small></span></div>
          </div>
          {!connected.length
            ? <Button variant="primary" iconRight={<I.arrow />} onClick={() => nav('/app/connections?connect=1')}>Conectar conta</Button>
            : <Button variant="primary" iconRight={<I.arrow />} onClick={() => dispatchEvent(new Event('suypay:new-payment'))}>Criar cobrança</Button>}
        </section>
      )}

      {openDisputes > 0 && (
        <Notice tone="warn" action={<Button size="sm" onClick={() => nav('/app/disputes')}>Ver</Button>}>
          {openDisputes === 1 ? 'Um cliente pediu o dinheiro de volta.' : `${openDisputes} clientes pediram o dinheiro de volta.`} Responda antes do prazo.
        </Notice>
      )}

      <div className="stats">
        <div className="stat stat-hero"><span className="stat-label">Você vendeu</span><span className="stat-value">{t ? <CountUp value={t.gross} format={money} /> : <Skeleton h={30} w={150} />}</span><span className="stat-sub">{t?.paid_count ?? 0} vendas aprovadas</span></div>
        <div className="stat"><span className="stat-label">Cai na sua conta</span><span className="stat-value">{t ? <CountUp value={t.net} format={money} /> : <Skeleton h={30} w={120} />}</span><span className="stat-sub">já sem taxas e devoluções</span></div>
        <div className="stat"><span className="stat-label">Aprovação</span><span className="stat-value">{t ? <CountUp value={t.approval_rate} format={pct} /> : <Skeleton h={30} w={70} />}</span><span className="stat-sub">{t?.recovered_by_failover ? `${t.recovered_by_failover} salvas por outra conta` : `${t?.failed_count ?? 0} recusadas`}</span></div>
        <div className="stat"><span className="stat-label">Esperando pagamento</span><span className="stat-value">{t ? <CountUp value={t.pending} format={money} /> : <Skeleton h={30} w={120} />}</span><span className="stat-sub">Pix e boletos em aberto</span></div>
      </div>

      <Card title="Vendas por dia" subtitle="Separado pela conta que recebeu cada venda">
        {data ? <VolumeChart data={data.daily} start={range.start} end={range.end} /> : <Skeleton h={220} />}
      </Card>

      <div className="grid grid-main">
        <Card title="Últimas vendas" actions={<Button size="sm" variant="ghost" iconRight={<I.arrow />} onClick={() => nav('/app/payments')}>Ver todas</Button>} flush>
          {!recent ? <div className="card-body stack">{[1, 2, 3].map((i) => <Skeleton key={i} h={40} />)}</div>
            : !recent.data.length ? <Empty icon={<I.card />} title="Nenhuma venda ainda" text="Suas cobranças aparecem aqui assim que forem criadas." />
            : <ul className="plist">{recent.data.map((p: any) => <li key={p.id}><button type="button" onClick={() => nav(`/app/payments/${p.id}`)}><PaymentRow p={p} /></button></li>)}</ul>}
        </Card>
        <Card title="Por conta" subtitle="Quanto passou por cada uma" flush>
          {data?.by_provider?.length ? (
            <div className="shares">
              {data.by_provider.map((p: any) => {
                const share = data.totals.gross ? p.gross / data.totals.gross : 0
                return (
                  <div key={p.provider} className="share">
                    <div className="share-top"><Via provider={p.provider} /><span className="amount small">{money(p.gross)}</span></div>
                    <div className="share-bar"><i style={{ width: `${Math.max(2, share * 100)}%`, background: seriesVar(p.provider) }} /></div>
                    <div className="share-foot"><span>aprovação {pct(p.approval_rate)}</span><span>taxas {money(p.fees)}</span></div>
                  </div>
                )
              })}
            </div>
          ) : <div className="card-body muted small">Sem vendas no período.</div>}
        </Card>
      </div>
    </>
  )
}
