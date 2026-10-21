import { useState } from 'react'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Card, Dialog, Field, Input, Notice, Segmented, Skeleton, Textarea, useToast } from '../../ui'

/*
 * Proof of a sale: the delivery the merchant records (POST /v1/payments/:id/fulfillment) and the checklist of what
 * SuyPay can prove when the sale is contested (GET /v1/disputes/:id/proofs). Both feed the MED / chargeback defense
 * and the dossier sent with it (server/services/evidence.ts).
 */

const TYPE = { physical: 'Produto enviado', digital: 'Digital ou acesso', service: 'Serviço prestado' } as const
type Type = keyof typeof TYPE

/** "2026-10-21T14:30" from the datetime field → ISO with the browser's offset, as the API wants */
const toIso = (local: string) => (local ? new Date(local).toISOString() : undefined)
const toLocal = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

/** The delivery of a paid sale, on the payment's page */
export function DeliveryCard({ payment, onSaved }: { payment: any; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const f = payment.fulfillment
  const lines = f ? [
    TYPE[f.type as Type],
    f.carrier || f.tracking_code ? [f.carrier, f.tracking_code].filter(Boolean).join(' ') : null,
    f.delivered_at ? `Entregue em ${date(f.delivered_at)}` : null,
    f.access_granted_at ? `Acesso liberado em ${date(f.access_granted_at)}` : null,
    f.access_log?.length ? `${f.access_log.length} acesso(s) registrado(s)` : null,
    f.invoice_number ? `Nota fiscal ${f.invoice_number}` : null,
  ].filter(Boolean) : []
  return (
    <>
      <Card title="Entrega" subtitle={f ? 'Vai junto na defesa se o cliente contestar' : 'É a prova que mais pesa se o cliente abrir um MED ou chargeback'}
        actions={<Button size="sm" variant={f ? 'ghost' : 'secondary'} icon={f ? <I.edit /> : <I.plus />} onClick={() => setOpen(true)}>{f ? 'Editar' : 'Comprovar entrega'}</Button>}>
        {f ? <ul className="proof-lines">{lines.map((l) => <li key={l}><I.check />{l}</li>)}</ul>
          : <p className="muted small" style={{ margin: 0 }}>Registre o rastreio, a data de entrega, os acessos ou a nota fiscal.</p>}
      </Card>
      {open && <DeliveryDialog payment={payment} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onSaved() }} />}
    </>
  )
}

function DeliveryDialog({ payment, onClose, onSaved }: { payment: any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const f = payment.fulfillment ?? {}
  const [type, setType] = useState<Type>(f.type ?? 'physical')
  const [v, setV] = useState({
    carrier: f.carrier ?? '', tracking_code: f.tracking_code ?? '', tracking_url: f.tracking_url ?? '', delivered_at: toLocal(f.delivered_at), delivered_to: f.delivered_to ?? '',
    access_granted_at: toLocal(f.access_granted_at), invoice_number: f.invoice_number ?? '', invoice_url: f.invoice_url ?? '', customer_contact: f.customer_contact ?? '', notes: f.notes ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((cur) => ({ ...cur, [k]: e.target.value }))
  const save = async () => {
    setBusy(true); setError(null)
    const body = Object.fromEntries(Object.entries({
      type, ...v, delivered_at: toIso(v.delivered_at), access_granted_at: toIso(v.access_granted_at),
    }).filter(([, x]) => x !== '' && x != null))
    try { await api(`/v1/payments/${payment.id}/fulfillment`, { method: 'POST', body }); toast('Entrega registrada'); onSaved() }
    catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="Comprovar entrega" description="Só o que você consegue provar: a SuyPay coloca na defesa e no dossiê da venda, nunca inventa."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} onClick={save}>Salvar entrega</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      <Segmented block value={type} onChange={setType} options={(Object.keys(TYPE) as Type[]).map((k) => ({ value: k, label: TYPE[k] }))} />
      {type === 'physical' && <>
        <div className="grid-2">
          <Field label="Transportadora" optional><Input value={v.carrier} onChange={set('carrier')} placeholder="Correios" /></Field>
          <Field label="Código de rastreio" optional><Input value={v.tracking_code} onChange={set('tracking_code')} placeholder="AA123456789BR" /></Field>
        </div>
        <Field label="Link do rastreio" optional><Input value={v.tracking_url} onChange={set('tracking_url')} placeholder="https://…" inputMode="url" /></Field>
        <div className="grid-2">
          <Field label="Entregue em" optional><Input type="datetime-local" value={v.delivered_at} onChange={set('delivered_at')} /></Field>
          <Field label="Recebido por" optional><Input value={v.delivered_to} onChange={set('delivered_to')} placeholder="Nome de quem assinou" /></Field>
        </div>
      </>}
      {type !== 'physical' && <Field label={type === 'digital' ? 'Acesso liberado em' : 'Serviço prestado em'} optional hint={type === 'digital' ? 'Os acessos do cliente (aulas vistas, downloads) vão pela API, em access_log.' : undefined}>
        <Input type="datetime-local" value={v.access_granted_at} onChange={set('access_granted_at')} />
      </Field>}
      <div className="grid-2">
        <Field label="Nota fiscal" optional><Input value={v.invoice_number} onChange={set('invoice_number')} placeholder="Número" /></Field>
        <Field label="Link da nota" optional><Input value={v.invoice_url} onChange={set('invoice_url')} placeholder="https://…" inputMode="url" /></Field>
      </div>
      <Field label="Contato com o cliente" optional hint="Ex.: confirmou o recebimento pelo WhatsApp em 14/10."><Textarea value={v.customer_contact} onChange={set('customer_contact')} style={{ minHeight: 64 }} /></Field>
    </Dialog>
  )
}

/** What the contested sale proves, one line each, with the dossier that goes as the proof link */
export function ProofList({ disputeId }: { disputeId: string }) {
  const { data } = useApi(`/v1/disputes/${disputeId}/proofs`)
  if (!data) return <div className="skel-rows" aria-busy="true">{[1, 2, 3, 4].map((i) => <div key={i} className="skel-row" style={{ minHeight: 44, justifyContent: 'flex-start' }}><Skeleton h={18} w={18} r={99} /><span className="skel-row-main"><Skeleton h={12} w={`${30 + i * 9}%`} /></span></div>)}</div>
  const have = data.proofs.filter((p: any) => p.ok).length
  return (
    <div className="proofs" data-flow>
      <div className="proofs-head"><span className="small"><b>Provas</b> · {have} de {data.proofs.length}</span><Badge tone="neutral">{data.ground_label}</Badge></div>
      <ul className="proof-list">
        {data.proofs.map((p: any) => <li key={p.key} className={p.ok ? 'is-ok' : ''}>
          <span className="proof-ic">{p.ok ? <I.check /> : <I.minus />}</span>
          <span><b>{p.label}</b>{p.ok ? p.detail && <small>{p.detail}</small> : p.tip && <small>{p.tip}</small>}</span>
        </li>)}
      </ul>
      {data.rule && <p className="proof-rule small">{data.rule}</p>}
      <a className="link small" href={data.dossier_url} target="_blank" rel="noreferrer">Abrir o dossiê da venda <I.external /></a>
    </div>
  )
}
