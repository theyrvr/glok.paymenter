import { useState } from 'react'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date } from '../../lib/format'
import { EVENT_LABEL } from '../../lib/events'
import { can } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Card, Copy, DataList, Dialog, Empty, Field, Input, Notice, PageHeader, Switch, TOOLS, ToolLogo, useConfirm, useToast, Skeleton, SkeletonRows } from '../../ui'
import { docsUrl, siteUrl } from '../../lib/format'

type Kind = { id: string; name: string; description: string; help: string; credential_fields: { key: string; label: string; help?: string; secret?: boolean; optional?: boolean }[] }

/** Marketing and analytics tools that hear about each sale, with the UTMs it came with */
export function Integrations() {
  const s = useSession()
  const { data, reload } = useApi('/v1/integrations')
  const kinds = useApi('/v1/integration-kinds')
  const [create, setCreate] = useState<Kind | null>(null)
  const [open, setOpen] = useState<any>(null)
  const admin = can(s.org?.role, 'developers.manage')
  const kindOf = (id: string): Kind | undefined => (kinds.data?.data ?? []).find((k: Kind) => k.id === id)
  return (
    <>
      <PageHeader title="Integrações" subtitle="Cada venda vai para as suas ferramentas de anúncio com as UTMs de onde veio, seja qual for a conta que recebeu." />
      <div className="grid-2" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
        {!kinds.data && [1, 2, 3].map((i) => <Skeleton key={i} h={132} r={16} />)}
        {(kinds.data?.data ?? []).map((k: Kind) => (
          <Card key={k.id}>
            <div className="stack" style={{ gap: 8 }}>
              {TOOLS[k.id] ? <ToolLogo tool={k.id} size="lg" /> : <span className="strong">{k.name}</span>}
              <span className="muted small">{k.description}</span>
              {admin && <div><Button size="sm" icon={<I.plus />} onClick={() => setCreate(k)}>Conectar</Button></div>}
            </div>
          </Card>
        ))}
      </div>
      <Card flush>
        {!data ? <SkeletonRows /> : !data.data?.length ? <Empty icon={<I.link />} title="Nenhuma integração" text="Conecte a Utmify ou o seu pixel da Meta ou do TikTok para saber qual anúncio trouxe cada venda." /> : (
          <DataList rows={data.data} rowKey={(i: any) => i.id} onRow={setOpen} columns={[
            { key: 'n', label: 'Integração', render: (i: any) => <span className="strong">{i.name}</span>, mobile: 'title' },
            { key: 'k', label: 'Ferramenta', render: (i: any) => TOOLS[i.kind] ? <ToolLogo tool={i.kind} size="sm" /> : <span className="muted small">{kindOf(i.kind)?.name ?? i.kind}</span>, mobile: 'sub' },
            { key: 'm', label: 'Modo', render: (i: any) => <span className="muted small">{i.modes.map((m: string) => (m === 'live' ? 'Real' : 'Teste')).join(' e ')}</span>, mobile: 'sub' },
            { key: 's', label: 'Situação', render: (i: any) => i.enabled ? <Badge tone="ok" dot>Ativa</Badge> : <Badge>Pausada</Badge>, mobile: 'meta' },
          ]} />
        )}
      </Card>
      <UtmScript />
      {create && <IntegrationForm kind={create} onClose={() => setCreate(null)} onDone={() => { setCreate(null); reload() }} />}
      {open && kindOf(open.kind) && <IntegrationDialog integration={open} kind={kindOf(open.kind)!} admin={admin} onClose={() => setOpen(null)} onChange={() => { setOpen(null); reload() }} />}
    </>
  )
}

