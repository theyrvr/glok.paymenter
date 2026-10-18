import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { I } from '../../components/icons'
import { requirements, useAccounts } from '../../lib/accounts'
import { api, ApiError } from '../../lib/api'
import { useSession } from '../../lib/session'
import { Button, Dialog, Field, Input, MoneyInput, Notice, Segmented, Stepper, useToast } from '../../ui'
import { CustomerFields, emptyCustomer, toCustomer, type CustomerForm } from './CustomerFields'

type Method = 'pix' | 'boleto' | 'card'

const EXPIRY = [{ value: 30, label: '30 min' }, { value: 60, label: '1 hora' }, { value: 1440, label: '1 dia' }, { value: 4320, label: '3 dias' }]

export function NewPayment({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate()
  const toast = useToast()
  const s = useSession()
  const { ready, list } = useAccounts()
  const [method, setMethod] = useState<Method>('pix')
  const [amount, setAmount] = useState(4990)
  const [description, setDescription] = useState('')
  const [customer, setCustomer] = useState<CustomerForm>(emptyCustomer)
  const [token, setToken] = useState('')
  const [installments, setInstallments] = useState(1)
  const [expiry, setExpiry] = useState(60)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; param?: string } | null>(null)

  const req = requirements(list, method)
  const missing = req.required.filter((n) => n === 'address' ? false : !customer[n].trim())
  const errors = error?.param ? { [error.param]: error.message } : {}

  const submit = async () => {
    setBusy(true); setError(null)
    try {
      const p = await api('/v1/payments', {
        body: {
          method, amount, description: description || undefined,
          customer: toCustomer(customer, false),
          card: method === 'card' ? { token: token || 'tok_teste', installments } : undefined,
          expires_in_minutes: method === 'pix' ? expiry : undefined,
        },
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      })
      onClose()
      setCustomer(emptyCustomer); setDescription(''); setToken(''); setInstallments(1)
      if (p.status === 'failed') toast('A cobrança não passou. Veja o motivo.', 'bad')
      else if (method === 'card') toast('Pagamento aprovado')
      else if (p.payment_url) { navigator.clipboard?.writeText(p.payment_url).catch(() => {}); toast('Cobrança criada. Link de pagamento copiado.') }
      else toast('Cobrança criada')
      nav(`/app/payments/${p.id}`)
    } catch (e) {
      setError({ message: (e as Error).message, param: e instanceof ApiError ? e.param : undefined })
    } finally { setBusy(false) }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Nova cobrança" description={s.mode === 'test' ? 'Modo de teste: nenhum dinheiro de verdade.' : undefined}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} disabled={customer.name.trim().length < 2 || amount <= 0 || missing.length > 0 || (ready && !req.able.length)} onClick={submit}>Criar cobrança</Button></>}>
      {error && !error.param && <Notice tone="bad" icon={<I.x />}>{error.message}</Notice>}
      <Segmented block value={method} onChange={(m) => { setMethod(m); setError(null) }} options={[
        { value: 'pix', label: <span className="seg-label"><I.pix width={14} />Pix</span> },
        { value: 'boleto', label: <span className="seg-label"><I.barcode width={15} />Boleto</span> },
        { value: 'card', label: <span className="seg-label"><I.card width={15} />Cartão</span> },
      ]} />
      {ready && !req.able.length && (
        <Notice tone="warn" icon={<I.alert />} action={<Button size="sm" onClick={() => { onClose(); nav('/app/connections?connect=1') }}>Conectar conta</Button>}>
          Nenhuma conta conectada {s.mode === 'test' ? 'no modo de teste ' : ''}aceita {method === 'card' ? 'cartão' : method === 'pix' ? 'Pix' : 'boleto'}.
        </Notice>
      )}
      <Field label="Valor" error={errors.amount}><MoneyInput size="lg" value={amount} onChange={setAmount} /></Field>
      <CustomerFields value={customer} onChange={setCustomer} required={req.required} hints={req.hints} errors={errors} />
      <Field label="Descrição" optional hint="Aparece para o cliente no Pix e no boleto." error={errors.description}><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: Pedido 1042" /></Field>
      {method === 'pix' && (
        <Field label="O Pix vale por"><Segmented size="sm" value={expiry} onChange={setExpiry} options={EXPIRY} /></Field>
      )}
      {method === 'card' && (
        <div className="grid grid-2">
          <Field label="Token do cartão" optional={s.mode === 'test'} hint="Vem do formulário de cartão do seu site. O número do cartão nunca passa pelo Glok." error={errors['card.token']}>
            <Input className="mono" value={token} onChange={(e) => setToken(e.target.value)} placeholder="tok_…" />
          </Field>
          <Field label="Parcelas" hint={req.maxInstallments > 1 ? `Até ${req.maxInstallments}x nas contas conectadas.` : 'As contas conectadas só aceitam à vista.'}>
            <Stepper value={installments} onChange={setInstallments} min={1} max={req.maxInstallments} />
          </Field>
        </div>
      )}
      {s.mode === 'test' && <p className="xs muted" style={{ margin: 0 }}>Para testar: valores terminados em ,99 simulam uma conta fora do ar, e cartão com final ,13 é recusado.</p>}
    </Dialog>
  )
}
