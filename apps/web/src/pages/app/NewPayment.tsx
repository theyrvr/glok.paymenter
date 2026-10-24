import { useEffect, useRef, useState } from 'react'
import { useAppNavigate as useNavigate } from '../../lib/router'
import { I } from '../../components/icons'
import { requirements, useAccounts } from '../../lib/accounts'
import { api, ApiError } from '../../lib/api'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { money } from '../../lib/format'
import { Button, Dialog, Field, Input, MoneyInput, Notice, Segmented, Select, Stepper, providerName, useToast } from '../../ui'
import { CustomerFields, emptyCustomer, toCustomer, type CustomerForm } from './CustomerFields'

type Method = 'pix' | 'pix_due' | 'choose' | 'choose_due' | 'boleto' | 'card'

const EXPIRY = [{ value: 30, label: '30 min' }, { value: 60, label: '1 hora' }, { value: 1440, label: '1 dia' }, { value: 4320, label: '3 dias' }]

function todayInBrazil() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

export function NewPayment({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate()
  const toast = useToast()
  const s = useSession()
  const { ready, list } = useAccounts()
  const [method, setMethod] = useState<Method>('choose')
  const [amount, setAmount] = useState(4990)
  const [description, setDescription] = useState('')
  const [customer, setCustomer] = useState<CustomerForm>(emptyCustomer)
  const [token, setToken] = useState('')
  const [installments, setInstallments] = useState(1)
  const [expiry, setExpiry] = useState(60)
  const [pixDueDate, setPixDueDate] = useState('')
  const [more, setMore] = useState(false)
  const [meta, setMeta] = useState<[string, string][]>([])
  const [ip, setIp] = useState('')
  const [splits, setSplits] = useState<Part[]>([])
  const subs = useApi(open ? '/v1/subaccounts?limit=100' : null, [open])
  const receivable = ((subs.data?.data ?? []) as any[]).filter((x) => x.status === 'active' || x.status === 'pending')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; param?: string } | null>(null)

  // card without a token from the merchant's own form: a link where the buyer types the card on SuyPay's page
  const cardLink = method === 'card' && !token.trim()
  const duePix = method === 'pix_due' || method === 'choose_due'
  const choiceLink = method === 'choose' || method === 'choose_due'
  const dueAccounts = list.filter((a: any) => a.methods?.includes('pix') && a.caps?.pix_due_date)
  const linkCard = (a: any) => a.methods?.includes('card') && (a.caps?.public_card_checkout || a.caps?.vault_card)
  // on a link the page asks the buyer for what an account needs, so nothing is required here
  const req = method === 'choose_due'
    ? { able: dueAccounts, required: [] as ReturnType<typeof requirements>['required'], hints: {}, maxInstallments: 1 }
    : method === 'pix_due'
      ? requirements(dueAccounts, 'pix', true)
      : method === 'choose' || cardLink
    ? { able: list.filter((a: any) => cardLink ? linkCard(a) : a.methods?.includes('pix') || a.methods?.includes('boleto') || linkCard(a)), required: [] as ReturnType<typeof requirements>['required'], hints: {}, maxInstallments: 1 }
    : requirements(list, method)
  const missing = req.required.filter((n) => n === 'address' ? false : !customer[n].trim())
  const errors = error?.param ? { [error.param]: error.message } : {}

  const submit = async () => {
    setBusy(true); setError(null)
    try {
      const p = await api('/v1/payments', {
        body: {
          method: choiceLink || cardLink ? undefined : method === 'pix_due' ? 'pix' : method, payment_methods: cardLink ? ['card'] : undefined,
          pix_due_date: duePix ? pixDueDate : undefined, amount, description: description || undefined,
          customer: { ...toCustomer(customer, false), ip: ip.trim() || undefined },
          metadata: Object.fromEntries(meta.filter(([k]) => k.trim()).map(([k, v]) => [k.trim(), v])),
          card: method === 'card' && !cardLink ? { token: token.trim(), installments } : undefined,
          expires_in_minutes: method === 'pix' || choiceLink || cardLink ? expiry : undefined,
          splits: splits.some((p) => p.id) ? splits.filter((p) => p.id).map((p) => p.mode === 'all' ? { subaccount_id: p.id } : p.mode === 'pct' ? { subaccount_id: p.id, percentage: p.pct } : { subaccount_id: p.id, amount: p.cents }) : undefined,
        },
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      })
      onClose()
      setCustomer(emptyCustomer); setDescription(''); setToken(''); setInstallments(1); setMeta([]); setIp(''); setMore(false); setSplits([]); setPixDueDate('')
      if (p.status === 'failed') toast('A cobrança não passou. Veja o motivo.', 'bad')
      else if (method === 'card' && !cardLink && p.status === 'succeeded') toast('Pagamento aprovado')
      else if (p.payment_url) {
        try { await navigator.clipboard.writeText(p.payment_url); toast('Cobrança criada. Link de pagamento copiado.') }
        catch { toast('Cobrança criada. O link está nos detalhes do pagamento.') }
      }
      else toast('Cobrança criada')
      nav(`/app/payments/${p.id}`)
    } catch (e) {
      setError({ message: (e as Error).message, param: e instanceof ApiError ? e.param : undefined })
    } finally { setBusy(false) }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Nova cobrança" description={s.mode === 'test' ? 'Modo de teste: nenhum dinheiro de verdade.' : undefined}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={customer.name.trim().length < 2 || amount <= 0 || missing.length > 0 || (duePix && !pixDueDate) || (ready && !req.able.length)} onClick={submit}>Criar cobrança</Button></>}>
      {error && !error.param && <Notice tone="bad">{error.message}</Notice>}
      <Field label="Quem escolhe a forma de pagamento"><Select block value={method} onChange={(m) => { setMethod(m); setError(null) }} options={[
        { value: 'choose', label: 'O cliente, pelo link' }, { value: 'choose_due', label: 'Pix com vencimento, pelo link' }, { value: 'pix', label: 'Pix imediato' }, { value: 'pix_due', label: 'Pix com vencimento' }, { value: 'boleto', label: 'Boleto' }, { value: 'card', label: 'Cartão' },
      ]} /></Field>
      {ready && !req.able.length && (
        <Notice tone="warn" action={<Button size="sm" onClick={() => { onClose(); nav('/app/connections?connect=1') }}>Conectar conta</Button>}>
          Nenhuma conta conectada {s.mode === 'test' ? 'no modo de teste ' : ''}aceita {method === 'choose' ? 'pagamentos' : method === 'choose_due' || method === 'pix_due' ? 'Pix com vencimento' : method === 'card' ? 'cartão' : method === 'pix' ? 'Pix' : 'boleto'}.
        </Notice>
      )}
      <Field label="Valor" error={errors.amount}><MoneyInput size="lg" value={amount} onChange={setAmount} /></Field>
      <CustomerFields value={customer} onChange={setCustomer} required={req.required} hints={req.hints} errors={errors} />
      <Field label="Descrição" optional hint="Aparece para o cliente no Pix e no boleto." error={errors.description}><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: Pedido 1042" /></Field>
      {duePix && <Field label="Vencimento do Pix" error={errors.pix_due_date} hint="As regras após o vencimento dependem do PSP: o Asaas mantém o QR válido por até 12 meses; Efí, Inter e Woovi estão configurados sem dias extras. O PSP ajusta fins de semana e feriados.">
        <Input type="date" min={todayInBrazil()} value={pixDueDate} onChange={(e) => setPixDueDate(e.target.value)} />
      </Field>}
      {(method === 'pix' || choiceLink || cardLink) && (
        <Field label={method === 'pix' ? 'O Pix vale por' : 'O link vale por'}><Segmented size="sm" value={expiry} onChange={setExpiry} options={EXPIRY} /></Field>
      )}
      {method === 'choose' && <p className="field-msg">O link mostra apenas as formas disponíveis nas contas conectadas. CPF, e-mail e endereço podem ser necessários para boleto e algumas contas.</p>}
      {method === 'choose_due' && <p className="field-msg">O link oferece somente Pix com vencimento e só passa por contas compatíveis.</p>}
      {method === 'card' && (
        <div className={cardLink ? undefined : 'grid grid-2'}>
          <Field label="Token do cartão" optional error={errors['card.token']}
            hint={cardLink ? 'Sem token, a SuyPay cria um link só de cartão: o cliente digita o cartão na página de pagamento.' : 'Vem do formulário de cartão do seu site. O número do cartão nunca passa pela SuyPay.'}>
            <Input className="mono" value={token} onChange={(e) => setToken(e.target.value)} placeholder="tok_…" />
          </Field>
          {!cardLink && <Field label="Parcelas" hint={req.maxInstallments > 1 ? `Até ${req.maxInstallments}x nas contas conectadas.` : 'As contas conectadas só aceitam à vista.'}>
            <Stepper value={installments} onChange={setInstallments} min={1} max={req.maxInstallments} />
          </Field>}
        </div>
      )}
      {receivable.length > 0 && <SplitEditor value={splits} onChange={setSplits} subaccounts={receivable} amount={amount} accounts={list} method={method} error={error?.param === 'splits' ? error.message : undefined} />}
      {!(more || /^(metadata|customer\.ip)/.test(error?.param ?? '')) ? <Button variant="ghost" size="sm" icon={<I.plus />} onClick={() => setMore(true)} style={{ alignSelf: 'flex-start' }}>Mais opções</Button> : (
        <>
          <MetadataEditor value={meta} onChange={setMeta} error={Object.entries(errors).find(([k]) => k.startsWith('metadata'))?.[1]} />
          <Field label="IP do comprador" optional hint="Ajuda o antifraude no cartão. Se ficar vazio, a SuyPay usa o IP de quem criou a cobrança." error={errors['customer.ip']}>
            <Input className="mono" value={ip} onChange={(e) => setIp(e.target.value)} placeholder="177.12.34.56" inputMode="decimal" autoComplete="off" />
          </Field>
        </>
      )}
      {s.mode === 'test' && <p className="xs muted" style={{ margin: 0 }}>Para testar: valores terminados em ,99 simulam uma conta fora do ar, e cartão com final ,13 é recusado.</p>}
    </Dialog>
  )
}

