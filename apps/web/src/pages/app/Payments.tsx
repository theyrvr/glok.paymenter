import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAppNavigate as useNavigate } from '../../lib/router'
import { Amount, Method, PaymentRow, Via } from '../../components/bits'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date } from '../../lib/format'
import { useFreshRows } from '../../lib/live'
import { useApi } from '../../lib/useApi'
import { Button, Card, DataList, Empty, Input, PageHeader, Segmented, Select, Skeleton, Status, useIsMobile, useToast } from '../../ui'

const FILTERS = [
  { value: '', label: 'Todas' }, { value: 'succeeded', label: 'Pagas' }, { value: 'open', label: 'Em aberto' },
  { value: 'failed', label: 'Recusadas' }, { value: 'refunded', label: 'Devolvidas' },
]

export function Payments() {
  const nav = useNavigate()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const status = params.get('status') ?? ''
  const [q, setQ] = useState(params.get('q') ?? '')
  const [debounced, setDebounced] = useState(q)
  useEffect(() => { const t = setTimeout(() => setDebounced(q), 250); return () => clearTimeout(t) }, [q])
  const qs = new URLSearchParams({ limit: '30', ...(status && { status }), ...(debounced && { q: debounced }) }).toString()
  const [more, setMore] = useState(false)
  const [paged, setPaged] = useState(false)
  useEffect(() => setPaged(false), [qs])
  // a refresh would drop the pages loaded with "Mostrar mais", so it stays still once you page
  const { data, loading, setData } = useApi(`/v1/payments?${qs}`, [], { live: !paged })
  const mobile = useIsMobile()
  const fresh = useFreshRows<any>(data?.data, (p) => p.id, (p) => `${p.status}:${p.amount_refunded}`, `${qs}:${paged}`)
  const setStatus = (v: string) => { const p = new URLSearchParams(params); v ? p.set('status', v) : p.delete('status'); setParams(p, { replace: true }) }

  const loadMore = async () => {
    setMore(true)
    const next = await api(`/v1/payments?${qs}&starting_after=${data.data.at(-1).id}`)
    setData({ ...next, data: [...data.data, ...next.data] })
    setPaged(true)
    setMore(false)
  }
  const copyLink = async (url: string) => {
    try { await navigator.clipboard.writeText(url); toast('Link de pagamento copiado') }
    catch { toast('Não foi possível copiar o link. Abra a cobrança para compartilhar.', 'bad') }
  }

  return (
    <>
      <PageHeader title="Pagamentos" subtitle="Todas as suas cobranças, de todas as contas." actions={<Button variant="primary" icon={<I.plus />} onClick={() => dispatchEvent(new Event('suypay:new-payment'))}>Nova cobrança</Button>} />
      <div className="stack" style={{ gap: 12 }}>
        <Input prefix={<I.search />} placeholder="Buscar cliente, pedido ou código" value={q} onChange={(e) => setQ(e.target.value)} suffix={q && <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => setQ('')} aria-label="Limpar"><I.x width={14} /></button>} />
        {/* five filters don't fit a phone in one row: a select there, tabs from 640px */}
        {mobile
          ? <Select block label="Mostrar" value={status} onChange={setStatus} options={FILTERS} />
          : <Segmented value={status} onChange={setStatus} options={FILTERS} />}
      </div>
      <Card flush>
        {loading && !data ? (
          <div className="card-body stack">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={36} />)}</div>
        ) : !data?.data.length ? (
          <Empty icon={<I.card />} title={debounced || status ? 'Nada encontrado' : 'Nenhuma cobrança ainda'} text={debounced || status ? 'Tente outro filtro ou outra busca.' : 'Crie a primeira e ela aparece aqui na hora.'}
            action={!debounced && !status && <Button variant="primary" onClick={() => dispatchEvent(new Event('suypay:new-payment'))}>Criar cobrança</Button>} />
        ) : (
          <DataList rows={data.data} rowKey={(p: any) => p.id} fresh={fresh} onRow={(p: any) => nav(`/app/payments/${p.id}`)} card={(p: any) => <PaymentRow p={p} />}
            cardAction={(p: any) => p.payment_url && ['requires_method', 'pending', 'processing'].includes(p.status) ? <div className="dl-card-action"><Button size="sm" variant="ghost" icon={<I.link />} onClick={() => copyLink(p.payment_url)}>Copiar link de pagamento</Button></div> : null}
            columns={[
            { key: 'amount', label: 'Valor', render: (p: any) => <Amount cents={p.amount} />, mobile: 'title' },
            { key: 'status', label: 'Situação', render: (p: any) => <Status status={p.status} />, mobile: 'meta' },
            { key: 'customer', label: 'Cliente', render: (p: any) => <div style={{ maxWidth: 220 }}><div className="ellipsis" style={{ color: 'var(--text)' }}>{p.customer?.name}</div><div className="xs muted ellipsis">{p.description ?? p.customer?.email ?? ''}</div></div>, mobile: 'sub' },
            { key: 'method', label: 'Forma', render: (p: any) => <Method method={p.method} only={p.payment_methods} />, mobile: 'sub' },
            { key: 'link', label: 'Link', render: (p: any) => p.payment_url && ['requires_method', 'pending', 'processing'].includes(p.status) ? <Button size="sm" variant="ghost" icon={<I.link />} onClick={(e) => { e.stopPropagation(); void copyLink(p.payment_url) }}>Copiar link</Button> : <span className="muted">—</span>, mobile: 'hide' },
            { key: 'via', label: 'Recebido por', render: (p: any) => <Via provider={p.provider} /> },
            { key: 'date', label: 'Data', render: (p: any) => <span className="muted small">{date(p.created_at)}</span>, align: 'right', mobile: 'sub' },
          ]} />
        )}
      </Card>
      {data?.has_more && <Button onClick={loadMore} loading={more} style={{ alignSelf: 'center' }}>Mostrar mais</Button>}
    </>
  )
}
