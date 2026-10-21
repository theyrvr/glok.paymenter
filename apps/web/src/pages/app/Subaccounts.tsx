import { useEffect, useMemo, useState } from 'react'
import { useAppNavigate as useNavigate } from '../../lib/router'
import { Amount, Via, MoreRows } from '../../components/bits'
import { I } from '../../components/icons'
import { useAccounts, useProvidersWith } from '../../lib/accounts'
import { api, ApiError } from '../../lib/api'
import { date, maskDocument, maskPhone, maskZip, METHOD_LABEL, money, relative } from '../../lib/format'
import { can } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi, usePagedApi } from '../../lib/useApi'
import { Badge, Button, Card, Copy, DataList, Dialog, Empty, Field, Input, MoneyInput, Notice, PageHeader, providerName, Segmented, Select, Skeleton, Status, useToast, type Tone } from '../../ui'
import { lookupZip } from '../../components/AddressFields'

export const SUBACCOUNT_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Em cadastro', tone: 'warn' }, active: { label: 'Ativa', tone: 'ok' }, refused: { label: 'Recusada', tone: 'bad' },
  blocked: { label: 'Bloqueada', tone: 'bad' }, inactive: { label: 'Inativa', tone: 'neutral' },
}
const FILTERS = [{ value: '', label: 'Todas' }, { value: 'active', label: 'Ativas' }, { value: 'pending', label: 'Em cadastro' }, { value: 'blocked', label: 'Bloqueadas' }]
const RECEIVES: Record<string, string> = {
  bank_account: 'O dinheiro vai para a conta bancária do titular.',
  pix_key: 'O dinheiro fica num saldo da subconta e é sacado para a chave Pix do titular, salva aqui e que não muda depois.',
  provider_account: 'O titular ganha uma conta própria, com login e saques pelo app.',
}
const KEY_TYPES = [{ value: 'cpf', label: 'CPF' }, { value: 'cnpj', label: 'CNPJ' }, { value: 'email', label: 'E-mail' }, { value: 'phone', label: 'Celular' }, { value: 'random', label: 'Aleatória' }]
const COMPANY_TYPES: Record<string, { value: string; label: string }[]> = {
  asaas: [{ value: 'MEI', label: 'MEI' }, { value: 'LIMITED', label: 'Limitada (LTDA)' }, { value: 'INDIVIDUAL', label: 'Empresa individual' }, { value: 'ASSOCIATION', label: 'Associação' }],
}

const SubStatus = ({ status }: { status: string }) => <Badge tone={SUBACCOUNT_STATUS[status]?.tone ?? 'neutral'} dot>{SUBACCOUNT_STATUS[status]?.label ?? status}</Badge>

