import { useState } from 'react'
import { Via } from '../../components/bits'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { METHOD_LABEL, money, STRATEGY_HELP, STRATEGY_LABEL } from '../../lib/format'
import { can } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Card, Checkbox, Chips, Dialog, Field, Input, MoneyInput, Notice, PageHeader, Segmented, Select, Skeleton, Switch, useConfirm, useToast } from '../../ui'

function describe(r: any) {
  const c = r.conditions ?? {}
  const parts: string[] = []
  if (c.methods?.length) parts.push(c.methods.map((m: string) => METHOD_LABEL[m]).join(' ou '))
  if (c.min_amount != null && c.max_amount != null) parts.push(`de ${money(c.min_amount)} a ${money(c.max_amount)}`)
  else if (c.min_amount != null) parts.push(`a partir de ${money(c.min_amount)}`)
  else if (c.max_amount != null) parts.push(`até ${money(c.max_amount)}`)
  if (c.metadata) parts.push(Object.entries(c.metadata).map(([k, v]) => `${k} = ${v}`).join(', '))
  return parts.length ? parts.join(', ') : 'qualquer venda'
}

export function Rules() {
  const s = useSession()
  const toast = useToast()
  const { data: rules, reload } = useApi('/v1/routing-rules')
  const { data: accounts } = useApi('/v1/provider-accounts')
  const [edit, setEdit] = useState<any>(null)
  const admin = can(s.org?.role, 'accounts.manage')
  const env = s.mode === 'live' ? 'production' : 'sandbox'
  const accs = (accounts?.data ?? []).filter((a: any) => a.environment === env)

  return (
    <>
      <PageHeader title="Regras" subtitle="Decida por qual conta cada venda passa. A primeira regra que combinar com a venda é usada."
        actions={admin && <Button variant="primary" icon={<I.plus />} onClick={() => setEdit({})}>Nova regra</Button>} />

      <div className="grid grid-main">
        <Card flush>
          {!rules ? <div className="card-body stack">{[1, 2].map((i) => <Skeleton key={i} h={44} />)}</div> : (
            <div className="rules">
              {rules.data.map((r: any, i: number) => (
                <div key={r.id} className={`rule ${r.enabled ? '' : 'is-off'}`} onClick={() => admin && setEdit(r)} role="button" tabIndex={0}>
                  <span className="rule-n">{i + 1}</span>
                  <div style={{ minWidth: 0 }}>
                    <b>{r.name}</b>
                    <p>Quando for <span className="strong">{describe(r)}</span>, usar <span className="strong">{STRATEGY_LABEL[r.strategy].toLowerCase()}</span>{r.failover ? '. Se falhar, tenta a próxima.' : '.'}</p>
                  </div>
                  {admin && <div className="rule-side"><Switch checked={r.enabled} onChange={async (v) => { await api(`/v1/routing-rules/${r.id}`, { method: 'PATCH', body: { enabled: v } }); reload(); toast(v ? 'Regra ligada' : 'Regra desligada') }} /></div>}
                </div>
              ))}
              <div className="rule rule-default" style={{ cursor: 'default' }}>
                <span className="rule-n">{rules.data.length + 1}</span>
                <div><b>Para todo o resto</b><p>Usar a conta mais barata. Se falhar, tenta a próxima.</p></div>
              </div>
            </div>
          )}
        </Card>
        <Simulator />
      </div>

      {edit && <RuleDialog rule={edit} accounts={accs} count={rules?.data?.length ?? 0} onClose={() => setEdit(null)} onDone={(m) => { setEdit(null); reload(); toast(m) }} />}
    </>
  )
}

