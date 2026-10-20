import { AddressFields } from '../../components/AddressFields'
import { maskDocument, maskPhone } from '../../lib/format'
import { Field, Input } from '../../ui'

export type CustomerForm = { name: string; document: string; email: string; phone: string; zip: string; street: string; number: string; neighborhood: string; city: string; state: string }
export const emptyCustomer: CustomerForm = { name: '', document: '', email: '', phone: '', zip: '', street: '', number: '', neighborhood: '', city: '', state: '' }
export type Need = 'document' | 'email' | 'phone' | 'address'

/** Customer as the API wants it (empty strings left out) */
export function toCustomer(c: CustomerForm, withAddress: boolean) {
  const clean = (v: string) => v.trim() || undefined
  return {
    name: c.name.trim(), document: clean(c.document), email: clean(c.email), phone: clean(c.phone),
    address: withAddress && c.zip ? { zip: c.zip, street: clean(c.street), number: clean(c.number), neighborhood: clean(c.neighborhood), city: clean(c.city), state: clean(c.state.toUpperCase()) } : undefined,
  }
}

/**
 * Name, CPF/CNPJ, e-mail and phone. `required` marks what every account that could take the sale needs;
 * `hints` explains fields only some accounts need. `errors` comes from the API (error.param).
 */
export function CustomerFields({ value, onChange, required = [], hints = {}, errors = {}, address }:
  { value: CustomerForm; onChange: (c: CustomerForm) => void; required?: Need[]; hints?: Partial<Record<Need, string>>; errors?: Record<string, string>; address?: boolean }) {
  const set = (k: keyof CustomerForm, v: string) => onChange({ ...value, [k]: v })
  const req = (n: Need) => required.includes(n)
  return (
    <>
      <Field label="Nome do cliente" error={errors['customer.name']}><Input value={value.name} onChange={(e) => set('name', e.target.value)} placeholder="Maria Silva" autoComplete="off" /></Field>
      <div className="grid grid-2">
        <Field label="CPF ou CNPJ" optional={!req('document')} hint={hints.document} error={errors['customer.document']}>
          <Input value={value.document} onChange={(e) => set('document', maskDocument(e.target.value))} placeholder="000.000.000-00" inputMode="numeric" />
        </Field>
        <Field label="Celular" optional={!req('phone')} hint={hints.phone} error={errors['customer.phone']}>
          <Input value={value.phone} onChange={(e) => set('phone', maskPhone(e.target.value))} placeholder="(11) 91234-5678" inputMode="tel" />
        </Field>
      </div>
      <Field label="E-mail" optional={!req('email')} hint={hints.email} error={errors['customer.email']}>
        <Input type="email" value={value.email} onChange={(e) => set('email', e.target.value)} placeholder="maria@email.com" />
      </Field>
      {address && <AddressFields value={value} onChange={(a) => onChange({ ...value, ...a })} optional={!req('address')} hint={hints.address}
        errors={{ zip: errors['customer.address.zip'], street: errors['customer.address.street'], number: errors['customer.address.number'], city: errors['customer.address.city'], state: errors['customer.address.state'] }} />}
    </>
  )
}