export function Subaccounts() {
  const s = useSession()
  const admin = can(s.org?.role, 'subaccounts.manage')
  const nav = useNavigate()
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const list = usePagedApi(`/v1/subaccounts?limit=50${status ? `&status=${status}` : ''}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`)
  const { ready, list: accounts } = useAccounts()
  const able = accounts.filter((a: any) => a.caps?.subaccounts)
  const withSubs = useProvidersWith((c) => c.subaccounts)
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  return (
    <>
      <PageHeader title="Subcontas" subtitle="Vendedores, parceiros ou filiais que recebem parte das suas vendas. Cada subconta fica dentro de uma conta conectada, e cada pagamento pode dividir o valor com elas."
        actions={admin && able.length > 0 && <Button variant="primary" icon={<I.plus />} onClick={() => setCreating(true)}>Nova subconta</Button>} />

      {ready && withSubs.ready && !able.length && (
        <Notice tone="info" action={<Button size="sm" onClick={() => nav('/app/connections?connect=1')}>Conectar conta</Button>}>
          Subcontas e split funcionam em contas {withSubs.text}{s.mode === 'test' ? ', e na conta de teste da SuyPay' : ''}. Nenhuma conta {s.mode === 'test' ? 'de teste ' : ''}conectada oferece isso agora.
        </Notice>
      )}

      <div className="row wrap" style={{ gap: 12, justifyContent: 'space-between' }}>
        <Segmented value={status} onChange={setStatus} options={FILTERS} />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome, CPF/CNPJ ou e-mail" prefix={<I.search />} style={{ maxWidth: 320 }} />
      </div>
      <Card flush>
        {!list.data ? <div className="card-body stack">{[1, 2, 3].map((i) => <Skeleton key={i} h={36} />)}</div>
          : !list.data.data.length ? <Empty icon={<I.split />} title={q || status ? 'Nenhuma subconta encontrada' : 'Nenhuma subconta ainda'}
            text="Crie uma subconta para cada vendedor ou parceiro. Depois, ao criar uma cobrança, diga quanto vai para cada um: a conta divide sozinha quando o cliente paga." />
            : <DataList rows={list.data.data} rowKey={(r: any) => r.id} onRow={(r: any) => setOpen(r.id)} columns={[
              { key: 'name', label: 'Nome', render: (r: any) => <span className="stack" style={{ gap: 2 }}><b>{r.name}</b><small className="muted">{maskDocument(r.document)}</small></span>, mobile: 'title' },
              { key: 'status', label: 'Situação', render: (r: any) => <SubStatus status={r.status} />, mobile: 'meta' },
              { key: 'via', label: 'Conta', render: (r: any) => <Via provider={r.provider} /> },
              { key: 'email', label: 'E-mail', render: (r: any) => <span className="small ellipsis" style={{ maxWidth: 220, display: 'block' }}>{r.email ?? '—'}</span>, mobile: 'sub' },
              { key: 'when', label: 'Criada', render: (r: any) => <span className="small" title={date(r.created_at)}>{relative(r.created_at)}</span>, mobile: 'sub' },
            ]} />}
      </Card>
      <MoreRows list={list} />

      {creating && <NewSubaccount accounts={able} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setOpen(id) }} />}
      {open && <SubaccountDetail id={open} admin={admin} accounts={accounts} onClose={() => setOpen(null)} />}
    </>
  )
}

type Form = Record<string, string>
const EMPTY: Form = {
  name: '', document: '', email: '', phone: '', birthdate: '', mother_name: '', occupation: '',
  zip: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: '',
  bank: '', branch: '', branch_digit: '', account: '', account_digit: '', account_type: 'checking',
  key_type: 'cpf', key: '', trading_name: '', company_type: '', founding_date: '',
  p_name: '', p_document: '', p_email: '', p_phone: '', p_birthdate: '', p_mother_name: '', p_occupation: '', transfer_interval: '',
}

// errors the form shows next to the field itself
const INLINE = /^(name|document|email|phone|birthdate|mother_name|occupation|monthly_income|address|bank_account|pix_key|company\.|partner\.)/