function IntegrationForm({ kind, integration, onClose, onDone }: { kind: Kind; integration?: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [creds, setCreds] = useState<Record<string, string>>(() => Object.fromEntries(kind.credential_fields.map((f) => [f.key, integration && !f.secret ? integration.credentials[f.key] ?? '' : ''])))
  const [modes, setModes] = useState<string[]>(integration?.modes ?? ['live'])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true); setError(null)
    try {
      if (integration) await api(`/v1/integrations/${integration.id}`, { method: 'PATCH', body: { credentials: creds, modes } })
      else await api('/v1/integrations', { body: { kind: kind.id, credentials: creds, modes } })
      toast(integration ? 'Integração salva' : `${kind.name} conectada`); onDone()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const toggle = (m: string, on: boolean) => setModes(on ? [...new Set([...modes, m])] : modes.filter((x) => x !== m))
  return (
    <Dialog open onClose={onClose} title={integration ? `Editar ${kind.name}` : `Conectar ${kind.name}`} description={kind.help}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!modes.length} onClick={save}>{integration ? 'Salvar' : 'Conectar'}</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      {kind.credential_fields.map((f) => (
        <Field key={f.key} label={f.label + (f.optional ? ' (opcional)' : '')} hint={integration && f.secret ? 'Deixe em branco para manter a atual.' : f.help}>
          <Input className="mono" type={f.secret ? 'password' : 'text'} autoComplete="off" value={creds[f.key]} onChange={(e) => setCreds({ ...creds, [f.key]: e.target.value })} />
        </Field>
      ))}
      <div className="row" style={{ justifyContent: 'space-between' }}><span className="strong small">Vendas reais</span><Switch checked={modes.includes('live')} onChange={(on) => toggle('live', on)} /></div>
      <div className="row" style={{ justifyContent: 'space-between' }}><span className="strong small">Vendas de teste</span><Switch checked={modes.includes('test')} onChange={(on) => toggle('test', on)} /></div>
    </Dialog>
  )
}

function IntegrationDialog({ integration, kind, admin, onClose, onChange }: { integration: any; kind: Kind; admin: boolean; onClose: () => void; onChange: () => void }) {
  const toast = useToast()
  const confirm = useConfirm()
  const { data, reload } = useApi(`/v1/integrations/${integration.id}/deliveries`)
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState(false)
  const test = async () => {
    setBusy(true)
    try {
      const r = await api(`/v1/integrations/${integration.id}/test`, { method: 'POST' })
      toast(r.ok ? `${kind.name} recebeu o teste` : r.message ?? `${kind.name} recusou (${r.code})`, r.ok ? 'ok' : 'bad')
    } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(false); void reload() }
  }
  const remove = async () => { if (await confirm({ title: `Desconectar ${integration.name}?`, confirm: 'Desconectar', danger: true })) { await api(`/v1/integrations/${integration.id}`, { method: 'DELETE' }); onChange() } }
  const pause = async () => { await api(`/v1/integrations/${integration.id}`, { method: 'PATCH', body: { enabled: !integration.enabled } }); onChange() }
  if (edit) return <IntegrationForm kind={kind} integration={integration} onClose={() => setEdit(false)} onDone={onChange} />
  return (
    <Dialog open onClose={onClose} size="lg" title={integration.name} description={kind.description}
      footer={admin && <><Button variant="danger" onClick={remove} style={{ marginRight: 'auto' }}>Desconectar</Button><Button onClick={() => setEdit(true)}>Editar</Button><Button onClick={pause}>{integration.enabled ? 'Pausar' : 'Ativar'}</Button><Button variant="primary" loading={busy} onClick={test}>Enviar teste</Button></>}>
      <div className="field-label">Últimos envios</div>
      {!data ? <SkeletonRows n={2} h={32} /> : !data.data?.length ? <p className="muted small" style={{ margin: 0 }}>Nada enviado ainda.</p> : (
        <div className="stack" style={{ gap: 8 }}>
          {data.data.map((d: any) => (
            <div key={d.id} className="attempt">
              <span className="grow"><span className="small strong">{EVENT_LABEL[d.event] ?? d.event}</span> <span className="mono xs muted">{d.payment_id}</span>
                <span className="xs muted" style={{ display: 'block' }}>{date(d.updated_at)} · {d.attempts} tentativa{d.attempts > 1 ? 's' : ''}{d.status === 'skipped' || d.status === 'failed' ? ` · ${d.response_body}` : ''}</span></span>
              {d.status === 'succeeded' ? <Badge tone="ok">{d.response_code}</Badge> : d.status === 'failed' ? <Badge tone="bad">{d.response_code ?? 'erro'}</Badge> : d.status === 'skipped' ? <Badge>não enviado</Badge> : <Badge tone="info">tentando de novo</Badge>}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  )
}

/** The script for the merchant's own site: keeps the ad's UTMs and puts them on every SuyPay payment link */
function UtmScript() {
  const tag = `<script src="${siteUrl('/utm.js')}" defer></script>`
  return (
    <Card title="UTMs do seu site" subtitle="O cliente chega pelo anúncio no seu site e só depois clica no link de pagamento? Cole esta linha no seu site: ela guarda as UTMs da visita e coloca em cada link da SuyPay.">
      <div className="stack">
        <div className="secret"><span className="mono small">{tag}</span><Copy text={tag} /></div>
        <a className="link small" href={docsUrl('/integrations')} target="_blank" rel="noreferrer">Como funciona <I.arrow /></a>
      </div>
    </Card>
  )
}