function Simulator() {
  const [method, setMethod] = useState('pix')
  const [amount, setAmount] = useState(15000)
  const [installments, setInstallments] = useState('1')
  const [res, setRes] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const run = async () => { setBusy(true); try { setRes(await api('/v1/routing/simulate', { body: { method, amount, ...(method === 'card' ? { installments: Number(installments) } : {}) } })) } finally { setBusy(false) } }
  return (
    <Card title="Testar uma venda" subtitle="Veja por qual conta ela passaria">
      <div className="stack">
        <Segmented block value={method} onChange={(v) => { setMethod(v); setRes(null) }} options={['pix', 'boleto', 'card'].map((m) => ({ value: m, label: METHOD_LABEL[m] }))} />
        <MoneyInput value={amount} onChange={(v) => { setAmount(v); setRes(null) }} />
        {method === 'card' && <Field label="Parcelas"><Select value={installments} onChange={(v) => { setInstallments(v); setRes(null) }} label="Número de parcelas" options={Array.from({ length: 21 }, (_, i) => ({ value: String(i + 1), label: `${i + 1}x` }))} /></Field>}
        <Button variant="primary" block loading={busy} onClick={run}>Testar</Button>
        {res && (
          <div className="stack" style={{ gap: 8 }}>
            <p className="small muted" style={{ margin: 0 }}>Regra usada: <span className="strong">{res.rule?.name ?? 'Para todo o resto'}</span></p>
            {res.candidates.length === 0 && <Notice tone="warn">Nenhuma conta conectada aceita essa venda.</Notice>}
            {res.candidates.map((c: any, i: number) => (
              <div key={c.account_id} className={`sim-row ${i === 0 ? 'is-win' : ''}`} style={{ animationDelay: `${i * 70}ms` }}>
                <span className="attempt-n">{c.rank}</span>
                <span style={{ minWidth: 0 }}><Via provider={c.provider} label={c.label} /><span className="xs muted" style={{ display: 'block', marginTop: 4 }}>taxa {money(c.estimated_fee)} · você recebe {money(c.net)}</span></span>
                {c.health.circuitOpen ? <Badge tone="bad">pausada</Badge> : i === 0 ? <Badge tone="brand">usaria esta</Badge> : <Badge>reserva</Badge>}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  )
}

function RuleDialog({ rule, accounts, count, onClose, onDone }: { rule: any; accounts: any[]; count: number; onClose: () => void; onDone: (m: string) => void }) {
  const isNew = !rule.id
  const confirm = useConfirm()
  const c = rule.conditions ?? {}
  const [name, setName] = useState(rule.name ?? '')
  const [strategy, setStrategy] = useState<string>(rule.strategy ?? 'lowest_cost')
  const [methods, setMethods] = useState<string[]>(c.methods ?? [])
  const [useMin, setUseMin] = useState(c.min_amount != null)
  const [min, setMin] = useState<number>(c.min_amount ?? 10000)
  const [useMax, setUseMax] = useState(c.max_amount != null)
  const [max, setMax] = useState<number>(c.max_amount ?? 100000)
  const [meta, setMeta] = useState(c.metadata ? Object.entries(c.metadata).map(([k, v]) => `${k}=${v}`).join(', ') : '')
  const [selected, setSelected] = useState<string[]>(rule.accounts ?? [])
  const [failover, setFailover] = useState(rule.failover ?? true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setBusy(true); setError(null)
    const metadata = meta.trim() ? Object.fromEntries(meta.split(',').map((kv) => kv.split('=').map((x) => x.trim())).filter((x) => x[0])) : undefined
    const body = {
      name, strategy, failover, accounts: selected, ...(isNew ? { position: count } : {}),
      conditions: { methods: methods.length ? methods : undefined, min_amount: useMin ? min : undefined, max_amount: useMax ? max : undefined, metadata },
    }
    try { await api(isNew ? '/v1/routing-rules' : `/v1/routing-rules/${rule.id}`, { method: isNew ? 'POST' : 'PATCH', body }); onDone(isNew ? 'Regra criada' : 'Regra salva') }
    catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!(await confirm({ title: 'Apagar esta regra?', confirm: 'Apagar', danger: true }))) return
    await api(`/v1/routing-rules/${rule.id}`, { method: 'DELETE' }); onDone('Regra apagada')
  }

  return (
    <Dialog open onClose={onClose} size="lg" title={isNew ? 'Nova regra' : 'Editar regra'}
      footer={<>{!isNew && <Button variant="danger" onClick={remove} style={{ marginRight: 'auto' }}>Apagar</Button>}<Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={save}>Salvar</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="Nome"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Cartão acima de R$ 1.000" autoFocus /></Field>
      <Field label="Quando a venda for" hint="Sem nada marcado, vale para Pix, boleto e cartão.">
        <Chips value={methods} onChange={setMethods} options={['pix', 'boleto', 'card'].map((m) => ({ value: m, label: METHOD_LABEL[m] }))} />
      </Field>
      <div className="grid grid-2">
        <div className="stack" style={{ gap: 8 }}><Checkbox checked={useMin} onChange={setUseMin}>A partir de</Checkbox>{useMin && <MoneyInput value={min} onChange={setMin} />}</div>
        <div className="stack" style={{ gap: 8 }}><Checkbox checked={useMax} onChange={setUseMax}>Até</Checkbox>{useMax && <MoneyInput value={max} onChange={setMax} />}</div>
      </div>
      <Field label="Usar" hint={STRATEGY_HELP[strategy]}>
        <Select block value={strategy} onChange={setStrategy} label="Usar" options={Object.entries(STRATEGY_LABEL).map(([value, label]) => ({ value, label }))} />
      </Field>
      <Field label="Só nestas contas" optional hint={strategy === 'fixed' ? 'A ordem em que você marcar é a ordem usada.' : 'Sem nada marcado, todas as contas podem ser usadas.'}>
        <div className="stack" style={{ gap: 4 }}>
          {accounts.length === 0 && <span className="small muted">Nenhuma conta conectada neste modo.</span>}
          {accounts.map((a) => (
            <Checkbox key={a.id} checked={selected.includes(a.id)} onChange={(on) => setSelected(on ? [...selected, a.id] : selected.filter((x) => x !== a.id))}>
              <span className="row" style={{ gap: 10 }}><Via provider={a.provider} label={a.label} />{strategy === 'fixed' && selected.includes(a.id) && <Badge tone="brand">{selected.indexOf(a.id) + 1}º</Badge>}</span>
            </Checkbox>
          ))}
        </div>
      </Field>
      <div className="row" style={{ justifyContent: 'space-between', gap: 16 }}>
        <span><span className="strong small">Tentar outra conta se falhar</span><span className="xs muted" style={{ display: 'block' }}>Se a conta estiver fora do ar, a venda passa pela próxima. Cartão recusado pelo banco não troca de conta.</span></span>
        <Switch checked={failover} onChange={setFailover} />
      </div>
      <details>
        <summary className="small muted">Avançado: filtrar por metadata</summary>
        <div style={{ marginTop: 10 }}><Input className="mono" value={meta} onChange={(e) => setMeta(e.target.value)} placeholder="canal=app, plano=pro" /></div>
      </details>
    </Dialog>
  )
}