function NewSubaccount({ accounts, onClose, onCreated }: { accounts: any[]; onClose: () => void; onCreated: (id: string) => void }) {
  const toast = useToast()
  const [accountId, setAccountId] = useState<string>(accounts[0]?.id)
  const account = accounts.find((a) => a.id === accountId) ?? accounts[0]
  const caps = account?.caps?.subaccounts
  const [type, setType] = useState<'individual' | 'company'>('individual')
  const [f, setF] = useState<Form>(EMPTY)
  const [income, setIncome] = useState(0)
  const [revenue, setRevenue] = useState(0)
  const [pIncome, setPIncome] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; param?: string } | null>(null)
  const need = (k: string) => (caps?.requires?.[type] ?? []).includes(k)
  // some providers only take one kind of holder by API (Wyvi Pay: people only)
  const types: string[] = caps?.types ?? ['individual', 'company']
  useEffect(() => { if (!types.includes(type)) setType(types[0] as 'individual' | 'company') }, [accountId]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: string, v: string) => setF((cur) => ({ ...cur, [k]: v }))
  const err = (k: string) => (error?.param && (error.param === k || error.param.startsWith(`${k}.`)) ? error.message : null)
  const companyTypes = COMPANY_TYPES[account?.provider]

  const body = () => {
    const clean = (v: string) => v.trim() || undefined
    return {
      provider_account_id: account.id, type, name: f.name.trim(), document: f.document, email: clean(f.email), phone: clean(f.phone),
      birthdate: type === 'individual' ? clean(f.birthdate) : undefined, mother_name: clean(f.mother_name), occupation: clean(f.occupation),
      monthly_income: need('monthly_income') ? income : undefined,
      address: need('zip') && !need('address') ? { zip: f.zip } : need('address') ? { zip: f.zip, street: clean(f.street), number: clean(f.number), complement: clean(f.complement), neighborhood: clean(f.neighborhood), city: clean(f.city), state: clean(f.state.toUpperCase()) } : undefined,
      bank_account: need('bank_account') ? { bank: f.bank, branch: f.branch, branch_digit: clean(f.branch_digit), account: f.account, account_digit: f.account_digit, type: f.account_type } : undefined,
      pix_key: need('pix_key') ? { key_type: f.key_type, key: f.key } : undefined,
      company: type === 'company' ? { trading_name: clean(f.trading_name), company_type: clean(f.company_type), founding_date: clean(f.founding_date), annual_revenue: need('annual_revenue') ? revenue : undefined } : undefined,
      partner: type === 'company' && need('partner') ? { name: f.p_name.trim(), document: f.p_document, email: clean(f.p_email), phone: clean(f.p_phone), birthdate: clean(f.p_birthdate), mother_name: clean(f.p_mother_name), occupation: clean(f.p_occupation), monthly_income: pIncome } : undefined,
      transfer_interval: caps?.receives === 'bank_account' && f.transfer_interval ? f.transfer_interval : undefined,
    }
  }

  const submit = async () => {
    setBusy(true); setError(null)
    try {
      const sub = await api('/v1/subaccounts', { body: body() })
      toast(sub.status === 'active' ? 'Subconta criada e ativa' : 'Subconta criada. Envie o link de cadastro ao titular.')
      onCreated(sub.id)
    } catch (e) {
      setError({ message: (e as Error).message, param: e instanceof ApiError ? e.param : undefined })
    } finally { setBusy(false) }
  }

  const fillZip = async (v: string) => {
    const zip = maskZip(v)
    set('zip', zip)
    const found = zip.length === 9 ? await lookupZip(zip) : null
    if (found) setF((cur) => ({ ...cur, zip, ...found }))
  }

  return (
    <Dialog open onClose={onClose} size="lg" title="Nova subconta" description={caps ? RECEIVES[caps.receives] : undefined}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={f.name.trim().length < 2 || f.document.replace(/\D/g, '').length < 11} onClick={submit}>Criar subconta</Button></>}>
      {error && !(error.param && INLINE.test(error.param)) && <Notice tone="bad">{error.message}</Notice>}
      <div className="grid grid-2">
        <Field label="Em qual conta"><Select block value={accountId} onChange={(v) => { setAccountId(v); setError(null) }} options={accounts.map((a) => ({ value: a.id, label: a.label, hint: providerName(a.provider) }))} /></Field>
        <Field label="Titular" hint={types.length === 1 ? `${providerName(account?.provider)} só cria subcontas de ${types[0] === 'individual' ? 'pessoa física' : 'empresa'} pela API.` : undefined}>
          <Segmented block value={type} onChange={(v) => { setType(v); set('document', '') }} options={[{ value: 'individual', label: 'Pessoa física' }, { value: 'company', label: 'Empresa' }].filter((o) => types.includes(o.value)) as { value: 'individual' | 'company'; label: string }[]} />
        </Field>
      </div>

      <div className="grid grid-2">
        <Field label={type === 'company' ? 'Nome fantasia' : 'Nome completo'} error={err('name')}><Input value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus /></Field>
        <Field label={type === 'company' ? 'CNPJ' : 'CPF'} error={err('document')}><Input value={f.document} onChange={(e) => set('document', maskDocument(e.target.value))} inputMode="numeric" placeholder={type === 'company' ? '00.000.000/0000-00' : '000.000.000-00'} /></Field>
      </div>
      {(need('email') || need('phone')) && <div className="grid grid-2">
        <Field label="E-mail" optional={!need('email')} error={err('email')}><Input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Celular" optional={!need('phone')} error={err('phone')}><Input value={f.phone} onChange={(e) => set('phone', maskPhone(e.target.value))} inputMode="tel" placeholder="(11) 91234-5678" /></Field>
      </div>}

      {type === 'individual' && (need('birthdate') || need('mother_name')) && <div className="grid grid-2">
        {need('birthdate') && <Field label="Data de nascimento" error={err('birthdate')}><Input type="date" value={f.birthdate} onChange={(e) => set('birthdate', e.target.value)} /></Field>}
        {need('mother_name') && <Field label="Nome da mãe" error={err('mother_name')}><Input value={f.mother_name} onChange={(e) => set('mother_name', e.target.value)} /></Field>}
      </div>}
      {type === 'individual' && (need('occupation') || need('monthly_income')) && <div className="grid grid-2">
        {need('occupation') && <Field label="Profissão" error={err('occupation')}><Input value={f.occupation} onChange={(e) => set('occupation', e.target.value)} placeholder="Ex.: Vendedor" /></Field>}
        {need('monthly_income') && <Field label="Renda mensal" error={err('monthly_income')}><MoneyInput value={income} onChange={setIncome} label="Renda mensal" /></Field>}
      </div>}

      {type === 'company' && <>
        <div className="grid grid-2">
          {need('trading_name') && <Field label="Razão social" error={err('company.trading_name')}><Input value={f.trading_name} onChange={(e) => set('trading_name', e.target.value)} /></Field>}
          {need('company_type') && <Field label="Tipo de empresa" error={err('company.company_type')}>
            {companyTypes ? <Select block value={f.company_type || null} onChange={(v) => set('company_type', v)} options={companyTypes} placeholder="Escolha" />
              : <Input value={f.company_type} onChange={(e) => set('company_type', e.target.value)} placeholder="LTDA, MEI, SA…" />}
          </Field>}
        </div>
        <div className="grid grid-2">
          {need('founding_date') && <Field label="Data de abertura" error={err('company.founding_date')}><Input type="date" value={f.founding_date} onChange={(e) => set('founding_date', e.target.value)} /></Field>}
          {need('annual_revenue') && <Field label="Faturamento anual" error={err('company.annual_revenue')}><MoneyInput value={revenue} onChange={setRevenue} label="Faturamento anual" /></Field>}
          {need('monthly_income') && <Field label="Faturamento mensal" error={err('monthly_income')}><MoneyInput value={income} onChange={setIncome} label="Faturamento mensal" /></Field>}
        </div>
      </>}

      {need('zip') && !need('address') && <Field label="CEP" error={err('address')}><Input value={f.zip} onChange={(e) => set('zip', maskZip(e.target.value))} inputMode="numeric" placeholder="00000-000" /></Field>}

      {need('address') && <section className="stack" style={{ gap: 12 }}>
        <b className="small">Endereço</b>
        <div className="grid grid-2">
          <Field label="CEP" error={err('address')}><Input value={f.zip} onChange={(e) => fillZip(e.target.value)} inputMode="numeric" placeholder="00000-000" /></Field>
          <Field label="Número"><Input value={f.number} onChange={(e) => set('number', e.target.value)} /></Field>
        </div>
        <Field label="Rua"><Input value={f.street} onChange={(e) => set('street', e.target.value)} /></Field>
        <div className="grid grid-2">
          <Field label="Bairro"><Input value={f.neighborhood} onChange={(e) => set('neighborhood', e.target.value)} /></Field>
          <Field label="Cidade e UF"><div className="row" style={{ gap: 8 }}><Input value={f.city} onChange={(e) => set('city', e.target.value)} /><Input value={f.state} onChange={(e) => set('state', e.target.value.toUpperCase().slice(0, 2))} placeholder="SP" className="input-uf" /></div></Field>
        </div>
        <Field label="Complemento" optional><Input value={f.complement} onChange={(e) => set('complement', e.target.value)} /></Field>
      </section>}

      {type === 'company' && need('partner') && <section className="stack" style={{ gap: 12 }}>
        <b className="small">Sócio administrador</b>
        <div className="grid grid-2">
          <Field label="Nome completo" error={err('partner.name')}><Input value={f.p_name} onChange={(e) => set('p_name', e.target.value)} /></Field>
          <Field label="CPF" error={err('partner.document')}><Input value={f.p_document} onChange={(e) => set('p_document', maskDocument(e.target.value))} inputMode="numeric" /></Field>
        </div>
        <div className="grid grid-2">
          <Field label="E-mail" error={err('partner.email')}><Input type="email" value={f.p_email} onChange={(e) => set('p_email', e.target.value)} /></Field>
          <Field label="Celular" error={err('partner.phone')}><Input value={f.p_phone} onChange={(e) => set('p_phone', maskPhone(e.target.value))} inputMode="tel" /></Field>
        </div>
        <div className="grid grid-2">
          <Field label="Data de nascimento" error={err('partner.birthdate')}><Input type="date" value={f.p_birthdate} onChange={(e) => set('p_birthdate', e.target.value)} /></Field>
          <Field label="Nome da mãe" optional><Input value={f.p_mother_name} onChange={(e) => set('p_mother_name', e.target.value)} /></Field>
        </div>
        <div className="grid grid-2">
          <Field label="Profissão" optional><Input value={f.p_occupation} onChange={(e) => set('p_occupation', e.target.value)} /></Field>
          <Field label="Renda mensal" optional><MoneyInput value={pIncome} onChange={setPIncome} label="Renda mensal do sócio" /></Field>
        </div>
      </section>}

      {need('bank_account') && <section className="stack" style={{ gap: 12 }}>
        <b className="small">Conta bancária do titular</b>
        <p className="field-msg" style={{ margin: 0 }}>Precisa estar no mesmo {type === 'company' ? 'CNPJ' : 'CPF'} da subconta. É para onde o dinheiro dela vai.</p>
        <div className="grid grid-3">
          <Field label="Banco" hint="Código, como 341" error={err('bank_account.bank')}><Input value={f.bank} onChange={(e) => set('bank', e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" placeholder="341" /></Field>
          <Field label="Agência" error={err('bank_account.branch')}><div className="row" style={{ gap: 8 }}><Input value={f.branch} onChange={(e) => set('branch', e.target.value.replace(/\D/g, '').slice(0, 5))} inputMode="numeric" /><Input value={f.branch_digit} onChange={(e) => set('branch_digit', e.target.value.slice(0, 1))} placeholder="dígito" className="input-uf" aria-label="Dígito da agência" /></div></Field>
          <Field label="Conta" error={err('bank_account.account') ?? err('bank_account.account_digit')}><div className="row" style={{ gap: 8 }}><Input value={f.account} onChange={(e) => set('account', e.target.value.replace(/\D/g, '').slice(0, 13))} inputMode="numeric" /><Input value={f.account_digit} onChange={(e) => set('account_digit', e.target.value.slice(0, 2))} placeholder="dígito" className="input-uf" aria-label="Dígito da conta" /></div></Field>
        </div>
        <Segmented size="sm" value={f.account_type} onChange={(v) => set('account_type', v)} options={[{ value: 'checking', label: 'Conta corrente' }, { value: 'savings', label: 'Poupança' }]} />
        <Field label="Repasse automático" hint="Com repasse, a conta manda o saldo da subconta para o banco dela sozinha. Sem, você saca por aqui quando quiser.">
          <Segmented size="sm" value={f.transfer_interval} onChange={(v) => set('transfer_interval', v)} options={[{ value: '', label: 'Desligado' }, { value: 'daily', label: 'Todo dia' }, { value: 'weekly', label: 'Toda semana' }, { value: 'monthly', label: 'Todo mês' }]} />
        </Field>
      </section>}

      {need('pix_key') && <section className="stack" style={{ gap: 12 }}>
        <b className="small">Chave Pix do titular</b>
        <Segmented block size="sm" value={f.key_type} onChange={(v) => { set('key_type', v); set('key', '') }} options={KEY_TYPES} />
        <Field label="Chave" hint="A conta confere se a chave existe. Os saques da subconta vão sempre para ela." error={err('pix_key')}>
          <Input value={f.key} onChange={(e) => set('key', f.key_type === 'cpf' || f.key_type === 'cnpj' ? maskDocument(e.target.value) : f.key_type === 'phone' ? maskPhone(e.target.value) : e.target.value)} autoComplete="off" />
        </Field>
      </section>}
    </Dialog>
  )
}

