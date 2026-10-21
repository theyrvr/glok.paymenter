import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Link, useAppNavigate as useNavigate } from '../../lib/router'
import { Amount, Via, MoreRows } from '../../components/bits'
import { I } from '../../components/icons'
import { Qr } from '../../components/Qr'
import { useAccounts } from '../../lib/accounts'
import { api, ApiError } from '../../lib/api'
import { date, FREQUENCY_LABEL, money, SUB_STATUS_LABEL } from '../../lib/format'
import { useCan } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi, usePagedApi } from '../../lib/useApi'
import { Badge, Button, Card, Checkbox, Copy, DataList, Dialog, Empty, Field, Input, MoneyInput, Notice, PageHeader, Segmented, Select, Skeleton, SkeletonRows, Status, useConfirm, useToast, type Tone, SkeletonDetail } from '../../ui'
import { ShareLink } from './PaymentDetail'
import { CustomerFields, emptyCustomer, toCustomer, type CustomerForm, type Need } from './CustomerFields'

const TONE: Record<string, Tone> = { pending: 'warn', active: 'ok', canceled: 'neutral', refused: 'bad', expired: 'neutral', past_due: 'bad' }
export const SubStatus = ({ status }: { status: string }) => <Badge tone={TONE[status] ?? 'neutral'} dot>{SUB_STATUS_LABEL[status] ?? status}</Badge>

const FILTERS = [{ value: '', label: 'Todos' }, { value: 'active', label: 'Ativos' }, { value: 'pending', label: 'Esperando' }, { value: 'past_due', label: 'Atrasados' }, { value: 'canceled', label: 'Cancelados' }]

export function Subscriptions() {
  const nav = useNavigate()
  const can = useCan()
  const [status, setStatus] = useState('')
  const [creating, setCreating] = useState(false)
  const rows = usePagedApi(`/v1/subscriptions?limit=50${status ? `&status=${status}` : ''}`)
  const { data, reload } = rows
  const { ready, list } = useAccounts()
  const able = list.filter((a: any) => a.caps?.pix_automatic && a.methods.includes('pix') && a.pix_automatic_status !== 'unavailable')
  // a card subscription needs an account that charges a card kept in SuyPay's vault: the cycles are SuyPay's own
  const cardAble = list.filter((a: any) => a.caps?.vault_card && a.methods.includes('card'))
  const any = able.length + cardAble.length > 0
  const needsConfirmation = able.some((a: any) => a.pix_automatic_status === 'unknown' && !a.caps?.pix_automatic_always)

  return (
    <>
      <PageHeader title="Assinaturas" subtitle="Pix Automático, que o cliente autoriza uma vez no app do banco, e cartão, que o cliente cadastra uma vez e a SuyPay cobra a cada ciclo."
        actions={can('payments.create') && <Button variant="primary" icon={<I.plus />} disabled={ready && !any} onClick={() => setCreating(true)}>Nova assinatura</Button>} />
      {ready && !any && (
        <Notice tone="info" action={<Button size="sm" onClick={() => nav(list.length ? '/app/connections' : '/app/connections?connect=1')}>{list.length ? 'Ver contas' : 'Conectar conta'}</Button>}>
          Nenhuma conta disponível para assinaturas. Conecte uma conta que faça Pix Automático ou cartão.
        </Notice>
      )}
      {ready && needsConfirmation && <Notice tone="warn" action={<Button size="sm" onClick={() => nav('/app/connections')}>Ver contas</Button>}>
        Há contas cujo Pix Automático ainda não foi confirmado. Confira a liberação antes de criar uma cobrança.
      </Notice>}
      <Segmented value={status} onChange={setStatus} options={FILTERS} />
      <Card flush>
        {!data ? <SkeletonRows n={4} h={36} />
          : !data.data.length ? (
            <Empty icon={<I.repeat />} title={status ? 'Nada aqui' : 'Nenhuma assinatura ainda'} text={status ? 'Tente outro filtro.' : 'Bom para mensalidades, planos e clubes. O cliente aprova uma vez e cada ciclo é cobrado sozinho.'}
              action={!status && any && can('payments.create') && <Button variant="primary" onClick={() => setCreating(true)}>Criar a primeira</Button>} />
          ) : (
            <DataList rows={data.data} rowKey={(s: any) => s.id} onRow={(s: any) => nav(`/app/subscriptions/${s.id}`)} columns={[
              { key: 'amount', label: 'Valor', render: (s: any) => s.amount != null ? <Amount cents={s.amount} /> : <span className="muted">Variável</span>, mobile: 'title' },
              { key: 'status', label: 'Situação', render: (s: any) => <SubStatus status={s.status} />, mobile: 'meta' },
              { key: 'customer', label: 'Cliente', render: (s: any) => <span className="ellipsis" style={{ maxWidth: 200, display: 'block' }}>{s.customer?.name}</span>, mobile: 'sub' },
              { key: 'freq', label: 'Frequência', render: (s: any) => <span className="small">{FREQUENCY_LABEL[s.frequency]}</span>, mobile: 'sub' },
              { key: 'next', label: 'Próxima cobrança', render: (s: any) => <span className="muted small">{s.status === 'active' && s.next_charge_date ? date(s.next_charge_date, false) : '—'}</span> },
              { key: 'via', label: 'Forma', render: (s: any) => s.method === 'card' ? <span className="small">Cartão</span> : <Via provider={s.provider} /> },
            ]} />
          )}
      </Card>
      <MoreRows list={rows} />
      {creating && <NewSubscription pix={able} card={cardAble} onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); reload(); nav(`/app/subscriptions/${id}`) }} />}
    </>
  )
}

