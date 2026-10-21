import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAppNavigate as useNavigate } from '../../lib/router'
import { Amount, Via, MoreRows } from '../../components/bits'
import { I } from '../../components/icons'
import { useAccounts } from '../../lib/accounts'
import { api } from '../../lib/api'
import { date, DISPUTE_STATUS_LABEL, money } from '../../lib/format'
import { useFreshRows } from '../../lib/live'
import { useCan } from '../../lib/perms'
import { useApi, usePagedApi } from '../../lib/useApi'
import { Badge, Button, Card, DataList, Dialog, Empty, Field, Notice, PageHeader, providerName, Segmented, Skeleton, Textarea, useToast, type Tone } from '../../ui'
import { ProofList } from './Proofs'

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
  const rows = usePagedApi(`/v1/disputes?limit=50${status ? `&status=${status}` : ''}`)
  const { data, reload } = rows
  const { list } = useAccounts()
  const [answer, setAnswer] = useState<any>(null)
  const [draft, setDraft] = useState<any>(null)
  const can = useCan()
  const fresh = useFreshRows<any>(data?.data, (d) => d.id, (d) => d.status, status)
  // accounts that report MED only when asked (Efí) are asked as the page opens; the server limits it to once a minute
  const polled = list.some((a: any) => a.caps?.disputes_polled)
  useEffect(() => { if (polled) api('/v1/disputes/sync', { method: 'POST' }).then((r) => r?.found && reload()).catch(() => null) }, [polled]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const id = params.get('open')
    if (id && data) {
      const d = data.data.find((x: any) => x.id === id)
      if (d) setAnswer(d)
      params.delete('open'); setParams(params, { replace: true })
    }
  }, [params, data, setParams])

  const accountOf = (d: any) => list.find((a: any) => a.id === d.provider_account_id) ?? list.find((a: any) => a.provider === d.provider)
  const canAnswer = (d: any) => can('disputes.respond') && ['open', 'under_review'].includes(d.status) && !d.evidence_sent_at && !!accountOf(d)?.caps?.dispute_evidence
  // how each connected account deals with MED, so nobody waits for an alert that never comes
  const providersHere = [...new Map(list.map((a: any) => [a.provider, a])).values()].filter((a: any) => a.provider !== 'sandbox')
  const answerHere = providersHere.filter((a: any) => a.caps?.dispute_evidence).map((a: any) => providerName(a.provider))
  const alertOnly = providersHere.filter((a: any) => a.caps?.disputes && !a.caps?.dispute_evidence)
  const elsewhere = providersHere.filter((a: any) => !a.caps?.disputes && a.caps?.disputes_note)

  return (
    <>
      <PageHeader title="Contestações" subtitle="Quando um cliente pede o dinheiro de volta: MED no Pix e chargeback no cartão. Toda contestação ganha uma defesa com as provas da venda e as regras do Banco Central, enviada sozinha quando a conta aceita." />
      <Segmented value={status} onChange={setStatus} options={FILTERS} />
      <Card flush>
        {!data ? <div className="card-body stack">{[1, 2, 3].map((i) => <Skeleton key={i} h={36} />)}</div>
          : !data.data.length ? (
            <Empty icon={<I.shield />} title={status === 'open' ? 'Nenhuma contestação em aberto' : 'Nada aqui'} text="Quando uma conta avisar que um cliente contestou um pagamento, ele aparece aqui com o prazo para responder." />
          ) : (
            <DataList rows={data.data} rowKey={(d: any) => d.id} fresh={fresh} onRow={(d: any) => (canAnswer(d) ? setAnswer(d) : d.auto_defense?.text || d.auto_defense?.contest ? setDraft(d) : d.payment && nav(`/app/payments/${d.payment.id}`))} columns={[
              { key: 'amount', label: 'Valor', render: (d: any) => <Amount cents={d.amount ?? d.payment?.amount} />, mobile: 'title' },
              { key: 'status', label: 'Situação', render: (d: any) => <span className="row" style={{ gap: 6 }}><DisputeStatus status={d.status} />{d.auto_defense?.sent && <Badge tone="info">Defesa enviada</Badge>}{d.status === 'lost' && d.auto_defense?.contest && <Badge tone="warn">Dá para contestar</Badge>}</span>, mobile: 'meta' },
              { key: 'kind', label: 'Tipo', render: (d: any) => <span className="small">{KIND[d.kind]}</span>, mobile: 'sub' },
              { key: 'customer', label: 'Cliente', render: (d: any) => <span className="ellipsis" style={{ maxWidth: 180, display: 'block' }}>{d.payment?.customer_name ?? '—'}</span>, mobile: 'sub' },
              { key: 'due', label: 'Prazo', render: (d: any) => ['open', 'under_review'].includes(d.status) && d.due_at ? <span className="small">{deadline(d.due_at)}</span> : <span className="muted small">—</span>, mobile: 'sub' },
              { key: 'via', label: 'Conta', render: (d: any) => <Via provider={d.provider} /> },
            ]} />
          )}
      </Card>
      <MoreRows list={rows} />
      {providersHere.length > 0 && <Card title="Como cada conta trata contestações">
        <ul className="dispute-how">
          {answerHere.length > 0 && <li><Badge tone="ok" dot>Responde aqui</Badge><span>{answerHere.join(', ')}: o aviso chega na hora e a defesa sai daqui da SuyPay.</span></li>}
          {alertOnly.map((a: any) => <li key={a.provider}><Badge tone="info" dot>Aviso aqui</Badge><span>{a.caps.disputes_note ?? `${providerName(a.provider)} avisa a contestação; a defesa é feita no painel dela.`}</span></li>)}
          {elsewhere.map((a: any) => <li key={a.provider}><Badge dot>No painel da conta</Badge><span>{a.caps.disputes_note}</span></li>)}
        </ul>
      </Card>}
      {draft && <DraftDialog dispute={draft} provider={providerName(draft.provider)} onClose={() => setDraft(null)} />}
      {answer && <AnswerDialog dispute={answer} rules={accountOf(answer)?.caps?.dispute_evidence} provider={providerName(answer.provider)} onClose={() => setAnswer(null)} onDone={() => { setAnswer(null); reload() }} />}
    </>
  )
}