function SubaccountDetail({ id, admin, accounts, onClose }: { id: string; admin: boolean; accounts: any[]; onClose: () => void }) {
  const nav = useNavigate()
  const toast = useToast()
  const sub = useApi(`/v1/subaccounts/${id}`)
  const s = sub.data
  const account = accounts.find((a: any) => a.id === s?.provider_account_id)
  const caps = account?.caps?.subaccounts
  const bal = useApi(caps?.balance ? `/v1/subaccounts/${id}/balance` : null, [caps?.balance])
  const withdrawals = useApi(`/v1/subaccounts/${id}/withdrawals`)
  const [busy, setBusy] = useState<string | null>(null)
  const [link, setLink] = useState<{ url: string; expires_at?: string | null } | null>(null)
  const [withdrawing, setWithdrawing] = useState(false)

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what)
    try { await fn() } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(null) }
  }
  const sync = () => run('sync', async () => {
    const u = await api(`/v1/subaccounts/${id}/sync`, { method: 'POST' })
    toast(`Situação: ${SUBACCOUNT_STATUS[u.status]?.label ?? u.status}`)
  })
  const makeLink = () => run('link', async () => setLink(await api(`/v1/subaccounts/${id}/onboarding-link`, { method: 'POST' })))

  const d = s?.details ?? {}
  const bank = d.bank_account

  return (
    <Dialog open onClose={onClose} size="lg" title={s ? s.name : 'Subconta'} description={s ? `${maskDocument(s.document)} · ${providerName(s.provider)}` : undefined}
      footer={<Button variant="ghost" onClick={onClose}>Fechar</Button>}>
      {!s ? <Skeleton h={160} /> : <>
        {s.status_detail && s.status !== 'active' && <Notice tone={s.status === 'pending' ? 'warn' : 'bad'}>{s.status_detail}</Notice>}
        {!account && <Notice tone="warn">A conta dessa subconta não está ativa neste modo. Ative ou conecte de novo em Contas conectadas.</Notice>}
        <dl className="kv">
          <div><dt>Situação</dt><dd><SubStatus status={s.status} /></dd></div>
          <div><dt>Conta</dt><dd><Via provider={s.provider} label={account?.label} /></dd></div>
          {s.email && <div><dt>E-mail</dt><dd>{s.email}</dd></div>}
          {bank && <div><dt>Conta bancária</dt><dd>Banco {bank.bank} · Ag. {bank.branch} · {bank.account}</dd></div>}
          {d.account_number && <div><dt>Conta no {providerName(s.provider)}</dt><dd>{d.account_number}</dd></div>}
          {d.login_email && <div><dt>Login</dt><dd>{d.login_email}</dd></div>}
          <div><dt>Recebeu em splits</dt><dd><Amount cents={s.totals?.received ?? 0} /> <span className="muted small">em {s.totals?.paid_count ?? 0} {s.totals?.paid_count === 1 ? 'venda' : 'vendas'}</span></dd></div>
          <div><dt>ID</dt><dd><Copy text={s.id} label={<span className="mono small">{s.id}</span>} /></dd></div>
        </dl>

        <div className="row wrap" style={{ gap: 8 }}>
          <Button size="sm" icon={<I.refresh />} loading={busy === 'sync'} onClick={sync}>Atualizar situação</Button>
          {admin && caps?.onboarding && s.status !== 'refused' && <Button size="sm" icon={<I.link />} loading={busy === 'link'} onClick={makeLink}>Link de cadastro</Button>}
        </div>
        {link && <Field label="Envie este link ao titular" hint={`Ele confirma a identidade e envia os documentos por lá.${link.expires_at ? ` Vale até ${date(link.expires_at)}.` : ''}`}>
          <div className="secret"><span>{link.url}</span><Copy text={link.url} /></div>
        </Field>}

        {caps?.balance && <Card title="Saldo da subconta" actions={admin && caps.withdraw && s.status === 'active' && bal.data?.balance && <Button size="sm" variant="secondary" onClick={() => setWithdrawing(true)}>Sacar</Button>}>
          {!bal.data ? <Skeleton h={40} /> : bal.data.error ? <p className="balance-error">{bal.data.error}</p> : bal.data.balance ? <div className="stack" style={{ gap: 4 }}>
            <strong className="balance-value num">{money(bal.data.balance.available)}</strong>
            <span className="balance-sub">{bal.data.balance.pending ? `${money(bal.data.balance.pending)} a liberar · ` : ''}{caps.withdraw ? (caps.withdraw.full_balance_only ? 'O saque leva o saldo inteiro.' : 'Saque para a conta bancária do titular.') : 'O titular saca pelo app da conta.'}</span>
          </div> : null}
        </Card>}

        <Card flush title="Vendas divididas">
          {!s.splits?.length ? <Empty icon={<I.split />} title="Nenhuma venda dividida ainda" text="Na cobrança, escolha esta subconta em Dividir o valor." />
            : <DataList dense rows={s.splits} rowKey={(r: any) => r.payment_id} onRow={(r: any) => { onClose(); nav(`/app/payments/${r.payment_id}`) }} columns={[
              { key: 'part', label: 'Parte', render: (r: any) => <Amount cents={r.part} />, mobile: 'title' },
              { key: 'status', label: 'Situação', render: (r: any) => <Status status={r.status} />, mobile: 'meta' },
              { key: 'of', label: 'Da venda', render: (r: any) => <span className="small">{money(r.amount)}{r.method ? ` · ${METHOD_LABEL[r.method]}` : ''}</span>, mobile: 'sub' },
              { key: 'when', label: 'Quando', render: (r: any) => <span className="small">{relative(r.created_at)}</span>, mobile: 'sub' },
            ]} />}
        </Card>

        {(withdrawals.data?.data?.length ?? 0) > 0 && <Card flush title="Saques">
          <DataList dense rows={withdrawals.data.data} rowKey={(p: any) => p.id} columns={[
            { key: 'amount', label: 'Valor', render: (p: any) => <Amount cents={p.amount} />, mobile: 'title' },
            { key: 'status', label: 'Situação', render: (p: any) => <Badge tone={p.status === 'paid' ? 'ok' : p.status === 'failed' ? 'bad' : 'warn'} dot>{{ pending: 'Na fila', processing: 'Enviando', paid: 'Concluído', failed: 'Falhou', canceled: 'Cancelado' }[p.status as string] ?? p.status}</Badge>, mobile: 'meta' },
            { key: 'why', label: 'Detalhe', render: (p: any) => <span className="small muted">{p.failure_reason ?? (p.fee != null ? `Taxa ${money(p.fee)}` : '—')}</span>, mobile: 'sub' },
            { key: 'when', label: 'Quando', render: (p: any) => <span className="small">{relative(p.created_at)}</span>, mobile: 'sub' },
          ]} />
        </Card>}
      </>}
      {withdrawing && s && bal.data?.balance && <Withdraw sub={s} available={bal.data.balance.available} rules={bal.data.withdraw} onClose={() => setWithdrawing(false)} />}
    </Dialog>
  )
}

