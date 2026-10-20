import { useEffect, useId, useRef, useState } from 'react'
import { API } from '../lib/api'
import { maskZip } from '../lib/format'
import { Field, Input, Popover, Spinner } from '../ui'
import { I } from './icons'

/*
 * Address with autocomplete, like Stripe's: one field takes the street (or the CEP), shows the addresses that match
 * and fills everything with a tap; the number gets the focus when it is still missing. Typing the CEP in its own
 * field fills street, neighborhood, city and state. Every lookup goes to SuyPay's API (server/routes/address.ts),
 * which holds the map key and never shows the buyer to a third party. Without an answer the fields are plain inputs.
 */

export type AddressValue = { zip: string; street: string; number: string; neighborhood: string; city: string; state: string }
export const emptyAddress: AddressValue = { zip: '', street: '', number: '', neighborhood: '', city: '', state: '' }
type Key = keyof AddressValue
type Suggestion = AddressValue & { id: string; label: string; detail: string }

const get = async <T,>(path: string, signal?: AbortSignal): Promise<T | null> => {
  try {
    const r = await fetch(`${API}${path}`, { signal, credentials: 'omit' })
    return r.ok ? await r.json() as T : null
  } catch { return null }
}

/** Street, neighborhood, city and state of a full CEP (through SuyPay's API), or null */
export async function lookupZip(zip: string) {
  const d = zip.replace(/\D/g, '')
  if (d.length !== 8) return null
  const a = await get<AddressValue>(`/public/address/zip/${d}`)
  return a ? { street: a.street, neighborhood: a.neighborhood, city: a.city, state: a.state } : null
}

