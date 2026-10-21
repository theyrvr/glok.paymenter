import { useMemo, useState } from 'react'
import { Amount, Via, MoreRows } from '../../components/bits'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date, maskDocument, maskPhone, money, relative } from '../../lib/format'
import { can } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi, usePagedApi } from '../../lib/useApi'
import { Badge, Button, Card, DataList, Dialog, Empty, Field, Input, MoneyInput, Notice, PageHeader, Segmented, Select, Skeleton, Switch, useConfirm, useToast, type Tone, SkeletonRows } from '../../ui'

const STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Na fila', tone: 'neutral' }, processing: { label: 'Enviando', tone: 'warn' },
  paid: { label: 'Concluído', tone: 'ok' }, failed: { label: 'Falhou', tone: 'bad' }, canceled: { label: 'Cancelado', tone: 'neutral' },
}
export const KEY_TYPES = [
  { value: 'cpf', label: 'CPF' }, { value: 'cnpj', label: 'CNPJ' }, { value: 'email', label: 'E-mail' },
  { value: 'phone', label: 'Celular' }, { value: 'random', label: 'Chave aleatória' },
] as const
const FILTERS = [{ value: '', label: 'Todos' }, { value: 'processing', label: 'Enviando' }, { value: 'paid', label: 'Concluídos' }, { value: 'failed', label: 'Falharam' }]

const PayoutStatus = ({ p }: { p: any }) => p.uncertain
  ? <Badge tone="warn" dot>Confirmando</Badge>
  : <Badge tone={STATUS[p.status]?.tone ?? 'neutral'} dot>{STATUS[p.status]?.label ?? p.status}</Badge>

const destinationText = (d: any) => d?.type === 'account' ? 'Conta cadastrada na conta' : d?.type === 'subaccount' ? `Subconta ${d.label}` : d ? `${d.label ?? 'Chave Pix'} · ${d.key}` : '—'

