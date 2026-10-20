import { useState } from 'react'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date } from '../../lib/format'
import { EVENT_GROUPS, EVENT_LABEL } from '../../lib/events'
import { can } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Card, Checkbox, Copy, DataList, Dialog, Empty, Field, Input, Notice, PageHeader, Select, Switch, useConfirm, useToast, SkeletonRows } from '../../ui'

export function Webhooks() {
  const s = useSession()
  const { data, reload } = useApi('/v1/webhook-endpoints')
  const [create, setCreate] = useState(false)
  const [open, setOpen] = useState<any>(null)
  const admin = can(s.org?.role, 'developers.manage')
  const keys = useApi('/v1/api-keys')
  const keyName = (src: string | null) => src && (keys.data?.data ?? []).find((k: any) => `key:${k.id}` === src)?.name
  return (
    <>
      <PageHeader title="Webhooks" subtitle="Avise o seu sistema na hora em que algo acontece, sempre no mesmo formato, seja qual for a conta que recebeu."
        actions={admin && <Button variant="primary" icon={<I.plus />} onClick={() => setCreate(true)}>Adicionar endereço</Button>} />
      <Card flush>
        {!data ? <SkeletonRows /> : !data.data?.length ? <Empty icon={<I.zap />} title="Nenhum endereço" text="Adicione a URL do seu sistema para receber “pagamento recebido”, “devolvido” e outros avisos." action={admin && <Button variant="primary" onClick={() => setCreate(true)}>Adicionar endereço</Button>} /> : (
          <DataList rows={data.data} rowKey={(e: any) => e.id} onRow={setOpen} columns={[
            { key: 'u', label: 'Endereço', render: (e: any) => <span className="mono small ellipsis" style={{ maxWidth: 360, display: 'block' }}>{e.url}</span>, mobile: 'title' },
            { key: 's', label: 'Situação', render: (e: any) => e.enabled ? <Badge tone="ok" dot>Ativo</Badge> : <Badge>Pausado</Badge>, mobile: 'meta' },
            { key: 'e', label: 'Avisos', render: (e: any) => <span className="muted small">{e.events.includes('*') ? 'Todos' : `${e.events.length} tipos`}{e.only_source && ` · só da chave ${keyName(e.only_source) ?? 'removida'}`}</span>, mobile: 'sub' },
            { key: 'f', label: 'Falhas', render: (e: any) => e.failed_count ? <Badge tone="bad">{e.failed_count}</Badge> : <span className="muted">0</span>, align: 'right', mobile: 'sub' },
          ]} />
        )}
      </Card>
      {create && <CreateEndpoint keys={(keys.data?.data ?? []).filter((k: any) => !k.revoked_at)} onClose={() => setCreate(false)} onDone={() => { setCreate(false); reload() }} />}
      {open && <EndpointDialog endpoint={open} admin={admin} onClose={() => setOpen(null)} onChange={() => { setOpen(null); reload() }} />}
    </>
  )
}

