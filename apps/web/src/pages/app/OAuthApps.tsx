import { useState } from 'react'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date, docsUrl, FEE_STATUS, maskDocument, maskPhone, money, relative } from '../../lib/format'
import { KEY_TYPES } from './Payouts'
import { can } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Card, Checkbox, Copy, DataList, Dialog, Empty, Field, Input, MoneyInput, Notice, PageHeader, Segmented, Switch, Textarea, useConfirm, useToast, Skeleton, SkeletonRows } from '../../ui'

const SCOPES: { value: string; label: string; detail: string }[] = [
  { value: 'charges', label: 'Criar cobranças', detail: 'Cria e acompanha as cobranças que ele mesmo criar.' },
  { value: 'payments.read', label: 'Ver pagamentos e clientes', detail: 'Todas as vendas da empresa, com dados de quem pagou.' },
  { value: 'refunds', label: 'Devolver pagamentos', detail: 'Devolve dinheiro de vendas já recebidas.' },
]
const scopeLabel = (s: string) => SCOPES.find((x) => x.value === s)?.label ?? s

/**
 * Configuração › OAuth. Two sides of the same thing: apps this company let in (a bot someone else built), and apps
 * this company builds for other companies to authorize.
 */
export function OAuthApps() {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const authorize = can(s.org?.role, 'apps.authorize')
  const manage = can(s.org?.role, 'developers.manage')
  const grants = useApi('/v1/oauth-grants')
  const apps = useApi('/v1/oauth-apps')
  const [editing, setEditing] = useState<any | 'new' | null>(null)
  const [secret, setSecret] = useState<{ client_id: string; client_secret: string | null } | null>(null)

  const revoke = async (g: any) => {
    if (!(await confirm({ title: `Tirar o acesso de ${g.app.name}?`, text: 'O app para de funcionar nesta empresa na hora. Para voltar, alguém autoriza de novo.', confirm: 'Tirar acesso', danger: true }))) return
    try { await api(`/v1/oauth-grants/${g.id}`, { method: 'DELETE' }); grants.reload(); toast('Acesso removido') }
    catch (e) { toast((e as Error).message, 'bad') }
  }

  return (
    <>
      <PageHeader title="OAuth" subtitle="Apps de outras pessoas que usam a sua conta, e apps que você cria para outras empresas usarem." actions={manage && <Button variant="primary" icon={<I.plus />} onClick={() => setEditing('new')}>Criar app</Button>} />

      {secret && (
        <Notice tone="ok" action={<Button size="sm" variant="ghost" onClick={() => setSecret(null)}>Pronto</Button>}>
          <b>{secret.client_secret ? 'Copie o segredo agora: ele não aparece de novo.' : 'App criado.'}</b>
          <div className="stack" style={{ gap: 8, marginTop: 10 }}>
            <div className="secret"><span>{secret.client_id}</span><Copy text={secret.client_id} /></div>
            {secret.client_secret && <div className="secret"><span>{secret.client_secret}</span><Copy text={secret.client_secret} /></div>}
          </div>
        </Notice>
      )}

      <Card title="Apps com acesso a esta empresa" subtitle="Cada app vê e faz só o que foi aprovado. Tire o acesso a qualquer momento." flush>
        {!grants.data ? <SkeletonRows n={2} /> : !grants.data.data.length ? (
          <Empty icon={<I.shield />} title="Nenhum app autorizado" text="Quando alguém da empresa autorizar um app (um bot de vendas, um plugin), ele aparece aqui." />
        ) : (
          <DataList rows={grants.data.data} rowKey={(g: any) => g.id} columns={[
            { key: 'a', label: 'App', render: (g: any) => <span style={{ minWidth: 0 }}><span className="strong" style={{ display: 'block' }}>{g.app.name}</span><span className="xs muted">de {g.app.developer}{g.app.disabled ? ' · desativado' : ''}</span></span>, mobile: 'title' },
            { key: 's', label: 'Pode', render: (g: any) => <span className="row wrap" style={{ gap: 4 }}>{g.scopes.map((x: string) => <Badge key={x}>{scopeLabel(x)}</Badge>)}</span>, mobile: 'sub' },
            { key: 'f', label: 'Taxa do app', render: (g: any) => <span className="small">{g.fee ? `${g.fee} por venda que ele criar` : 'Sem taxa'}</span>, mobile: 'sub' },
            { key: 'm', label: 'Modo', render: (g: any) => <span className="small">{g.modes.includes('live') ? (g.modes.includes('test') ? 'Real e teste' : 'Real') : 'Teste'}</span>, mobile: 'sub' },
            { key: 'u', label: 'Último uso', render: (g: any) => <span className="muted small">{g.last_used_at ? relative(g.last_used_at) : 'ainda não usou'}</span>, mobile: 'sub' },
            { key: 'b', label: 'Autorizado', render: (g: any) => <span className="muted small">{date(g.created_at, false)}{g.approved_by ? ` por @${g.approved_by}` : ''}</span> },
            { key: 'x', label: '', render: (g: any) => authorize && <Button size="sm" variant="danger" onClick={(e) => { e.stopPropagation(); revoke(g) }}>Tirar acesso</Button>, align: 'right', mobile: 'meta' },
          ]} />
        )}
      </Card>

      <Card title="Seus apps" subtitle="Para quem desenvolve: outras empresas autorizam o seu app em vez de te passar uma chave." flush>
        {!apps.data ? <SkeletonRows n={2} /> : !apps.data.data.length ? (
          <Empty icon={<I.code />} title="Nenhum app criado" text="Crie um app para o seu bot ou plugin ser usado por várias empresas, cada uma autorizando com um clique."
            action={manage && <Button variant="primary" onClick={() => setEditing('new')}>Criar app</Button>} />
        ) : (
          <DataList rows={apps.data.data} rowKey={(a: any) => a.id} onRow={manage ? (a: any) => setEditing(a) : undefined} columns={[
            { key: 'n', label: 'App', render: (a: any) => <span className="strong">{a.name}</span>, mobile: 'title' },
            { key: 'f', label: 'Taxa', render: (a: any) => <span className="small">{a.fee_label ?? 'Sem taxa'}</span>, mobile: 'sub' },
            { key: 'g', label: 'Empresas', render: (a: any) => <span className="small">{a.grants === 1 ? '1 empresa' : `${a.grants} empresas`}</span>, mobile: 'meta' },
            { key: 'c', label: 'client_id', render: (a: any) => <span className="mono small">{a.client_id}</span>, mobile: 'sub' },
            { key: 's', label: 'Situação', render: (a: any) => a.disabled ? <Badge tone="warn">Desativado</Badge> : <Badge tone="ok" dot>Ativo</Badge>, mobile: 'sub' },
          ]} />
        )}
      </Card>

      <Card title="Como funciona">
        <div className="stack small" style={{ gap: 8 }}>
          <span>O seu app manda a pessoa para a página de autorização da SuyPay, ela escolhe a empresa e aprova. O app recebe um código, troca por um token e passa a usar a API com ele.</span>
          <span className="muted">Sempre com PKCE. O token vale 1 hora e é renovado com o refresh token, que muda a cada uso.</span>
          <a className="link small" href={docsUrl('/oauth')} target="_blank" rel="noreferrer">Guia de OAuth <I.arrow /></a>
        </div>
      </Card>

      {editing && <AppDialog feeProviders={apps.data?.fee_providers ?? { split: [], pix: [] }} app={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(r) => { apps.reload(); setEditing(null); if (r?.client_secret !== undefined) setSecret({ client_id: r.client_id, client_secret: r.client_secret }) }} />}
    </>
  )
}