/**
 * Keys for rows kept only by position (the lists below): removing one in the middle takes that row out, and it is
 * that row that closes (ui/flow.ts), not the last one with the values shifted up.
 */
function useRowKeys(count: number) {
  const ref = useRef({ keys: [] as number[], next: 0 })
  const r = ref.current
  while (r.keys.length < count) r.keys.push(r.next++)
  if (r.keys.length > count) r.keys.length = count
  return { keys: r.keys, drop: (i: number) => { r.keys.splice(i, 1) } }
}

/** Key/value pairs saved on the payment, used by rules and copied to the account when it keeps them */
function MetadataEditor({ value, onChange, error }: { value: [string, string][]; onChange: (v: [string, string][]) => void; error?: string }) {
  const set = (i: number, k: 0 | 1, v: string) => onChange(value.map((row, j) => (j === i ? (k ? [row[0], v] : [v, row[1]]) : row)))
  const rows = useRowKeys(value.length)
  return (
    <Field label="Informações extras" optional error={error} hint="Ficam na cobrança, valem nas regras e vão junto para a conta que tiver onde guardar.">
      <div className="meta-edit">
        {value.map(([k, v], i) => (
          <div key={rows.keys[i]} className="meta-row">
            <Input className="mono" value={k} maxLength={40} onChange={(e) => set(i, 0, e.target.value)} placeholder="pedido" aria-label="Nome" />
            <Input value={v} maxLength={500} onChange={(e) => set(i, 1, e.target.value)} placeholder="1042" aria-label="Valor" />
            <button type="button" className="icon-btn" aria-label="Remover" onClick={() => { rows.drop(i); onChange(value.filter((_, j) => j !== i)) }}><I.x /></button>
          </div>
        ))}
        {value.length < 50 && <Button size="sm" icon={<I.plus />} onClick={() => onChange([...value, ['', '']])} style={{ alignSelf: 'flex-start' }}>Adicionar</Button>}
      </div>
    </Field>
  )
}