const FREQS = ['monthly', 'weekly', 'quarterly', 'semiannually', 'annually'].map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }))

type SubMethod = 'pix_automatic' | 'card'

function NewSubscription({ pix, card, onClose, onDone }: { pix: any[]; card: any[]; onClose: () => void; onDone: (id: string) => void }) {
  const s = useSession()
  const toast = useToast()
  const [method, setMethod] = useState<SubMethod>(pix.length ? 'pix_automatic' : 'card')
  const [customer, setCustomer] = useState<CustomerForm>(emptyCustomer)
  const [frequency, setFrequency] = useState('monthly')
  const [variable, setVariable] = useState(false)
  const [amount, setAmount] = useState(4990)
  const [description, setDescription] = useState('')
  const [account, setAccount] = useState<string | null>(null)
  const [retry, setRetry] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; param?: string } | null>(null)
  const isCard = method === 'card'
  const accounts = isCard ? card : pix
  const chosen = accounts.find((a) => a.id === account) ?? accounts[0]
  const needsAddress = !isCard && (account
    ? chosen?.caps?.pix_automatic_requires?.includes('address')
    : accounts.some((a) => a.caps?.pix_automatic_requires?.includes('address')))
  const errors = error?.param ? { [error.param]: error.message } : {}
  const pick = (m: SubMethod) => { setMethod(m); setAccount(null); setError(null); if (m === 'card') setVariable(false) }

  const submit = async () => {
    setBusy(true); setError(null)
    try {
      const r = await api('/v1/subscriptions', {
        body: {
          method, customer: toCustomer(customer, needsAddress), frequency, description: description || undefined, retry,
          amount: variable ? undefined : amount, first_amount: amount, provider_account_id: account ?? undefined,
        },
      })
      toast(isCard ? 'Assinatura criada. Envie o link para o cliente cadastrar o cartão.' : 'Pix Automático criado. Mande o QR Code para o cliente aprovar.')
      onDone(r.id)
    } catch (e) { setError({ message: (e as Error).message, param: e instanceof ApiError ? e.param : undefined }) } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={onClose} title="Nova assinatura" description={s.mode === 'test' ? 'Modo de teste: nenhum dinheiro de verdade.' : isCard ? 'O cliente recebe um link, cadastra o cartão e paga o primeiro ciclo. Os próximos são cobrados sozinhos.' : 'O cliente recebe um QR Code. Ao pagar o primeiro ciclo, ele autoriza os próximos.'}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={!accounts.length || customer.name.trim().length < 2 || (!isCard && !customer.document) || amount <= 0} onClick={submit}>{isCard ? 'Criar e gerar link' : 'Criar e gerar QR Code'}</Button></>}>
      {error && !error.param && <Notice tone="bad">{error.message}</Notice>}
      {pix.length > 0 && card.length > 0 && <Segmented block value={method} onChange={pick} options={[{ value: 'pix_automatic', label: 'Pix Automático' }, { value: 'card', label: 'Cartão' }]} />}
      <Field label="Cobrar"><Select block value={frequency} onChange={setFrequency} options={FREQS} /></Field>
      <Field label={variable ? 'Valor do primeiro ciclo' : 'Valor de cada ciclo'} error={errors.amount}>
        <MoneyInput size="lg" value={amount} onChange={setAmount} />
      </Field>
      {!isCard && <Checkbox checked={variable} onChange={setVariable}>O valor muda a cada ciclo (conta de consumo, por exemplo)</Checkbox>}
      <CustomerFields value={customer} onChange={setCustomer} required={(isCard ? [] : needsAddress ? ['document', 'address'] : ['document']) as Need[]} errors={errors} address={needsAddress} />
      <Field label="Descrição" optional hint={isCard ? 'Aparece na página de pagamento e na fatura do cartão.' : 'O cliente vê no app do banco ao aprovar.'}><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: Plano mensal" maxLength={140} /></Field>
      {accounts.length > 1 && <Field label="Conta" hint={isCard ? 'Sem escolher, cada ciclo segue as suas regras de roteamento.' : undefined}><Select block value={account ?? (isCard ? '' : accounts[0].id)} onChange={(v) => setAccount(v || null)} options={[...(isCard ? [{ value: '', label: 'Pelas regras' }] : []), ...accounts.map((a) => ({ value: a.id, label: a.label }))]} /></Field>}
      <Checkbox checked={retry} onChange={setRetry}>{isCard ? 'Se o cartão recusar um ciclo, tentar de novo (3 vezes, a cada 2 dias)' : 'Se faltar saldo, o banco tenta de novo (até 3 vezes em 7 dias)'}</Checkbox>
    </Dialog>
  )
}

