import { useEffect, useState } from 'react'
import { Amount, MoreRows } from '../../components/bits'
import { I } from '../../components/icons'
import { date } from '../../lib/format'
import { usePagedApi } from '../../lib/useApi'
import { Avatar, Card, DataList, Empty, Input, PageHeader, Skeleton } from '../../ui'

export function Customers() {
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState(q)
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t) }, [q])
  // the search runs on the server: with pages, filtering only what is on screen would miss everyone further down
  const list = usePagedApi(`/v1/customers?limit=50${debounced ? `&q=${encodeURIComponent(debounced)}` : ''}`)
  const data = list.data
  const rows = data?.data ?? []
  return (
    <>
      <PageHeader title="Clientes" subtitle="Quem já comprou de você. O mesmo CPF ou CNPJ conta como um cliente só, venha por qual conta vier." />
      <Input prefix={<I.search />} placeholder="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} />
      <Card flush>
        {!data ? <div className="card-body stack">{[1, 2, 3].map((i) => <Skeleton key={i} h={36} />)}</div>
          : !rows.length ? <Empty icon={<I.users />} title={q ? 'Ninguém encontrado' : 'Nenhum cliente ainda'} text={q ? undefined : 'Eles aparecem aqui a partir da primeira cobrança.'} />
          : <DataList rows={rows} rowKey={(c: any) => c.id} columns={[
              { key: 'name', label: 'Cliente', render: (c: any) => <span className="row" style={{ gap: 10 }}><Avatar name={c.name} size={28} /><span style={{ minWidth: 0 }}><span className="strong ellipsis" style={{ display: 'block' }}>{c.name}</span><span className="xs muted">{c.email ?? ''}</span></span></span>, mobile: 'title' },
              { key: 'total', label: 'Já pagou', render: (c: any) => <Amount cents={c.total} />, align: 'right', mobile: 'meta' },
              { key: 'doc', label: 'Documento', render: (c: any) => <span className="mono small">{c.document ?? '—'}</span> },
              { key: 'n', label: 'Compras', render: (c: any) => c.payments, align: 'right' },
              { key: 'since', label: 'Cliente desde', render: (c: any) => <span className="muted small">{date(c.created_at, false)}</span>, align: 'right' },
            ]} />}
      </Card>
      <MoreRows list={list} />
    </>
  )
}