function AnswerDialog({ dispute, rules, provider, onClose, onDone }: { dispute: any; rules?: { links: 'required' | 'optional' | 'none'; minText?: number; maxText?: number }; provider: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const nav = useNavigate()
  const ai = dispute.auto_defense
  const [text, setText] = useState<string>(ai?.text ?? '')
  const [urls, setUrls] = useState<string>((ai?.urls ?? []).join('\n'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // each account has its own rules; Wyvi and Efí take text only, Woovi and ClownPay need proof links
  const min = Math.max(10, rules?.minText ?? 10)
  const max = rules?.maxText ?? 5000
  const links = rules?.links ?? 'optional'
  const urlList = urls.split(/\s+/).filter(Boolean)
  const len = text.trim().length
  const ready = len >= min && len <= max && (links !== 'required' || urlList.length > 0)
  const submit = async () => {
    setBusy(true); setError(null)
    try {
      await api(`/v1/disputes/${dispute.id}/evidence`, { body: { text, urls: links === 'none' ? [] : urlList } })
      toast('Defesa enviada'); onDone()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="Responder contestação" description={`${KIND[dispute.kind]} de ${money(dispute.amount ?? dispute.payment?.amount)}${dispute.reason ? ` · motivo: ${dispute.reason}` : ''}`}
      footer={<><Button variant="ghost" onClick={() => dispute.payment && nav(`/app/payments/${dispute.payment.id}`)}>Ver pagamento</Button><Button variant="primary" loading={busy} disabled={!ready} onClick={submit}>Enviar defesa</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      {dispute.due_at && <Notice tone="warn">{deadline(dispute.due_at)} (até {date(dispute.due_at)}).</Notice>}
      {ai?.text && <Notice tone="info">{ai.by === 'ai' ? 'A IA escreveu' : 'A SuyPay escreveu'} esta defesa com as provas da venda{ai.error ? `, mas o envio falhou: ${ai.error}` : ''}. Confira, complete com o que só você sabe e envie.</Notice>}
      <ProofList disputeId={dispute.id} />
      <Field label="Por que a venda é legítima" hint={<>Conte o que foi vendido, quando foi entregue e para quem, com número do pedido, nota ou rastreio. <span className={len > max ? 'is-bad' : undefined}>{len}/{max}</span>{len < min && ` · mínimo ${min}`}</>}>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={max + 200} placeholder="Ex.: Plano anual comprado em 12/10 (pedido 4471), acessado 8 vezes. Nota fiscal 1234 enviada ao e-mail do cliente no mesmo dia." style={{ fontFamily: 'var(--font)' }} />
      </Field>
      {links === 'none'
        ? <Notice tone="neutral">{provider} não aceita links nem anexos na defesa: descreva as provas no texto. Se pedirem documentos, eles chegam pelo atendimento da {provider}.</Notice>
        : <Field label="Links das provas" optional={links !== 'required'} hint={links === 'required' ? `${provider} pede pelo menos um link público: nota fiscal, comprovante de entrega, conversa. Um por linha.` : 'Nota fiscal, comprovante de entrega, conversa. Um link público por linha.'}>
          <Textarea value={urls} onChange={(e) => setUrls(e.target.value)} placeholder="https://…" style={{ minHeight: 72 }} />
        </Field>}
    </Dialog>
  )
}

/** The AI's defense for an account that only takes it in its own panel: read, copy, paste there */
function DraftDialog({ dispute, provider, onClose }: { dispute: any; provider: string; onClose: () => void }) {
  const toast = useToast()
  const nav = useNavigate()
  const ai = dispute.auto_defense
  // a lost MED: what to send now is the contest (80 days from the return), not the old defense
  const contest = dispute.status === 'lost' ? ai.contest : null
  const text = contest?.text ?? ai.text
  const urls: string[] = contest?.urls ?? ai.urls ?? []
  const copy = () => navigator.clipboard.writeText([text, ...urls].join('\n\n')).then(() => toast(contest ? 'Contestação copiada' : 'Defesa copiada'))
  return (
    <Dialog open onClose={onClose} title={contest ? 'Contestar a devolução' : ai.by === 'ai' ? 'Defesa escrita pela IA' : 'Defesa da venda'} description={`${KIND[dispute.kind]} de ${money(dispute.amount ?? dispute.payment?.amount)}${dispute.reason ? ` · motivo: ${dispute.reason}` : ''}`}
      footer={<><Button variant="ghost" onClick={() => dispute.payment && nav(`/app/payments/${dispute.payment.id}`)}>Ver pagamento</Button><Button variant="primary" icon={<I.copy />} onClick={copy}>{contest ? 'Copiar contestação' : 'Copiar defesa'}</Button></>}>
      {contest ? <Notice tone="warn">O dinheiro voltou para o cliente, mas uma venda legítima pode ser contestada em até 80 dias da devolução (Instrução Normativa BCB 766/2026). Envie este texto ao atendimento da {provider} até {date(contest.until, false)}.</Notice>
        : ai.sent ? <Notice tone="ok">Enviada para a {provider} em {date(ai.at)}.</Notice>
        : <Notice tone="warn">{ai.note ?? ai.error ?? `Envie este texto pelo painel da ${provider}.`}{dispute.due_at && ` ${deadline(dispute.due_at)}.`}</Notice>}
      <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{text}</p>
      {urls.length > 0 && <p className="small muted" style={{ overflowWrap: 'anywhere' }}>{urls.join(' · ')}</p>}
      <ProofList disputeId={dispute.id} />
    </Dialog>
  )
}
