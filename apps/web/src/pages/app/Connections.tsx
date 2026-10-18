import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { METHOD_LABEL, money, pct } from '../../lib/format'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Chips, Copy, Dialog, Empty, Field, Input, Menu, Notice, PageHeader, ProviderLogo, PROVIDERS, providerName, Segmented, Skeleton, Stepper, Switch, Textarea, useConfirm, useToast } from '../../ui'

const BLURB: Record<string, string> = {
  mercadopago: 'Pix, cartão e boleto.',
  asaas: 'Pix, boleto e cartão com taxa fixa baixa.',
  efi: 'Pix, boleto e cartão.',
  stripe: 'Cartão, Pix e boleto.',
  appmax: 'Cartão, Pix e boleto, com antifraude incluído.',
  woovi: 'Pix com taxa baixa, Pix Automático e MED.',
  sandbox: 'Para testar tudo sem cadastro e sem dinheiro de verdade.',
}

// Where the merchant pastes the notification address. Mercado Pago and Efí get it with each charge.
const WEBHOOK_HELP: Record<string, string> = {
  asaas: 'No Asaas: Integrações › Webhooks › Adicionar. Marque os eventos de cobrança e de Pix Automático.',
  stripe: 'No Stripe: Desenvolvedores › Webhooks › Adicionar destino. Marque payment_intent.*, charge.refunded, refund.* e charge.dispute.*.',
  appmax: 'Na Appmax: menu API › Webhooks. Escolha a loja e marque os eventos de Pedidos e Pagamentos.',
  woovi: 'Na Woovi: API/Plugins › Novo webhook. Crie um para cobranças, um para Pix Automático e um para disputas, todos com este endereço.',
}

/** Short tags for what an account can do beyond Pix, boleto and card */
function capTags(c: any) {
  if (!c) return []
  return [c.pix_automatic && 'Pix Automático', c.disputes && 'MED e chargeback', c.max_installments > 1 && `Até ${c.max_installments}x`].filter(Boolean) as string[]
}

function health(h: any): { tone: string; label: string } {
  if (!h || h.ok + h.fail === 0) return { tone: 'var(--text-4)', label: 'Sem vendas recentes' }
  if (h.circuitOpen) return { tone: 'var(--bad)', label: 'Pausada: falhou várias vezes seguidas' }
  if (h.successRate < 0.9) return { tone: 'var(--warn)', label: `Instável · ${pct(h.successRate)} de sucesso` }
  return { tone: 'var(--ok)', label: `Funcionando · ${pct(h.successRate)}` }
}

