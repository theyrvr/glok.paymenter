import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Amount, Via } from '../../components/bits'
import { I } from '../../components/icons'
import { useAccounts } from '../../lib/accounts'
import { api } from '../../lib/api'
import { date, DISPUTE_STATUS_LABEL, money } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Card, DataList, Dialog, Empty, Field, Notice, PageHeader, Segmented, Skeleton, Textarea, useToast, type Tone } from '../../ui'

const TONE: Record<string, Tone> = { open: 'bad', under_review: 'warn', won: 'ok', lost: 'neutral', canceled: 'neutral' }
const DisputeStatus = ({ status }: { status: string }) => <Badge tone={TONE[status] ?? 'neutral'} dot>{DISPUTE_STATUS_LABEL[status] ?? status}</Badge>
const KIND = { med: 'MED (Pix)', chargeback: 'Chargeback (cartão)' } as Record<string, string>
const FILTERS = [{ value: 'open', label: 'Em aberto' }, { value: '', label: 'Todas' }, { value: 'won', label: 'Ganhas' }, { value: 'lost', label: 'Perdidas' }]

/** Days left to answer, said plainly */
function deadline(due: string | null) {
  if (!due) return null
  const days = Math.ceil((new Date(due).getTime() - Date.now()) / 86400_000)
  return days < 0 ? 'Prazo encerrado' : days === 0 ? 'Responda hoje' : days === 1 ? 'Falta 1 dia' : `Faltam ${days} dias`
}

export function Disputes() {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState('open')
  const { data, reload } = useApi(`/v1/disputes?limit=100${status ? `&status=${status}` : ''}`)
  const { list } = useAccounts()
  const [answer, setAnswer] = useState<any>(null)

  useEffect(() => {
    const id = params.get('open')
    if (id && data) {
      const d = data.data.find((x: any) => x.id === id)
      if (d) setAnswer(d)
      params.delete('open'); setParams(params, { replace: true })
    }
  }, [params, data, setParams])

  const canAnswer = (d: any) => ['open', 'under_review'].includes(d.status) && list.find((a: any) => a.id === d.provider_account_id || a.provider === d.provider)?.caps?.dispute_evidence

  return (
    <>
      <PageHeader title="Contestações" subtitle="Quando um cliente pede o dinheiro de volta: MED no Pix e chargeback no cartão. Responda antes do prazo para não perder a venda." />
      <Segmented value={status} onChange={setStatus} options={FILTERS} />
      <Card flush>
        {!data ? <div className="card-body stack">{[1, 2, 3].map((i) => <Skeleton key={i} h={36} />)}</div>
          : !data.data.length ? (
            <Empty icon={<I.shield />} title={status === 'open' ? 'Nenhuma contestação em aberto' : 'Nada aqui'} text="Quando uma conta avisar que um cliente contestou um pagamento, ele aparece aqui com o prazo para responder." />
          ) : (
            <DataList rows={data.data} rowKey={(d: any) => d.id} onRow={(d: any) => (canAnswer(d) ? setAnswer(d) : d.payment && nav(`/app/payments/${d.payment.id}`))} columns={[
              { key: 'amount', label: 'Valor', render: (d: any) => <Amount cents={d.amount ?? d.payment?.amount} />, mobile: 'title' },
              { key: 'status', label: 'Situação', render: (d: any) => <DisputeStatus status={d.status} />, mobile: 'meta' },
              { key: 'kind', label: 'Tipo', render: (d: any) => <span className="small">{KIND[d.kind]}</span>, mobile: 'sub' },
              { key: 'customer', label: 'Cliente', render: (d: any) => <span className="ellipsis" style={{ maxWidth: 180, display: 'block' }}>{d.payment?.customer_name ?? '—'}</span>, mobile: 'sub' },
              { key: 'due', label: 'Prazo', render: (d: any) => ['open', 'under_review'].includes(d.status) && d.due_at ? <span className="small">{deadline(d.due_at)}</span> : <span className="muted small">—</span>, mobile: 'sub' },
              { key: 'via', label: 'Conta', render: (d: any) => <Via provider={d.provider} /> },
            ]} />
          )}
      </Card>
      <Notice tone="neutral" icon={<I.book />}>
        Pelo Glok você responde contestações do Stripe e da Woovi. Nas outras contas, o aviso chega aqui e a resposta é feita no painel delas.
      </Notice>
      {answer && <AnswerDialog dispute={answer} onClose={() => setAnswer(null)} onDone={() => { setAnswer(null); reload() }} />}
    </>
  )
}

function AnswerDialog({ dispute, onClose, onDone }: { dispute: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const nav = useNavigate()
  const [text, setText] = useState('')
  const [urls, setUrls] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    setBusy(true); setError(null)
    try {
      await api(`/v1/disputes/${dispute.id}/evidence`, { body: { text, urls: urls.split(/\s+/).filter(Boolean) } })
      toast('Defesa enviada'); onDone()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="Responder contestação" description={`${KIND[dispute.kind]} de ${money(dispute.amount ?? dispute.payment?.amount)}${dispute.reason ? ` · motivo: ${dispute.reason}` : ''}`}
      footer={<><Button variant="ghost" onClick={() => dispute.payment && nav(`/app/payments/${dispute.payment.id}`)}>Ver pagamento</Button><Button variant="primary" loading={busy} disabled={text.trim().length < 10} onClick={submit}>Enviar defesa</Button></>}>
      {error && <Notice tone="bad" icon={<I.x />}>{error}</Notice>}
      {dispute.due_at && <Notice tone="warn" icon={<I.alert />}>{deadline(dispute.due_at)} (até {date(dispute.due_at)}).</Notice>}
      <Field label="Por que a venda é legítima" hint="Conte o que foi vendido, quando foi entregue e como o cliente confirmou. Seja direto.">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex.: O cliente comprou o plano anual em 12/10, acessou o produto 8 vezes e recebeu a nota fiscal por e-mail." style={{ fontFamily: 'var(--font)' }} />
      </Field>
      <Field label="Links das provas" optional hint="Nota fiscal, comprovante de entrega, conversa. Um link público por linha.">
        <Textarea value={urls} onChange={(e) => setUrls(e.target.value)} placeholder="https://…" style={{ minHeight: 72 }} />
      </Field>
    </Dialog>
  )
}