export function Payouts() {
  const s = useSession()
  // the owner decides where money may go; finance and admins send it there
  const owner = can(s.org?.role, 'payouts.settings')
  const admin = can(s.org?.role, 'payouts.create')
  const [status, setStatus] = useState('')
  const balances = useApi('/v1/balances')
  const payouts = usePagedApi(`/v1/payouts?limit=50${status ? `&status=${status}` : ''}`)
  const destinations = useApi('/v1/payout-destinations')
  const settings = useApi('/v1/payout-settings')
  const [creating, setCreating] = useState<string | null>(null)
  const [addingKey, setAddingKey] = useState(false)
  const toast = useToast()
  const confirm = useConfirm()

  const accounts = (balances.data?.data ?? []) as any[]
  const payable = accounts.filter((a) => a.payouts)

  const sync = async (p: any) => {
    try { await api(`/v1/payouts/${p.id}/sync`, { method: 'POST' }); toast('Saque atualizado') } catch (e) { toast((e as Error).message, 'bad') }
  }
  const removeKey = async (d: any) => {
    if (!(await confirm({ title: 'Remover chave salva?', text: `${d.label} (${d.key}) deixa de receber saques. Os saques já feitos continuam no histórico.`, confirm: 'Remover', danger: true }))) return
    try { await api(`/v1/payout-destinations/${d.id}`, { method: 'DELETE' }); toast('Chave removida') } catch (e) { toast((e as Error).message, 'bad') }
  }
  const saveSettings = async (patch: Record<string, unknown>) => {
    try { await api('/v1/payout-settings', { method: 'PATCH', body: patch }); toast('Segurança atualizada') } catch (e) { toast((e as Error).message, 'bad') }
  }

  return (
    <>
      <PageHeader title="Saques" subtitle="O saldo de cada conta conectada e o dinheiro que sai delas: saque para a sua conta bancária ou Pix para uma chave salva."
        actions={admin && (!balances.data || payable.length > 0) && <Button variant="primary" icon={<I.plus />} disabled={!payable.length} onClick={() => setCreating(payable[0].provider_account_id)}>Novo saque</Button>} />

      <section className="balances" aria-label="Saldos">
        {!balances.data ? [1, 2].map((i) => <Card key={i} className="balance-card"><div className="balance-top"><Skeleton h={18} w={110} /><Skeleton h={22} w={96} r={99} /></div><Skeleton h={12} w={70} /><Skeleton h={30} w={150} r={8} /><Skeleton h={12} w={120} /><Skeleton h={32} w={72} r={8} /></Card>)
          : !accounts.length ? <Card><Empty icon={<I.wallet />} title="Nenhuma conta ativa" text="Conecte uma conta para ver o saldo dela aqui." /></Card>
            : accounts.map((a) => (
              <Card key={a.provider_account_id} className="balance-card">
                <div className="balance-top"><Via provider={a.provider} label={a.label} />{a.payouts ? <Badge tone="ok">Saque pela API</Badge> : <Badge>Saque no painel dela</Badge>}</div>
                {a.error ? <p className="balance-error">{a.error}</p>
                  : a.balance ? <>
                    <span className="balance-label">Disponível</span>
                    <strong className="balance-value num">{money(a.balance.available)}</strong>
                    <span className="balance-sub">{[a.balance.pending != null && `${money(a.balance.pending)} a liberar`, a.balance.blocked ? `${money(a.balance.blocked)} retido` : null].filter(Boolean).join(' · ') || ' '}</span>
                  </>
                    : <p className="balance-sub">Essa conta não informa o saldo pela API.</p>}
                {admin && a.payouts && <Button variant="secondary" size="sm" onClick={() => setCreating(a.provider_account_id)}>Sacar</Button>}
              </Card>
            ))}
      </section>

      <Segmented value={status} onChange={setStatus} options={FILTERS} />
      <Card flush title="Histórico">
        {!payouts.data ? <SkeletonRows n={3} />
          : !payouts.data.data.length ? <Empty icon={<I.wallet />} title="Nenhum saque ainda" text="Os saques feitos pela SuyPay, pelo painel ou pela API, aparecem aqui com a situação de cada um." />
            : <DataList rows={payouts.data.data} rowKey={(p: any) => p.id} onRow={(p: any) => ['pending', 'processing'].includes(p.status) && sync(p)} columns={[
              { key: 'amount', label: 'Valor', render: (p: any) => <Amount cents={p.amount} />, mobile: 'title' },
              { key: 'status', label: 'Situação', render: (p: any) => <PayoutStatus p={p} />, mobile: 'meta' },
              { key: 'to', label: 'Para', render: (p: any) => <span className="ellipsis" style={{ maxWidth: 220, display: 'block' }}>{destinationText(p.destination)}</span>, mobile: 'sub' },
              { key: 'via', label: 'Conta', render: (p: any) => <Via provider={p.provider} /> },
              { key: 'why', label: 'Detalhe', render: (p: any) => <span className="small muted ellipsis" style={{ maxWidth: 200, display: 'block' }} title={p.failure_reason ?? ''}>{p.failure_reason ?? (p.fee != null ? `Taxa ${money(p.fee)}` : '—')}</span>, mobile: 'sub' },
              { key: 'when', label: 'Quando', render: (p: any) => <span className="small" title={date(p.created_at)}>{relative(p.created_at)}</span>, mobile: 'sub' },
            ]} />}
      </Card>
      <MoreRows list={payouts} />

      <Card title="Chaves Pix salvas" subtitle="Saques para terceiros só vão para estas chaves. Uma chave nova fica liberada 1 hora depois de salva."
        actions={owner && <Button size="sm" icon={<I.plus />} onClick={() => setAddingKey(true)}>Salvar chave</Button>} flush>
        {!destinations.data ? <SkeletonRows n={1} />
          : !destinations.data.data.length ? <Empty icon={<I.shield />} title="Nenhuma chave salva" text={owner ? 'Salve a chave Pix de quem vai receber: sua conta pessoal, um sócio, um fornecedor.' : 'Só o dono da empresa salva chaves Pix.'} />
            : <ul className="dest-list">{destinations.data.data.map((d: any) => (
              <li key={d.id}>
                <span className="dest-main"><b>{d.label}</b><small>{KEY_TYPES.find((k) => k.value === d.key_type)?.label} · {d.key}{d.holder_name ? ` · ${d.holder_name}` : ''}</small></span>
                {d.usable ? <Badge tone="ok">Liberada</Badge> : <Badge tone="warn">Libera às {new Date(d.usable_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</Badge>}
                {owner && <Button variant="danger" size="sm" onClick={() => removeKey(d)}>Remover</Button>}
              </li>
            ))}</ul>}
      </Card>

      <Card title="Segurança dos saques">
        {!settings.data ? <div className="skel-rows">{[1, 2].map((i) => <div key={i} className="skel-row" style={{ minHeight: 64 }}><span className="skel-row-main"><Skeleton h={13} w="34%" /><Skeleton h={10} w="72%" /></span><Skeleton h={24} w={40} r={99} /></div>)}</div> : <div className="stack">
          <div className="setting-row">
            <span><b>Saques pela API</b><small>Desligado, só quem entra no painel faz saques. Ligado, chaves de API completas podem sacar para a conta cadastrada ou para as chaves salvas acima. Chaves restritas nunca sacam.</small></span>
            <Switch checked={settings.data.api_enabled} disabled={!owner} label="Saques pela API" onChange={(v) => saveSettings({ api_enabled: v })} />
          </div>
          <div className="setting-row">
            <span><b>Limite de 24 horas</b><small>Soma de todos os saques da empresa em 24 horas, em cada modo. Hoje: {money(settings.data.daily_limit)}.</small></span>
            {owner && <LimitEditor value={settings.data.daily_limit} onSave={(v) => saveSettings({ daily_limit: v })} />}
          </div>
          {!owner && <Notice tone="neutral">Só o dono da empresa muda estas regras e as chaves salvas.</Notice>}
        </div>}
      </Card>

      {creating && <NewPayout accounts={payable} initial={creating} destinations={destinations.data?.data ?? []} onClose={() => setCreating(null)} />}
      {addingKey && <NewDestination onClose={() => setAddingKey(false)} />}
    </>
  )
}

function LimitEditor({ value, onSave }: { value: number; onSave: (v: number) => void }) {
  const [v, setV] = useState(value)
  return <div className="limit-editor"><MoneyInput value={v} onChange={setV} label="Limite de 24 horas" /><Button size="sm" disabled={v === value} onClick={() => onSave(v)}>Salvar</Button></div>
}

function NewPayout({ accounts, initial, destinations, onClose }: { accounts: any[]; initial: string; destinations: any[]; onClose: () => void }) {
  const toast = useToast()
  const [accountId, setAccountId] = useState(initial)
  const account = accounts.find((a) => a.provider_account_id === accountId) ?? accounts[0]
  const kinds = account?.payouts?.destinations ?? []
  const [to, setTo] = useState<string>(kinds.includes('account') ? 'account' : destinations[0]?.id ?? '')
  const [amount, setAmount] = useState(0)
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // one key per opened form: a double click or a retry after a timeout never sends twice
  const idem = useMemo(() => `dash_${crypto.randomUUID()}`, [])

  const options = [
    ...(kinds.includes('account') ? [{ value: 'account', label: 'Conta cadastrada na conta', hint: 'A conta bancária ou chave validada no painel dela' }] : []),
    ...(kinds.includes('pix_key') ? destinations.map((d) => ({ value: d.id, label: d.label, hint: `${d.key}${d.usable ? '' : ' · ainda não liberada'}` })) : []),
  ]
  const available = account?.balance?.available
  const min = account?.payouts?.min_amount ?? 1
  const valid = amount >= min && !!to && (available == null || amount <= available)

  const submit = async () => {
    setBusy(true); setError(null)
    try {
      const p = await api('/v1/payouts', {
        body: { provider_account_id: accountId, amount, description: description || undefined, destination: to === 'account' ? { type: 'account' } : { type: 'pix_key', destination_id: to } },
        headers: { 'Idempotency-Key': idem },
      })
      toast(p.uncertain ? 'A conta não confirmou ainda. Acompanhe no histórico.' : p.status === 'paid' ? 'Saque concluído' : 'Saque enviado', p.status === 'failed' ? 'bad' : 'ok')
      onClose()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={onClose} title="Novo saque" description="O dinheiro sai do saldo da conta escolhida."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!valid} onClick={submit}>Sacar {amount ? money(amount) : ''}</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="De qual conta"><Select block value={accountId} onChange={(v) => { setAccountId(v); setTo('') }} options={accounts.map((a) => ({ value: a.provider_account_id, label: a.label, hint: a.balance ? `Disponível ${money(a.balance.available)}` : undefined }))} /></Field>
      <Field label="Para onde" hint={!options.length ? (kinds.includes('pix_key') ? 'Salve uma chave Pix em Chaves Pix salvas para sacar para ela.' : undefined) : undefined}>
        <Select block value={to || null} onChange={setTo} options={options} placeholder="Escolha o destino" />
      </Field>
      <Field label="Valor" hint={[min > 1 && `Mínimo ${money(min)}.`, account?.payouts?.fee_mode === 'included' ? 'A taxa da conta sai de dentro deste valor.' : 'A taxa da conta, se houver, é somada a este valor.'].filter(Boolean).join(' ')}
        error={available != null && amount > available ? `Passa do disponível (${money(available)}).` : null}>
        <MoneyInput value={amount} onChange={setAmount} size="lg" label="Valor do saque" />
      </Field>
      <Field label="Descrição" optional><Input value={description} maxLength={80} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: Retirada de outubro" /></Field>
    </Dialog>
  )
}

function NewDestination({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const [form, setForm] = useState({ label: '', key_type: 'cpf', key: '', holder_name: '', holder_document: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mask = (v: string) => form.key_type === 'cpf' || form.key_type === 'cnpj' ? maskDocument(v) : form.key_type === 'phone' ? maskPhone(v) : v
  const submit = async () => {
    setBusy(true); setError(null)
    try {
      await api('/v1/payout-destinations', { body: { ...form, holder_name: form.holder_name || undefined, holder_document: form.holder_document || undefined } })
      toast('Chave salva. Ela fica liberada em 1 hora.'); onClose()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="Salvar chave Pix" description="Por segurança, a chave só recebe saques 1 hora depois de salva, e todos os seus webhooks são avisados."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!form.label.trim() || form.key.trim().length < 3} onClick={submit}>Salvar chave</Button></>}>
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="Nome para reconhecer"><Input value={form.label} maxLength={60} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Ex.: Minha conta no Nubank" autoFocus /></Field>
      <Field label="Tipo da chave"><Segmented block size="sm" value={form.key_type} onChange={(v) => setForm({ ...form, key_type: v, key: '' })} options={KEY_TYPES.map((k) => ({ value: k.value, label: k.label }))} /></Field>
      <Field label="Chave" hint="Confira duas vezes: Pix enviado para a chave errada não volta sozinho.">
        <Input value={form.key} onChange={(e) => setForm({ ...form, key: mask(e.target.value) })} inputMode={['cpf', 'cnpj', 'phone'].includes(form.key_type) ? 'numeric' : undefined} autoComplete="off" />
      </Field>
      <Field label="Nome do titular" optional><Input value={form.holder_name} onChange={(e) => setForm({ ...form, holder_name: e.target.value })} /></Field>
      <Field label="CPF ou CNPJ do titular" optional hint="Algumas contas (ClownPay) pedem o titular para transferir a terceiros."><Input value={form.holder_document} onChange={(e) => setForm({ ...form, holder_document: maskDocument(e.target.value) })} inputMode="numeric" /></Field>
    </Dialog>
  )
}