type Part = { id: string; mode: 'brl' | 'pct' | 'all'; cents: number; pct: number }

/** Parts of the amount for subaccounts. They must share one connected account: the payment goes through it. */
function SplitEditor({ value, onChange, subaccounts, amount, accounts, method, error }:
  { value: Part[]; onChange: (v: Part[]) => void; subaccounts: any[]; amount: number; accounts: any[]; method: Method; error?: string }) {
  const first = subaccounts.find((x) => x.id === value.find((p) => p.id)?.id)
  const account = first && accounts.find((a: any) => a.id === first.provider_account_id)
  const split = account?.caps?.split
  const duePix = method === 'pix_due' || method === 'choose_due'
  const options = subaccounts.filter((x) => (!first || x.provider_account_id === first.provider_account_id) && (!duePix || accounts.find((a: any) => a.id === x.provider_account_id)?.caps?.pix_due_date))
  const set = (i: number, patch: Partial<Part>) => onChange(value.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  const cents = (p: Part) => (p.mode === 'pct' ? Math.floor((amount * p.pct) / 100) : p.cents)
  const total = value.filter((p) => p.id).reduce((t, p) => t + cents(p), 0)
  const normalizedMethod = duePix ? 'pix' : method
  const methodOk = !split || method === 'choose' || split.methods.includes(normalizedMethod) && (!duePix || !!account?.caps?.pix_due_date)
  const rows = useRowKeys(value.length)
  useEffect(() => {
    if (split?.whole && value.length && (value[0].mode !== 'all' || value.length > 1)) onChange([{ ...value[0], mode: 'all' }])
  }, [split?.whole, value]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!value.length) return <Button variant="ghost" size="sm" icon={<I.split />} onClick={() => onChange([{ id: '', mode: 'brl', cents: 0, pct: 10 }])} style={{ alignSelf: 'flex-start' }}>Dividir o valor com subcontas</Button>
  // Some accounts receive the whole charge inside one subaccount instead of splitting it.
  if (split?.whole) {
    const p = value[0]
    return (
      <Field label="Receber numa subconta" error={error ?? (!methodOk ? `Essa conta só cria cobranças de subconta por ${split.methods.map((m: string) => ({ pix: 'Pix', card: 'cartão', boleto: 'boleto' }[m])).join(', ')}.` : undefined)}
        hint={`${account ? providerName(account.provider) : 'Essa conta'} não divide uma venda: a cobrança inteira entra no saldo da subconta, que paga a taxa.`}>
        <div className="meta-edit">
          <div className="meta-row split-row">
            <Select block value={p.id || null} onChange={(v) => onChange([{ ...p, id: v, mode: 'all' }])} placeholder="Subconta"
              options={options.map((x) => ({ value: x.id, label: x.name, hint: x.status === 'pending' ? 'em cadastro' : undefined }))} />
            <button type="button" className="icon-btn" aria-label="Remover" onClick={() => onChange([])}><I.x /></button>
          </div>
        </div>
      </Field>
    )
  }
  return (
    <Field label="Dividir o valor" error={error ?? (total >= amount && amount > 0 ? 'As partes precisam somar menos que o valor: a conta principal fica com o resto e paga as taxas.' : !methodOk ? `Essa conta só divide por ${split.methods.map((m: string) => ({ pix: 'Pix', card: 'cartão', boleto: 'boleto' }[m])).join(', ')}.` : undefined)}
      hint={`Fica com a conta principal: ${money(Math.max(0, amount - total))}, antes das taxas.${account ? ` A cobrança vai pela conta ${account.label}.` : ''}`}>
      <div className="meta-edit">
        {value.map((p, i) => (
          <div key={rows.keys[i]} className="meta-row split-row">
            <Select block value={p.id || null} onChange={(v) => set(i, { id: v })} placeholder="Subconta"
              options={options.filter((x) => x.id === p.id || !value.some((q) => q.id === x.id)).map((x) => ({ value: x.id, label: x.name, hint: x.status === 'pending' ? 'em cadastro' : undefined }))} />
            <Segmented size="sm" value={p.mode} onChange={(m) => set(i, { mode: m })} options={[{ value: 'brl', label: 'R$' }, { value: 'pct', label: '%' }]} />
            {p.mode === 'brl' ? <MoneyInput value={p.cents} onChange={(c) => set(i, { cents: c })} label="Valor da parte" />
              : <Input value={String(p.pct)} inputMode="decimal" onChange={(e) => set(i, { pct: Math.min(99.99, Math.max(0, Number(e.target.value.replace(',', '.')) || 0)) })} suffix="%" aria-label="Porcentagem" />}
            <button type="button" className="icon-btn" aria-label="Remover" onClick={() => { rows.drop(i); onChange(value.filter((_, j) => j !== i)) }}><I.x /></button>
          </div>
        ))}
        {value.length < Math.min(options.length, split?.max_parts ?? 10) && <Button size="sm" icon={<I.plus />} onClick={() => onChange([...value, { id: '', mode: 'brl', cents: 0, pct: 10 }])} style={{ alignSelf: 'flex-start' }}>Outra subconta</Button>}
      </div>
    </Field>
  )
}