export function SubscriptionDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const can = useCan()
  const toast = useToast()
  const confirm = useConfirm()
  const { data: sub, reload, error } = useApi(`/v1/subscriptions/${id}`)
  const [busy, setBusy] = useState<string | null>(null)
  const [charge, setCharge] = useState<number | null>(null)

  const act = async (name: string, path: string, body: unknown, ok: string) => {
    setBusy(name)
    try { await api(path, { method: 'POST', body }); await reload(); toast(ok) } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(null) }
  }
  if (error) return <Notice tone="bad">{error.message}</Notice>
  if (!sub) return <SkeletonDetail />

  const card = sub.method === 'card'
  const open = ['pending', 'active', 'past_due'].includes(sub.status)
  const cancel = async () => {
    if (!(await confirm({ title: 'Cancelar esta assinatura?', text: card ? 'Nenhum ciclo novo será cobrado no cartão. O cartão continua salvo.' : 'Nenhum ciclo novo será cobrado. O cliente vê o cancelamento no app do banco.', confirm: 'Cancelar assinatura', danger: true }))) return
    act('cancel', `/v1/subscriptions/${sub.id}/cancel`, {}, 'Assinatura cancelada')
  }

  return (
    <>
      <Link to="/app/subscriptions" className="back"><I.back />Assinaturas</Link>
      <div className="pay-hero">
        <div className="row wrap" style={{ gap: 12 }}><span className="pay-amount">{sub.amount != null ? money(sub.amount) : 'Valor variável'}</span><SubStatus status={sub.status} /></div>
        <div className="pay-meta"><span>{FREQUENCY_LABEL[sub.frequency]}</span><span>{sub.customer?.name}</span><span>desde {date(sub.start_date, false)}</span><Copy text={sub.id} label={sub.id} /></div>
        <div className="btn-row">
          {sub.mode === 'test' && sub.provider === 'sandbox' && sub.status === 'pending' && <Button variant="primary" icon={<I.check />} loading={busy === 'sim'} onClick={() => act('sim', `/v1/subscriptions/${sub.id}/simulate`, {}, 'Cliente aprovou (teste)')}>Simular aprovação</Button>}
          {(card ? ['active', 'past_due'].includes(sub.status) : sub.status === 'active' && ['asaas', 'sandbox'].includes(sub.provider)) && can('payments.create') && <Button icon={<I.plus />} onClick={() => setCharge(sub.amount ?? 0)}>Cobrar ciclo agora</Button>}
          {open && can('payments.refund') && <Button variant="danger" loading={busy === 'cancel'} onClick={cancel}>Cancelar</Button>}
        </div>
      </div>

      <div className="grid grid-main">
        <div className="stack">
          {sub.status === 'pending' && sub.approval?.qr_code && (
            <Card title="Para o cliente aprovar" subtitle="Ele escaneia no app do banco, paga o primeiro ciclo e autoriza os próximos.">
              <div className="qr">
                <Qr value={sub.approval.qr_code} image={sub.approval.qr_code_base64} />
                <div className="stack grow" style={{ gap: 10, width: '100%', minWidth: 0 }}>
                  <div className="payload">{sub.approval.qr_code}</div>
                  <div className="btn-row">
                    <Button icon={<I.copy />} onClick={() => { navigator.clipboard.writeText(sub.approval.qr_code); toast('Código copiado') }}>Copiar código</Button>
                    {sub.approval.url && <Button iconRight={<I.external />} onClick={() => window.open(sub.approval.url, '_blank')}>Abrir página</Button>}
                  </div>
                </div>
              </div>
            </Card>
          )}
          {card && sub.status === 'pending' && sub.approval?.url && (
            <Card title="Para o cliente cadastrar o cartão" subtitle="Ele abre o link, digita o cartão e paga o primeiro ciclo. Os próximos são cobrados sozinhos.">
              <div className="stack" style={{ gap: 12 }}>
                <div className="payload payment-url">{sub.approval.url}</div>
                <div className="btn-row">
                  <ShareLink url={sub.approval.url} />
                  <Button iconRight={<I.external />} onClick={() => window.open(sub.approval.url, '_blank', 'noopener,noreferrer')}>Abrir página</Button>
                </div>
              </div>
            </Card>
          )}
          {sub.status === 'refused' && <Notice tone="bad">{card ? 'A primeira cobrança no cartão foi recusada. Peça outro cartão ao cliente e crie uma nova assinatura.' : 'O cliente não aprovou, ou o banco dele não confirmou a autorização. Crie um novo Pix Automático se quiser tentar de novo.'}</Notice>}
          {sub.status === 'past_due' && <Notice tone="bad">Os ciclos no cartão falharam em todas as tentativas. Cobre agora quando o cliente resolver com o banco, ou peça outro cartão.</Notice>}
          <Card title="Ciclos cobrados" flush>
            {!sub.payments.length ? <div className="card-body muted small">{sub.status === 'pending' ? (card ? 'O primeiro ciclo aparece aqui quando o cliente pagar pelo link.' : 'O primeiro ciclo aparece aqui quando o cliente aprovar.') : 'Nenhum ciclo ainda.'}</div>
              : <DataList rows={sub.payments} rowKey={(p: any) => p.id} onRow={(p: any) => nav(`/app/payments/${p.id}`)} dense columns={[
                  { key: 'amount', label: 'Valor', render: (p: any) => <Amount cents={p.amount} />, mobile: 'title' },
                  { key: 'status', label: 'Situação', render: (p: any) => <Status status={p.status} />, mobile: 'meta' },
                  { key: 'when', label: 'Data', render: (p: any) => <span className="muted small">{date(p.paid_at ?? p.created_at)}</span>, align: 'right', mobile: 'sub' },
                ]} />}
          </Card>
        </div>
        <div className="stack">
          <Card title="Detalhes">
            <dl className="kv">
              <div><dt>Cliente</dt><dd>{sub.customer?.name}</dd></div>
              <div><dt>Documento</dt><dd className="mono">{sub.customer?.document ?? '—'}</dd></div>
              <div><dt>Primeiro ciclo</dt><dd className="num">{money(sub.first_amount)}</dd></div>
              <div><dt>Próxima cobrança</dt><dd>{sub.status === 'active' && sub.next_charge_date ? date(sub.next_charge_date, false) : '—'}</dd></div>
              <div><dt>Forma</dt><dd>{card ? 'Cartão salvo' : 'Pix Automático'}</dd></div>
              <div><dt>Nova tentativa</dt><dd>{sub.retry ? (card ? 'Sim, 3 vezes, a cada 2 dias' : 'Sim, até 3 vezes') : 'Não'}</dd></div>
              {card ? sub.failed_attempts > 0 && <div><dt>Falhas seguidas</dt><dd className="num">{sub.failed_attempts}</dd></div> : <div><dt>Conta</dt><dd><Via provider={sub.provider} /></dd></div>}
              {sub.description && <div><dt>Descrição</dt><dd>{sub.description}</dd></div>}
            </dl>
          </Card>
          {sub.provider === 'woovi' && sub.status === 'active' && <Notice tone="info">Na Woovi, cada ciclo é criado sozinho 4 dias antes do vencimento e aparece em Pagamentos.</Notice>}
        </div>
      </div>

      <Dialog open={charge !== null} onClose={() => setCharge(null)} title="Cobrar um ciclo" description={card ? 'O cartão salvo é cobrado agora, pela conta que as suas regras escolherem.' : 'O banco do cliente debita na data de vencimento, daqui a 3 dias.'} size="sm"
        footer={<><Button variant="ghost" onClick={() => setCharge(null)}>Cancelar</Button><Button variant="primary" loading={busy === 'charge'} disabled={!charge} onClick={async () => {
          const due = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10)
          await act('charge', `/v1/subscriptions/${sub.id}/charge`, card ? { amount: charge } : { amount: charge, due_date: due }, card ? 'Cobrança feita no cartão' : 'Ciclo enviado ao banco do cliente'); setCharge(null)
        }}>Cobrar {money(charge)}</Button></>}>
        <Field label="Valor deste ciclo"><MoneyInput size="lg" value={charge ?? 0} onChange={setCharge} /></Field>
      </Dialog>
    </>
  )
}
