import { useState } from 'react'
import { Link } from '../../lib/router'
import { Via, MoreRows } from '../../components/bits'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date } from '../../lib/format'
import { EVENT_LABEL, EVENTS } from '../../lib/events'
import { useApi, usePagedApi } from '../../lib/useApi'
import { Card, DataList, Dialog, Empty, PageHeader, Select, SkeletonRows } from '../../ui'

const TYPES = [{ value: '', label: 'Todos os eventos' }, ...EVENTS]

export function Events() {
  const [type, setType] = useState('')
  const list = usePagedApi(`/v1/events?limit=50${type ? `&type=${type}` : ''}`)
  const { data } = list
  const [open, setOpen] = useState<any>(null)
  return (
    <>
      <PageHeader title="Eventos" subtitle="Tudo que aconteceu, na ordem, já no formato da SuyPay." actions={<Select value={type} onChange={setType} options={TYPES} label="Filtrar" />} />
      <Card flush>
        {!data ? <SkeletonRows n={6} /> : !data.data?.length ? <Empty icon={<I.layers />} title="Nada por aqui" text="Os eventos aparecem quando suas cobranças mudam de situação." /> : (
          <DataList rows={data.data} rowKey={(e: any) => e.id} onRow={async (e: any) => setOpen(await api(`/v1/events/${e.id}`))} columns={[
            { key: 't', label: 'Evento', render: (e: any) => <span><span className="small strong">{EVENT_LABEL[e.type] ?? e.type}</span><span className="mono xs muted" style={{ display: 'block' }}>{e.type}</span></span>, mobile: 'title' },
            { key: 'w', label: 'Quando', render: (e: any) => <span className="muted small">{date(e.created_at)}</span>, align: 'right', mobile: 'meta' },
            { key: 'v', label: 'Conta', render: (e: any) => <Via provider={e.provider} />, mobile: 'sub' },
            { key: 'p', label: 'Pagamento', render: (e: any) => e.payment_id ? <Link className="link mono small" to={`/app/payments/${e.payment_id}`} onClick={(x) => x.stopPropagation()}>{e.payment_id.slice(0, 14)}…</Link> : <span className="muted">—</span> },
          ]} />
        )}
      </Card>
      <MoreRows list={list} />
      <Dialog open={!!open} onClose={() => setOpen(null)} size="lg" title={<span className="mono">{open?.type}</span>} description="O que o seu sistema recebe neste aviso">
        <pre className="code" style={{ maxHeight: 360 }}>{JSON.stringify({ ...open, raw: undefined, provider: undefined }, null, 2)}</pre>
        {open?.raw && <details><summary className="small muted">Ver o original que a conta mandou</summary><pre className="code" style={{ marginTop: 10, maxHeight: 240 }}>{JSON.stringify(open.raw, null, 2)}</pre></details>}
      </Dialog>
    </>
  )
}
