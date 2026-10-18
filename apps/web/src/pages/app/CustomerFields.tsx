import { maskDocument, maskPhone, maskZip } from '../../lib/format'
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

/** Fills street/neighborhood/city/state from the CEP (ViaCEP, public) */
export async function lookupZip(zip: string) {
  const d = zip.replace(/\D/g, '')
  if (d.length !== 8) return null
  try {
    const r = await fetch(`https://viacep.com.br/ws/${d}/json/`)
    const j = await r.json()
    return j.erro ? null : { street: j.logradouro ?? '', neighborhood: j.bairro ?? '', city: j.localidade ?? '', state: j.uf ?? '' }
  } catch { return null }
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
      {address && (
        <>
          <div className="grid grid-2">
            <Field label="CEP" optional={!req('address')} hint={hints.address} error={errors['customer.address.zip']}>
              <Input value={value.zip} inputMode="numeric" placeholder="00000-000" onChange={async (e) => {
                const zip = maskZip(e.target.value)
                onChange({ ...value, zip })
                const found = zip.length === 9 ? await lookupZip(zip) : null
                if (found) onChange({ ...value, zip, ...found })
              }} />
            </Field>
            <Field label="Número"><Input value={value.number} onChange={(e) => set('number', e.target.value)} placeholder="123" /></Field>
          </div>
          <Field label="Rua"><Input value={value.street} onChange={(e) => set('street', e.target.value)} /></Field>
          <div className="grid grid-2">
            <Field label="Bairro"><Input value={value.neighborhood} onChange={(e) => set('neighborhood', e.target.value)} /></Field>
            <Field label="Cidade e UF"><div className="row" style={{ gap: 8 }}><Input value={value.city} onChange={(e) => set('city', e.target.value)} /><Input value={value.state} onChange={(e) => set('state', e.target.value.toUpperCase().slice(0, 2))} placeholder="SP" className="input-uf" /></div></Field>
          </div>
        </>
      )}
    </>
  )
}