export function AddressFields({ value, onChange, errors = {}, onBlur, optional, hint, neighborhood = true }: {
  value: AddressValue
  onChange: (a: AddressValue) => void
  errors?: Partial<Record<Key, string | null | undefined>>
  onBlur?: (k: Key) => () => void
  optional?: boolean
  hint?: string
  /** the payment page asks only what the accounts need; the panel keeps the neighborhood too */
  neighborhood?: boolean
}) {
  const [query, setQuery] = useState(value.street)
  const [items, setItems] = useState<Suggestion[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  const [zipBusy, setZipBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const numberRef = useRef<HTMLInputElement>(null)
  const latest = useRef(value)
  latest.current = value
  const typed = useRef(false)
  const list = useId()

  // the street changed outside (CEP lookup, a saved customer): the search shows it
  useEffect(() => { if (!typed.current) setQuery(value.street) }, [value.street])

  // suggestions while typing: a short pause first, the previous search dropped
  useEffect(() => {
    if (!typed.current) return
    const q = query.trim()
    const digits = q.replace(/\D/g, '')
    if (q.length < 3 || (/^[\d\s.-]+$/.test(q) && digits.length < 8)) { setItems([]); setOpen(false); return }
    const ctl = new AbortController()
    const t = setTimeout(async () => {
      setBusy(true)
      // a CEP typed in the search: that one address, from the CEP
      const found = /^[\d\s.-]+$/.test(q) && digits.length === 8
        ? await get<AddressValue>(`/public/address/zip/${digits}`, ctl.signal).then((a) => (a ? [{ ...a, id: `cep:${digits}`, label: a.street || `CEP ${a.zip}`, detail: [a.neighborhood, `${a.city} - ${a.state}`, a.zip].filter(Boolean).join(' · ') }] : []))
        : (await get<{ data: Suggestion[] }>(`/public/address/suggest?q=${encodeURIComponent(q)}`, ctl.signal))?.data ?? []
      if (ctl.signal.aborted) return
      setBusy(false)
      setItems(found); setActive(0); setOpen(found.length > 0)
    }, 220)
    return () => { clearTimeout(t); ctl.abort() }
  }, [query])

  const pick = async (s: Suggestion) => {
    typed.current = false
    setOpen(false); setItems([])
    const next: AddressValue = {
      zip: s.zip || latest.current.zip, street: s.street, number: s.number || latest.current.number,
      neighborhood: s.neighborhood || latest.current.neighborhood, city: s.city, state: s.state,
    }
    setQuery(next.street)
    onChange(next)
    if (!next.number) requestAnimationFrame(() => numberRef.current?.focus())
    // maps give a long street's general CEP; the Correios have the one for this number
    if (s.street && s.city && s.state && !s.id.startsWith('cep:')) void refine(next)
  }

  const refine = async (a: AddressValue) => {
    const r = await get<{ zip: string | null; neighborhood?: string }>(`/public/address/refine?${new URLSearchParams({ state: a.state, city: a.city, street: a.street, number: a.number })}`)
    const cur = latest.current
    if (!r?.zip || cur.street !== a.street) return
    onChange({ ...cur, zip: r.zip, neighborhood: cur.neighborhood || r.neighborhood || '' })
  }

  // the number arrived after the pick: the CEP may depend on it
  const refined = useRef('')
  const onNumberBlur = () => {
    const a = latest.current
    const k = `${a.street}|${a.number}`
    if (a.street && a.city && a.state && a.number && refined.current !== k) { refined.current = k; void refine(a) }
    onBlur?.('number')()
  }

  const onZip = async (raw: string) => {
    const zip = maskZip(raw)
    onChange({ ...latest.current, zip })
    if (zip.length !== 9) return
    setZipBusy(true)
    const a = await get<AddressValue>(`/public/address/zip/${zip.replace(/\D/g, '')}`)
    setZipBusy(false)
    if (!a || latest.current.zip !== zip) return
    const cur = latest.current
    typed.current = false
    // the CEP decides street, neighborhood, city and state; the number is the person's
    onChange({ ...cur, zip, street: a.street || cur.street, neighborhood: a.neighborhood || cur.neighborhood, city: a.city || cur.city, state: a.state || cur.state })
    if (a.street && !cur.number) requestAnimationFrame(() => numberRef.current?.focus())
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (!open || !items.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % items.length) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + items.length) % items.length) }
    else if (e.key === 'Enter') { e.preventDefault(); void pick(items[active]) }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
  }

  const set = (k: Key) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...latest.current, [k]: k === 'state' ? e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) : e.target.value })

  return (
    <>
      <Field label="Endereço" optional={optional} hint={hint ?? 'Digite a rua ou o CEP e escolha na lista.'} error={errors.street}>
        <div ref={box}>
          <Input value={query} prefix={<I.pin width={16} />} suffix={busy ? <Spinner /> : undefined}
            placeholder="Rua, avenida ou CEP" autoComplete="address-line1" enterKeyHint="search"
            role="combobox" aria-expanded={open} aria-controls={list} aria-autocomplete="list" aria-activedescendant={open ? `${list}-${active}` : undefined}
            onChange={(e) => { typed.current = true; setQuery(e.target.value); onChange({ ...latest.current, street: e.target.value }) }}
            onKeyDown={onKey} onFocus={() => items.length && setOpen(true)} onBlur={onBlur?.('street')} />
        </div>
      </Field>
      <Popover anchor={box.current} open={open} onClose={() => setOpen(false)} width="anchor" className="popover-menu addr-pop">
        <div id={list} role="listbox" className="menu-list" aria-label="Endereços encontrados">
          {items.map((s, i) => (
            <button key={s.id} id={`${list}-${i}`} type="button" role="option" aria-selected={i === active} className={`menu-item ${i === active ? 'is-active' : ''}`}
              onMouseEnter={() => setActive(i)} onPointerDown={(e) => e.preventDefault()} onClick={() => void pick(s)}>
              <span className="menu-ic"><I.pin /></span>
              <span className="menu-text">{s.label}<small>{s.detail}</small></span>
            </button>
          ))}
        </div>
      </Popover>
      <div className="addr-row">
        <Field label="Número" error={errors.number}><Input ref={numberRef} value={value.number} onChange={set('number')} onBlur={onNumberBlur} autoComplete="address-line2" inputMode="text" placeholder="123" /></Field>
        <Field label="CEP" error={errors.zip}><Input value={value.zip} onChange={(e) => void onZip(e.target.value)} onBlur={onBlur?.('zip')} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" suffix={zipBusy ? <Spinner /> : undefined} /></Field>
      </div>
      <div className={neighborhood ? 'addr-row addr-row-3' : 'addr-row addr-row-city'}>
        {neighborhood && <Field label="Bairro" error={errors.neighborhood}><Input value={value.neighborhood} onChange={set('neighborhood')} onBlur={onBlur?.('neighborhood')} autoComplete="address-level3" /></Field>}
        <Field label="Cidade" error={errors.city}><Input value={value.city} onChange={set('city')} onBlur={onBlur?.('city')} autoComplete="address-level2" /></Field>
        <Field label="UF" error={errors.state}><Input value={value.state} onChange={set('state')} onBlur={onBlur?.('state')} autoComplete="address-level1" maxLength={2} className="input-uf" placeholder="SP" /></Field>
      </div>
    </>
  )
}