type FeeProvider = { id: string; name: string; label: string; hint: string }
/** Providers without a split to you that send the fee as a Pix to your key */
type FeeProviders = { split: FeeProvider[]; pix: string[] }

function AppDialog({ app, feeProviders, onClose, onSaved }: { app: any | null; feeProviders: FeeProviders; onClose: () => void; onSaved: (r?: any) => void }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [f, setF] = useState({
    name: app?.name ?? '', description: app?.description ?? '', website: app?.website ?? '',
    redirects: (app?.redirect_uris ?? []).join('\n'), scopes: (app?.scopes ?? ['charges']) as string[],
    type: (app?.client_type ?? 'confidential') as 'confidential' | 'public', webhook: app?.webhook_url ?? '',
    charges: !!app?.fee, fixed: (app?.fee?.fixed ?? 0) as number, percent: app?.fee ? String(app.fee.percent).replace('.', ',') : '',
    required: app?.fee?.required ?? true, receivers: (app?.fee?.receivers ?? {}) as Record<string, string>,
    pixType: (app?.fee?.pix?.key_type ?? 'cpf') as string, pixKey: (app?.fee?.pix?.key ?? '') as string,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cur, setCur] = useState(app)
  const set = (k: keyof typeof f, v: any) => setF((cur) => ({ ...cur, [k]: v }))

  const save = async () => {
    setBusy(true); setError(null)
    const body = {
      name: f.name.trim(), description: f.description.trim() || null, website: f.website.trim() || null,
      redirect_uris: f.redirects.split(/\s+/).filter(Boolean), scopes: f.scopes, webhook_url: f.webhook.trim() || null,
      fee: f.charges ? {
        fixed: f.fixed, percent: Number(f.percent.replace(',', '.')) || 0, required: f.required,
        receivers: Object.fromEntries(Object.entries(f.receivers).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)),
        pix: f.pixKey.trim() ? { key_type: f.pixType, key: f.pixKey.trim() } : null,
      } : null,
      ...(app ? {} : { client_type: f.type }),
    }
    try {
      const r = app ? await api(`/v1/oauth-apps/${app.id}`, { method: 'PATCH', body }) : await api('/v1/oauth-apps', { body })
      toast(app ? 'App atualizado' : 'App criado'); onSaved(app ? undefined : r)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const rotate = async () => {
    if (!(await confirm({ title: 'Trocar o segredo?', text: 'O segredo atual para de funcionar na hora. Atualize o seu servidor logo depois.', confirm: 'Trocar segredo', danger: true }))) return
    try { const r = await api(`/v1/oauth-apps/${app.id}/secret`, { method: 'POST' }); onSaved(r) } catch (e) { toast((e as Error).message, 'bad') }
  }
  const rotateWebhook = async () => {
    try { setCur(await api(`/v1/oauth-apps/${app.id}/webhook-secret`, { method: 'POST' })); toast('Segredo do webhook trocado') } catch (e) { toast((e as Error).message, 'bad') }
  }
  const toggle = async () => {
    try { setCur(await api(`/v1/oauth-apps/${app.id}`, { method: 'PATCH', body: { disabled: !cur.disabled } })); toast(cur.disabled ? 'App reativado' : 'App desativado') } catch (e) { toast((e as Error).message, 'bad') }
  }
  const remove = async () => {
    if (!(await confirm({ title: `Excluir ${app.name}?`, text: `Ele para de funcionar em ${app.grants === 1 ? '1 empresa' : `${app.grants} empresas`} e não dá para desfazer.`, confirm: 'Excluir app', danger: true }))) return
    try { await api(`/v1/oauth-apps/${app.id}`, { method: 'DELETE' }); toast('App excluído'); onSaved() } catch (e) { toast((e as Error).message, 'bad') }
  }

  return (
    <Dialog open onClose={onClose} title={app ? app.name : 'Criar app'} description={app ? `client_id ${app.client_id}` : 'Outras empresas vão ver o nome, a descrição e o site na hora de autorizar.'} size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={f.name.trim().length < 2 || !f.redirects.trim() || !f.scopes.length} onClick={save}>{app ? 'Salvar' : 'Criar app'}</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="Nome"><Input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex.: Bot de Vendas" maxLength={60} /></Field>
      <Field label="Descrição" optional><Input value={f.description} onChange={(e) => set('description', e.target.value)} placeholder="O que o app faz, em uma frase" maxLength={300} /></Field>
      <Field label="Site" optional><Input value={f.website} onChange={(e) => set('website', e.target.value)} placeholder="https://" /></Field>
      <Field label="Endereços de retorno" hint="Um por linha. Precisam ser exatamente iguais ao redirect_uri que o app envia. https://, ou http:// só para localhost.">
        <Textarea value={f.redirects} onChange={(e) => set('redirects', e.target.value)} placeholder="https://meubot.com/suypay/callback" style={{ minHeight: 72 }} />
      </Field>
      <Field label="O que o app pode pedir">
        <div className="stack" style={{ gap: 8 }}>
          {SCOPES.map((x) => <Checkbox key={x.value} checked={f.scopes.includes(x.value)} onChange={(on) => set('scopes', on ? [...f.scopes, x.value] : f.scopes.filter((y) => y !== x.value))}><span><b>{x.label}</b><span className="xs muted" style={{ display: 'block' }}>{x.detail}</span></span></Checkbox>)}
        </div>
      </Field>
      {!app && <Field label="Onde o app roda" hint={f.type === 'confidential' ? 'Num servidor seu, que guarda o client_secret.' : 'No aparelho da pessoa (app, extensão, CLI): sem segredo, só PKCE.'}>
        <Segmented block size="sm" value={f.type} onChange={(v) => set('type', v)} options={[{ value: 'confidential', label: 'Servidor' }, { value: 'public', label: 'Aparelho' }]} />
      </Field>}
      <Field label="Webhook do app" optional hint="Avisos de todas as empresas que autorizaram o app, num endereço só. Cada aviso diz de qual empresa é.">
        <Input value={f.webhook} onChange={(e) => set('webhook', e.target.value)} placeholder="https://meubot.com/suypay/webhook" />
      </Field>
      <FeeSection f={f} set={set} providers={feeProviders} changing={!!app?.grants} />
      {app && <FeeReport appId={app.id} />}
      {cur?.webhook_secret && <Field label="Segredo do webhook" hint="Confira a assinatura SuyPay-Signature de cada aviso com ele."><div className="secret"><span>{cur.webhook_secret}</span><Copy text={cur.webhook_secret} /></div></Field>}
      {app && (
        <div className="row wrap" style={{ gap: 8, borderTop: '1px solid var(--line)', paddingTop: 16 }}>
          {app.client_type === 'confidential' && <Button size="sm" onClick={rotate}>Trocar client_secret</Button>}
          {cur?.webhook_secret && <Button size="sm" onClick={rotateWebhook}>Trocar segredo do webhook</Button>}
          <Button size="sm" onClick={toggle}>{cur?.disabled ? 'Reativar' : 'Desativar'}</Button>
          <Button size="sm" variant="danger" onClick={remove}>Excluir</Button>
        </div>
      )}
    </Dialog>
  )
}

/** A sale of R$ 100,00 as the example: the developer sees what their terms mean before saving */
const EXAMPLE = 10_000

/**
 * The app's fee (server/services/appfees.ts): fixed + percent of each sale the app creates, sent by the company's own
 * account to the developer: split to the developer's account where the provider divides a sale with someone outside
 * (Asaas, Efí), a Pix to the developer's key after the sale everywhere else that sends Pix by API. Shown to the
 * company on the consent page.
 */
function FeeSection({ f, set, providers, changing }: { f: any; set: (k: any, v: any) => void; providers: FeeProviders; changing: boolean }) {
  const pct = Number(String(f.percent).replace(',', '.')) || 0
  const example = f.fixed + Math.round((EXAMPLE * pct) / 100)
  const none = f.charges && !f.pixKey.trim() && !Object.values(f.receivers as Record<string, string>).some((v) => v.trim())
  const mask = (v: string) => f.pixType === 'cpf' || f.pixType === 'cnpj' ? maskDocument(v) : f.pixType === 'phone' ? maskPhone(v) : v
  return (
    <section className="fee-edit stack" style={{ gap: 12, borderTop: '1px solid var(--line)', paddingTop: 16 }}>
      <div className="row" style={{ gap: 12, justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <span className="small" style={{ minWidth: 0 }}><b className="strong">Cobrar uma taxa por venda</b><small className="xs muted" style={{ display: 'block' }}>Uma parte de cada venda que o app criar vai para você pela conta da empresa: dividida na venda ou por Pix logo depois.</small></span>
        <Switch checked={f.charges} label="Cobrar uma taxa por venda" onChange={(v) => set('charges', v)} />
      </div>
      {f.charges && <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, alignItems: 'start' }}>
          <Field label="Fixo por venda"><MoneyInput value={f.fixed} onChange={(v) => set('fixed', Math.min(v, 100_000))} label="Fixo por venda" /></Field>
          <Field label="Percentual" hint="Até 20%."><Input inputMode="decimal" value={f.percent} onChange={(e) => set('percent', e.target.value.replace(/[^\d,]/g, '').slice(0, 5))} placeholder="0" suffix="%" /></Field>
        </div>
        <span className="small muted">Numa venda de {money(EXAMPLE)}, o app recebe <b className="strong">{money(example)}</b>.</span>
        {providers.split.map((p) => (
          <Field key={p.id} label={`Onde você recebe · ${p.name}`} optional hint={`${p.label}. ${p.hint}`}>
            <Input value={f.receivers[p.id] ?? ''} onChange={(e) => set('receivers', { ...f.receivers, [p.id]: e.target.value })} placeholder={p.label} className="mono" />
          </Field>
        ))}
        <Field label="Sua chave Pix · as outras contas" optional
          hint={`${providers.pix.length ? `${providers.pix.join(', ')}: ` : ''}não dividem a venda com uma conta de fora, então a conta da empresa manda a sua taxa por Pix para esta chave assim que a venda é paga. Aparece nos Saques da empresa.`}>
          <div className="stack" style={{ gap: 8 }}>
            <Segmented block size="sm" value={f.pixType} onChange={(v) => { set('pixType', v); set('pixKey', '') }} options={KEY_TYPES.map((k) => ({ value: k.value, label: k.label }))} />
            <Input value={f.pixKey} onChange={(e) => set('pixKey', mask(e.target.value))} inputMode={['cpf', 'cnpj', 'phone'].includes(f.pixType) ? 'numeric' : undefined} autoComplete="off" className="mono" placeholder={KEY_TYPES.find((k) => k.value === f.pixType)?.label} />
          </div>
        </Field>
        {none && <Notice tone="warn">Informe onde você recebe. Sem isso, a taxa só funciona no modo de teste.</Notice>}
        <Checkbox checked={f.required} onChange={(v) => set('required', v)}>
          <span><b>Só vender por contas que repassam a taxa</b><span className="xs muted" style={{ display: 'block' }}>{f.required ? 'Uma venda do app passa só pelas contas da empresa que dividem com você ou mandam a taxa por Pix. Se nenhuma dividir, a cobrança não é criada.' : 'Contas que não dividem cobram a venda normalmente, sem a sua taxa (ela aparece como “não cobrada”).'}</span></span>
        </Checkbox>
        <span className="xs muted">A empresa vê a taxa na hora de autorizar.{changing ? ' Quem já autorizou continua com a taxa que aceitou: um aumento só vale para quem autorizar de novo, uma redução vale na hora.' : ''} Numa venda, o app pode pedir menos com application_fee_amount, nunca mais.</span>
      </>}
    </section>
  )
}

/** What the fee brought in, last 30 days, in the mode on screen */
function FeeReport({ appId }: { appId: string }) {
  const s = useSession()
  const { data } = useApi<any>(`/v1/oauth-apps/${appId}/fees`, [s.mode])
  if (data && !data.sales && !data.pending && !data.skipped) return null
  return (
    <section className="stack" style={{ gap: 10, borderTop: '1px solid var(--line)', paddingTop: 16 }}>
      <b className="strong small">Taxa nos últimos 30 dias{s.mode === 'test' ? ' · teste' : ''}</b>
      {!data ? <Skeleton h={56} /> : <>
        <dl className="kv">
          <div><dt>Recebido</dt><dd className="num">{money(data.collected)}</dd></div>
          <div><dt>A receber</dt><dd className="num">{money(data.pending)}</dd></div>
          <div><dt>Vendas</dt><dd>{data.sales} em {data.companies === 1 ? '1 empresa' : `${data.companies} empresas`}</dd></div>
          {data.skipped > 0 && <div><dt>Sem taxa</dt><dd>{data.skipped === 1 ? '1 venda por uma conta que não divide' : `${data.skipped} vendas por contas que não dividem`}</dd></div>}
        </dl>
        <div className="stack" style={{ gap: 4 }}>
          {data.data.slice(0, 8).map((r: any) => (
            <div key={r.payment + r.created_at} className="row small" style={{ gap: 8, justifyContent: 'space-between' }}>
              <span className="ellipsis">{r.company} <span className="muted xs">{relative(r.created_at)}</span></span>
              <span className="row" style={{ gap: 8 }}><span className="num">{money(r.fee?.amount)}</span><Badge tone={r.fee?.status === 'collected' ? 'ok' : r.fee?.status === 'pending' ? 'warn' : 'neutral'} dot>{FEE_STATUS[r.fee?.status] ?? r.fee?.status}</Badge></span>
            </div>
          ))}
        </div>
      </>}
    </section>
  )
}