export function Connections() {
  const s = useSession()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const { data: catalog } = useApi('/v1/providers')
  const { data, reload } = useApi('/v1/provider-accounts')
  const [connect, setConnect] = useState(false)
  const [edit, setEdit] = useState<any>(null)
  useEffect(() => { if (params.get('connect')) { setConnect(true); params.delete('connect'); setParams(params, { replace: true }) } }, [params, setParams])

  const env = s.mode === 'live' ? 'production' : 'sandbox'
  const accounts = (data?.data ?? []).filter((a: any) => a.environment === env)
  const admin = s.org?.role !== 'member'

  const toggle = async (a: any, enabled: boolean) => {
    await api(`/v1/provider-accounts/${a.id}`, { method: 'PATCH', body: { enabled } })
    reload(); toast(enabled ? `${a.label} voltou a receber` : `${a.label} pausada`)
  }

  return (
    <>
      <PageHeader title="Contas conectadas" subtitle={s.mode === 'live' ? 'As contas onde o seu dinheiro cai. Com mais de uma, o Glok escolhe a melhor para cada venda.' : 'Contas usadas no modo de teste.'}
        actions={admin && <Button variant="primary" icon={<I.plus />} onClick={() => setConnect(true)}>Conectar conta</Button>} />

      {!data ? <div className="conn-grid">{[1, 2, 3].map((i) => <Skeleton key={i} h={220} r={18} />)}</div>
        : accounts.length === 0 ? (
          <div className="card"><Empty icon={<I.wallet />} title="Nenhuma conta conectada" text={s.mode === 'test' ? 'Comece pela conta de teste: não precisa de cadastro.' : 'Conecte a conta onde você quer receber.'} action={admin && <Button variant="primary" onClick={() => setConnect(true)}>Conectar conta</Button>} /></div>
        ) : (
          <div className="conn-grid">
            {accounts.map((a: any) => {
              const h = health(a.health)
              const tags = capTags(catalog?.data?.find((c: any) => c.id === a.provider)?.capabilities)
              // the logo is the provider's name; a title only when the merchant named the account something else
              const own = a.label !== providerName(a.provider) && !(a.provider === 'sandbox' && a.label === 'Conta de teste')
              return (
                <article key={a.id} className={`conn ${a.enabled ? '' : 'is-off'}`}>
                  <div className="conn-top">
                    {PROVIDERS[a.provider]?.logo ? <ProviderLogo provider={a.provider} size="md" /> : <b>{a.label}</b>}
                    {admin && <Switch checked={a.enabled} onChange={(v) => toggle(a, v)} label={a.enabled ? 'Recebendo' : 'Pausada'} />}
                  </div>
                  <div className="conn-head">
                    {own && PROVIDERS[a.provider]?.logo && <b className="ellipsis">{a.label}</b>}
                    <span className="health" style={{ color: h.tone }}><i style={{ background: h.tone }} /><span style={{ color: 'var(--text-2)' }}>{a.enabled ? h.label : 'Pausada: não recebe vendas novas'}</span></span>
                  </div>
                  {tags.length > 0 && <div className="row wrap" style={{ gap: 6 }}>{tags.map((t) => <Badge key={t} tone="neutral">{t}</Badge>)}</div>}
                  <div className="fees">
                    {a.methods.map((m: string) => (
                      <div key={m} className="fee-row"><span>{METHOD_LABEL[m]}</span><span>{a.fees?.[m] ? `${String(a.fees[m].pct).replace('.', ',')}%${a.fees[m].fixed ? ` + ${money(a.fees[m].fixed)}` : ''}` : '—'}</span></div>
                    ))}
                  </div>
                  <div className="conn-foot">
                    <span className="xs muted">Preferência <b className="strong">{a.priority}º</b></span>
                    <span className="grow" />
                    {admin && (
                      <Menu trigger={({ onClick, ref }) => <button ref={ref} className="icon-btn" onClick={onClick} aria-label="Opções"><I.more /></button>} items={[
                        { label: 'Editar', icon: <I.gear />, onSelect: () => setEdit(a) },
                        { label: 'Copiar endereço de avisos', icon: <I.link />, onSelect: () => { navigator.clipboard.writeText(a.webhook_url); toast('Endereço copiado') } },
                      ]} />
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}

      {accounts.length === 1 && <Notice tone="brand">Conecte uma segunda conta: se uma sair do ar, a venda passa pela outra, e cada venda vai para quem cobra menos.</Notice>}

      {connect && <ConnectDialog catalog={catalog?.data ?? []} env={env} onClose={() => setConnect(false)} onDone={(label) => { setConnect(false); reload(); toast(`${label} conectada`) }} />}
      {edit && <EditDialog account={edit} catalog={catalog?.data ?? []} onClose={() => setEdit(null)} onDone={(msg) => { setEdit(null); reload(); toast(msg) }} />}
    </>
  )
}

function FeesEditor({ methods, fees, onChange }: { methods: string[]; fees: any; onChange: (f: any) => void }) {
  return (
    <div className="field">
      <span className="field-label">Suas taxas</span>
      <div className="fee-edit">
        {methods.map((m) => (
          <div key={m} className="fee-edit-row">
            <span className="muted">{METHOD_LABEL[m]}</span>
            <Input inputMode="decimal" suffix="%" value={String(fees[m]?.pct ?? 0).replace('.', ',')} onChange={(e) => onChange({ ...fees, [m]: { ...fees[m], pct: Number(e.target.value.replace(',', '.').replace(/[^\d.]/g, '')) || 0 } })} />
            <Input inputMode="numeric" prefix="+ R$" value={((fees[m]?.fixed ?? 0) / 100).toFixed(2).replace('.', ',')} onChange={(e) => onChange({ ...fees, [m]: { ...fees[m], fixed: Number(e.target.value.replace(/\D/g, '') || 0) } })} />
          </div>
        ))}
      </div>
      <span className="field-msg">Coloque as taxas que você paga nessa conta. O Glok usa esses valores para escolher a mais barata.</span>
    </div>
  )
}

/** Glok's page has no customization: whoever wants their own brand on it uses the account's page, set up there */
function CheckoutField({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Página de pagamento" hint={value === 'provider'
      ? `O link de Pix e boleto abre a página de pagamento da conta ${name}, com a marca que você configurar no painel dela. O Glok continua acompanhando o pagamento.`
      : 'O link de Pix e boleto abre a página do Glok: valor, QR Code ou boleto e a situação ao vivo.'}>
      <Segmented value={value} onChange={onChange} options={[{ value: 'glok', label: 'Do Glok' }, { value: 'provider', label: 'Da própria conta' }]} />
    </Field>
  )
}

function Credentials({ fields, value, onChange, editing }: { fields: any[]; value: Record<string, string>; onChange: (v: Record<string, string>) => void; editing?: boolean }) {
  return (
    <>
      {fields.map((f) => (
        <Field key={f.key} label={f.label} optional={f.optional} hint={editing ? 'Deixe vazio para manter o atual' : f.help}>
          {f.multiline
            ? <Textarea value={value[f.key] ?? ''} onChange={(e) => onChange({ ...value, [f.key]: e.target.value.trim() })} />
            : <Input className="mono" type={f.secret ? 'password' : 'text'} autoComplete="off" placeholder={editing ? '••••••••' : undefined} value={value[f.key] ?? ''} onChange={(e) => onChange({ ...value, [f.key]: e.target.value.trim() })} />}
        </Field>
      ))}
    </>
  )
}

function ConnectDialog({ catalog, env, onClose, onDone }: { catalog: any[]; env: string; onClose: () => void; onDone: (label: string) => void }) {
  const [provider, setProvider] = useState<string | null>(null)
  const p = catalog.find((c) => c.id === provider)
  const [label, setLabel] = useState('')
  const [creds, setCreds] = useState<Record<string, string>>({})
  const [fees, setFees] = useState<any>({})
  const [priority, setPriority] = useState(1)
  const [checkout, setCheckout] = useState('glok')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (p) { setFees(p.default_fees); setLabel(p.id === 'sandbox' ? 'Conta de teste' : p.name); setCreds({}); setCheckout('glok'); setError(null) } }, [provider]) // eslint-disable-line

  const options = catalog.filter((c) => env === 'sandbox' || c.id !== 'sandbox').sort((a, b) => (a.id === 'sandbox' ? -1 : b.id === 'sandbox' ? 1 : 0))
  const submit = async () => {
    setBusy(true); setError(null)
    try { await api('/v1/provider-accounts', { body: { provider, label, environment: env, credentials: creds, fees, priority, checkout } }); onDone(label) }
    catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={onClose} size="lg" title={p ? `Conectar ${p.id === 'sandbox' ? 'conta de teste' : p.name}` : 'Conectar conta'}
      description={p ? (p.id === 'sandbox' ? 'Pronta para usar, sem cadastro.' : 'Cole as chaves de acesso da sua conta. Elas ficam guardadas com criptografia.') : 'Escolha onde você quer receber.'}
      footer={p && <><Button variant="ghost" icon={<I.back />} onClick={() => setProvider(null)}>Voltar</Button><Button variant="primary" loading={busy} onClick={submit}>Conectar</Button></>}>
      {!p ? (
        <div className="pick-grid">
          {options.map((c) => (
            <button key={c.id} type="button" className="pick" onClick={() => setProvider(c.id)}>
              {PROVIDERS[c.id]?.logo ? <ProviderLogo provider={c.id} size="md" /> : <b>Conta de teste</b>}
              <span><p>{BLURB[c.id] ?? c.methods.map((m: string) => METHOD_LABEL[m]).join(', ')}</p></span>
            </button>
          ))}
        </div>
      ) : (
        <>
          {error && <Notice tone="bad">{error}</Notice>}
          <Field label="Nome para você reconhecer"><Input value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
          <Credentials fields={p.credential_fields} value={creds} onChange={setCreds} />
          <FeesEditor methods={p.methods} fees={fees} onChange={setFees} />
          <Field label="Preferência" hint="1 = a primeira opção. Usada para desempatar e na regra “Minha preferência”."><Stepper value={priority} onChange={setPriority} min={1} max={99} /></Field>
          {p.capabilities?.hosted_checkout && <CheckoutField name={p.name} value={checkout} onChange={setCheckout} />}
          {WEBHOOK_HELP[p.id] && <Notice tone="info">Depois de conectar, abra a conta em <b>Editar</b> e copie o endereço de avisos. {WEBHOOK_HELP[p.id]}</Notice>}
        </>
      )}
    </Dialog>
  )
}

function EditDialog({ account, catalog, onClose, onDone }: { account: any; catalog: any[]; onClose: () => void; onDone: (msg: string) => void }) {
  const p = catalog.find((c) => c.id === account.provider)
  const confirm = useConfirm()
  const [label, setLabel] = useState(account.label)
  const [priority, setPriority] = useState(account.priority)
  const [fees, setFees] = useState(account.fees)
  const [methods, setMethods] = useState<string[]>(account.methods)
  const [checkout, setCheckout] = useState<string>(account.checkout ?? 'glok')
  const [creds, setCreds] = useState<Record<string, string>>({})
  const [showCreds, setShowCreds] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)

  const save = async () => {
    setBusy('save')
    try {
      await api(`/v1/provider-accounts/${account.id}`, { method: 'PATCH', body: { label, priority, fees, methods, checkout: p?.capabilities?.hosted_checkout ? checkout : undefined, credentials: Object.values(creds).some(Boolean) ? creds : undefined } })
      onDone('Alterações salvas')
    } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }) } finally { setBusy(null) }
  }
  const test = async () => {
    setBusy('test')
    const r = await api(`/v1/provider-accounts/${account.id}/verify`, { method: 'POST' })
    setMsg(r.ok ? { tone: 'ok', text: `Conexão funcionando (respondeu em ${r.latency_ms} ms)` } : { tone: 'bad', text: r.error })
    setBusy(null)
  }
  const remove = async () => {
    if (!(await confirm({ title: `Desconectar ${account.label}?`, text: 'As vendas antigas continuam no histórico. Novas vendas não passam mais por ela.', confirm: 'Desconectar', danger: true }))) return
    await api(`/v1/provider-accounts/${account.id}`, { method: 'DELETE' })
    onDone(`${account.label} desconectada`)
  }

  return (
    <Dialog open onClose={onClose} size="lg" title={account.label} description={providerName(account.provider)}
      footer={<><Button variant="danger" onClick={remove} style={{ marginRight: 'auto' }}>Desconectar</Button><Button loading={busy === 'test'} onClick={test}>Testar</Button><Button variant="primary" loading={busy === 'save'} onClick={save}>Salvar</Button></>}>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Field label="Nome"><Input value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
      <Field label="Aceita"><Chips value={methods} onChange={(v) => v.length && setMethods(v)} options={(p?.methods ?? []).map((m: string) => ({ value: m, label: METHOD_LABEL[m] }))} /></Field>
      <FeesEditor methods={methods} fees={fees} onChange={setFees} />
      <Field label="Preferência"><Stepper value={priority} onChange={setPriority} min={1} max={99} /></Field>
      {p?.capabilities?.hosted_checkout && <CheckoutField name={p.name} value={checkout} onChange={setCheckout} />}
      <Field label="Endereço de avisos" hint={WEBHOOK_HELP[account.provider] ?? 'Essa conta recebe o endereço junto com cada cobrança. Não precisa configurar nada.'}>
        <div className="secret"><span>{account.webhook_url}</span><Copy text={account.webhook_url} /></div>
      </Field>
      {!showCreds ? <Button variant="ghost" icon={<I.shield />} onClick={() => setShowCreds(true)} style={{ alignSelf: 'flex-start' }}>Trocar chaves de acesso</Button>
        : <Credentials fields={p?.credential_fields ?? []} value={creds} onChange={setCreds} editing />}
    </Dialog>
  )
}