function Withdraw({ sub, available, rules, onClose }: { sub: any; available: number; rules: any; onClose: () => void }) {
  const toast = useToast()
  const full = !!rules?.full_balance_only
  const [amount, setAmount] = useState(full ? available : 0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // one key per opened form: a double click or a retry after a timeout never sends twice
  const idem = useMemo(() => `dash_${crypto.randomUUID()}`, [])
  const min = rules?.min_amount ?? 1
  const valid = full ? available > 0 : amount >= min && amount <= available
  const submit = async () => {
    setBusy(true); setError(null)
    try {
      const p = await api(`/v1/subaccounts/${sub.id}/withdrawals`, { body: full ? {} : { amount }, headers: { 'Idempotency-Key': idem } })
      toast(p.uncertain ? 'A conta não confirmou ainda. Acompanhe em Saques.' : p.status === 'paid' ? 'Saque concluído' : 'Saque enviado', p.status === 'failed' ? 'bad' : 'ok')
      onClose()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} size="sm" title={`Sacar de ${sub.name}`} description={full ? 'Esta conta saca o saldo inteiro de uma vez, para a chave Pix da subconta.' : 'O dinheiro vai para a conta bancária cadastrada na subconta, e só para ela.'}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!valid} onClick={submit}>Sacar {money(full ? available : amount)}</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      {full ? <p className="balance-value num">{money(available)}</p>
        : <Field label="Valor" hint={`Disponível ${money(available)}.${rules?.fee_mode === 'included' ? ' A taxa da conta sai de dentro deste valor.' : ''}`} error={amount > available ? `Passa do disponível (${money(available)}).` : null}>
          <MoneyInput value={amount} onChange={setAmount} size="lg" label="Valor do saque" />
        </Field>}
    </Dialog>
  )
}
