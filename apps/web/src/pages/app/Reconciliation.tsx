import { useState } from 'react'
import { Link } from '../../lib/router'
import { Amount, Via, MoreRows } from '../../components/bits'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date, money, STATUS_LABEL } from '../../lib/format'
import { can } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi, usePagedApi } from '../../lib/useApi'
import { Badge, Button, Card, DataList, DateRangePicker, Empty, Notice, PageHeader, PRESETS, useToast, type Range, SkeletonRows } from '../../ui'

const ISSUE: Record<string, string> = {
  status_mismatch: 'A situação estava diferente', fee_mismatch: 'A taxa real era outra', refund_mismatch: 'Havia devolução que a SuyPay não sabia', unreachable: 'A conta não respondeu', missing_at_provider: 'Não existe na conta',
}

/** Fees come in cents, situations as API codes ("pending"): show both the way the rest of the panel does */
const shown = (v: unknown) => typeof v === 'number' ? money(v) : STATUS_LABEL[String(v)] ?? String(v)

export function Reconciliation() {
  const s = useSession()
  const toast = useToast()
  const list = usePagedApi('/v1/reconciliation-runs')
  const { data, reload } = list
  const [run, setRun] = useState<any>(null)
  const [range, setRange] = useState<Range>(PRESETS[1].get())
  const [busy, setBusy] = useState(false)

  const go = async () => {
    setBusy(true)
    try {
      const r = await api('/v1/reconciliation-runs', { body: { start: range.start.toISOString(), end: new Date(range.end.getTime() + 864e5).toISOString() } })
      setRun(r); reload()
      toast(r.summary.issues ? `${r.summary.fixed} de ${r.summary.issues} diferenças corrigidas` : 'Tudo certo, nenhuma diferença')
    } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(false) }
  }
  const sum = (k: string) => run?.summary.providers.reduce((a: number, p: any) => a + p[k], 0) ?? 0

  return (
    <>
      <PageHeader title="Conferência" subtitle="A SuyPay compara cada venda com o que a conta registrou, corrige o que estiver diferente e mostra quanto você tem a receber. Isso roda sozinho todo dia."
        actions={can(s.org?.role, 'reconciliation.run') && <><DateRangePicker value={range} onChange={setRange} /><Button variant="primary" icon={<I.scale />} loading={busy} onClick={go}>Conferir agora</Button></>} />

      {run && (
        <>
          <div className="stats">
            <div className="stat"><span className="stat-label">Vendas conferidas</span><span className="stat-value">{run.summary.checked}</span></div>
            <div className="stat"><span className="stat-label">Diferenças</span><span className="stat-value">{run.summary.issues}</span><span className="stat-sub">{run.summary.fixed} corrigidas sozinhas</span></div>
            <div className="stat"><span className="stat-label">Vendido</span><span className="stat-value">{money(sum('gross'))}</span></div>
            <div className="stat"><span className="stat-label">A receber</span><span className="stat-value">{money(sum('net'))}</span><span className="stat-sub">taxas {money(sum('fees'))}</span></div>
          </div>
          <Card title="Quanto cada conta vai pagar" flush>
            <DataList rows={run.summary.providers} rowKey={(p: any) => p.provider} columns={[
              { key: 'p', label: 'Conta', render: (p: any) => <Via provider={p.provider} />, mobile: 'title' },
              { key: 'net', label: 'A receber', render: (p: any) => <Amount cents={p.net} />, align: 'right', mobile: 'meta' },
              { key: 'count', label: 'Vendas', render: (p: any) => p.count, align: 'right' },
              { key: 'gross', label: 'Vendido', render: (p: any) => money(p.gross), align: 'right' },
              { key: 'fees', label: 'Taxas', render: (p: any) => money(p.fees), align: 'right' },
              { key: 'ref', label: 'Devolvido', render: (p: any) => money(p.refunded), align: 'right' },
            ]} />
          </Card>
          {run.items.length === 0 ? <Notice tone="ok">Tudo bate. Nenhuma diferença entre a SuyPay e as suas contas.</Notice> : (
            <Card title="O que estava diferente" flush>
              <DataList rows={run.items} rowKey={(i: any) => i.payment_id + i.issue} columns={[
                { key: 'what', label: 'O quê', render: (i: any) => ISSUE[i.issue] ?? i.issue, mobile: 'title' },
                { key: 'fix', label: '', render: (i: any) => i.fixed ? <Badge tone="ok" dot>Corrigido</Badge> : <Badge tone="warn" dot>Olhe com calma</Badge>, mobile: 'meta' },
                { key: 'pay', label: 'Venda', render: (i: any) => <Link className="link mono small" to={`/app/payments/${i.payment_id}`}>{i.payment_id.slice(0, 14)}…</Link>, mobile: 'sub' },
                { key: 'acc', label: 'Conta', render: (i: any) => <Via provider={i.provider} /> },
                { key: 'was', label: 'Na SuyPay', render: (i: any) => <span className="small">{shown(i.suypay)}</span> },
                { key: 'is', label: 'Na conta', render: (i: any) => <span className="small ellipsis" style={{ maxWidth: 200, display: 'block' }}>{shown(i.provider_value)}</span> },
              ]} />
            </Card>
          )}
        </>
      )}

      <Card title="Conferências anteriores" flush>
        {!data ? <SkeletonRows /> : !data.data?.length ? <Empty icon={<I.scale />} title="Nenhuma conferência ainda" text="Faça a primeira agora. Depois disso, ela acontece todo dia de madrugada." /> : (
          <DataList rows={data.data} rowKey={(x: any) => x.id} onRow={async (x: any) => setRun(await api(`/v1/reconciliation-runs/${x.id}`))} columns={[
            { key: 'p', label: 'Período', render: (x: any) => `${date(x.period_start, false)} → ${date(x.period_end, false)}`, mobile: 'title' },
            { key: 'i', label: 'Diferenças', render: (x: any) => x.summary.issues ? <Badge tone="warn">{x.summary.issues}</Badge> : <Badge tone="ok">0</Badge>, mobile: 'meta' },
            { key: 'c', label: 'Vendas', render: (x: any) => x.summary.checked, align: 'right' },
            { key: 'w', label: 'Feita em', render: (x: any) => <span className="muted small">{date(x.created_at)}</span>, align: 'right', mobile: 'sub' },
          ]} />
        )}
      </Card>
      <MoreRows list={list} />
    </>
  )
}