function CreateEndpoint({ keys, onClose, onDone }: { keys: any[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [url, setUrl] = useState('https://')
  const [source, setSource] = useState<string>('')
  const [all, setAll] = useState(true)
  const [events, setEvents] = useState<string[]>(['payment.succeeded'])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true); setError(null)
    try { await api('/v1/webhook-endpoints', { body: { url, events: all ? ['*'] : events, only_source: source || null } }); toast('Endereço adicionado'); onDone() }
    catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="Novo endereço" footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!all && !events.length} onClick={save}>Adicionar</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="URL do seu sistema" hint="Precisa começar com https://"><Input className="mono" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus /></Field>
      {keys.length > 0 && <Field label="De quais cobranças" hint={source ? 'Só avisos das cobranças criadas por essa chave: cada bot recebe o que é dele.' : 'Avisos de todas as cobranças da empresa.'}>
        <Select block value={source} onChange={setSource} options={[{ value: '', label: 'Todas as cobranças' }, ...keys.map((k) => ({ value: `key:${k.id}`, label: `Só da chave ${k.name} (${k.mode === 'live' ? 'real' : 'teste'})` }))]} />
      </Field>}
      <div className="row" style={{ justifyContent: 'space-between' }}><span className="strong small">Receber todos os avisos</span><Switch checked={all} onChange={setAll} /></div>
      {!all && (
        <div className="stack" style={{ gap: 14 }}>
          {EVENT_GROUPS.map((g) => (
            <div key={g.group} className="stack" style={{ gap: 2 }}>
              <span className="xs muted strong">{g.group}</span>
              {g.events.map((ev) => <Checkbox key={ev.value} checked={events.includes(ev.value)} onChange={(on) => setEvents(on ? [...events, ev.value] : events.filter((x) => x !== ev.value))}>{ev.label}</Checkbox>)}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  )
}

function EndpointDialog({ endpoint, admin, onClose, onChange }: { endpoint: any; admin: boolean; onClose: () => void; onChange: () => void }) {
  const toast = useToast()
  const confirm = useConfirm()
  const { data, reload } = useApi(`/v1/webhook-endpoints/${endpoint.id}/deliveries`)
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const test = async () => { setBusy('t'); const r = await api(`/v1/webhook-endpoints/${endpoint.id}/test`, { method: 'POST' }); await reload(); setBusy(null); toast(r.status === 'succeeded' ? 'Seu sistema respondeu' : `Seu sistema não respondeu (${r.code ?? 'sem resposta'})`, r.status === 'succeeded' ? 'ok' : 'bad') }
  const retry = async (id: string) => { setBusy(id); await api(`/v1/webhook-deliveries/${id}/retry`, { method: 'POST' }); await reload(); setBusy(null) }
  const remove = async () => { if (await confirm({ title: 'Remover este endereço?', confirm: 'Remover', danger: true })) { await api(`/v1/webhook-endpoints/${endpoint.id}`, { method: 'DELETE' }); onChange() } }
  const pause = async () => { await api(`/v1/webhook-endpoints/${endpoint.id}`, { method: 'PATCH', body: { enabled: !endpoint.enabled } }); onChange() }
  return (
    <Dialog open onClose={onClose} size="lg" title="Endereço" description={endpoint.url}
      footer={admin && <><Button variant="danger" onClick={remove} style={{ marginRight: 'auto' }}>Remover</Button><Button onClick={pause}>{endpoint.enabled ? 'Pausar' : 'Ativar'}</Button><Button variant="primary" loading={busy === 't'} onClick={test}>Enviar teste</Button></>}>
      <Field label="Chave de assinatura" hint="Use para confirmar que o aviso veio mesmo da SuyPay.">
        <div className="secret"><span>{reveal ? endpoint.secret : 'whsec_' + '•'.repeat(20)}</span><button className="copy" onClick={() => setReveal(!reveal)}>{reveal ? 'Esconder' : 'Mostrar'}</button><Copy text={endpoint.secret} /></div>
      </Field>
      <div className="field-label">Últimos envios</div>
      {!data ? <SkeletonRows n={2} h={32} /> : !data.data?.length ? <p className="muted small" style={{ margin: 0 }}>Nada enviado ainda.</p> : (
        <div className="stack" style={{ gap: 8 }}>
          {data.data.map((d: any) => (
            <div key={d.id} className="attempt">
              <span className="grow"><span className="small strong">{EVENT_LABEL[d.type] ?? d.type}</span> <span className="mono xs muted">{d.type}</span><span className="xs muted" style={{ display: 'block' }}>{date(d.updated_at)} · {d.attempts} tentativa{d.attempts > 1 ? 's' : ''}</span></span>
              {d.status === 'succeeded' ? <Badge tone="ok">{d.response_code}</Badge> : d.status === 'failed' ? <Badge tone="bad">{d.response_code ?? 'erro'}</Badge> : <Badge tone="info">tentando de novo</Badge>}
              {d.status !== 'succeeded' && admin && <Button size="sm" variant="ghost" loading={busy === d.id} onClick={() => retry(d.id)}>Reenviar</Button>}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  )
}
