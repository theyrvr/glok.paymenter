import { forwardRef, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { I } from '../components/icons'

export function Field({ label, hint, error, children, optional }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; optional?: boolean }) {
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <span className="field-label">{label}{optional && <em>opcional</em>}</span>
      {children}
      {/* keyed apart, so a hint turning into an error swaps with an animation (ui/flow.ts) instead of changing in place */}
      {error ? <span key={`e:${error}`} className="field-msg is-error" role="alert">{error}</span> : hint ? <span key="hint" className="field-msg">{hint}</span> : null}
    </div>
  )
}

export const Input = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> & { prefix?: ReactNode; suffix?: ReactNode }>(function Input({ prefix, suffix, className = '', ...rest }, ref) {
  return (
    <label className={`input ${className}`}>
      {prefix && <span className="input-affix">{prefix}</span>}
      <input ref={ref} {...rest} />
      {suffix && <span className="input-affix">{suffix}</span>}
    </label>
  )
})

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={className ? `textarea ${className}` : 'textarea'} {...props} />
}

/** BRL money input: typing "4990" shows "49,90". Value is in cents. */
export function MoneyInput({ value, onChange, autoFocus, size, label }: { value: number; onChange: (cents: number) => void; autoFocus?: boolean; size?: 'lg'; label?: string }) {
  const text = (value / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return (
    <label className={`input input-money ${size === 'lg' ? 'input-lg' : ''}`}>
      <span className="input-affix">R$</span>
      <input inputMode="numeric" value={text} autoFocus={autoFocus} aria-label={label}
        onChange={(e) => onChange(Math.min(99_999_999_99, Number(e.target.value.replace(/\D/g, '') || 0)))}
        onFocus={(e) => requestAnimationFrame(() => e.target.setSelectionRange(e.target.value.length, e.target.value.length))} />
    </label>
  )
}

export function Checkbox({ checked, onChange, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; children?: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} disabled={disabled} className={`check ${checked ? 'is-on' : ''}`} onClick={() => onChange(!checked)}>
      <span className="check-box">{checked && <I.check width={12} height={12} />}</span>
      {children && <span className="check-label">{children}</span>}
    </button>
  )
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={`switch ${checked ? 'is-on' : ''}`} onClick={(e) => { e.stopPropagation(); onChange(!checked) }}>
      <i />
    </button>
  )
}

/** Segmented control with a sliding thumb. */
export function Segmented<T extends string | number>({ value, onChange, options, size = 'md', block }:
  { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; size?: 'sm' | 'md'; block?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null)
  const id = useId()
  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')
      if (el) setThumb({ left: el.offsetLeft, width: el.offsetWidth })
    }
    measure()
    // widths change when the web font arrives or the container resizes
    const ro = new ResizeObserver(measure)
    ref.current?.querySelectorAll('button').forEach((b) => ro.observe(b))
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [value, options.length])
  return (
    <div ref={ref} role="radiogroup" className={`seg seg-${size} ${block ? 'seg-block' : ''}`} id={id}>
      {thumb && <span className="seg-thumb" style={{ transform: `translateX(${thumb.left}px)`, width: thumb.width }} />}
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}

/** Multi-select as toggle chips. */
export function Chips<T extends string>({ value, onChange, options }: { value: T[]; onChange: (v: T[]) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="chips">
      {options.map((o) => {
        const on = value.includes(o.value)
        return (
          <button key={o.value} type="button" aria-pressed={on} className={`chip ${on ? 'is-on' : ''}`} onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}>
            {on && <I.check width={12} height={12} />}{o.label}
          </button>
        )
      })}
    </div>
  )
}

/** Stepper for small integers (priority, installments). */
export function Stepper({ value, onChange, min = 0, max = 999 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <div className="stepper">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label="Diminuir">−</button>
      <input className="num" inputMode="numeric" value={value} onChange={(e) => onChange(Math.max(min, Math.min(max, Number(e.target.value.replace(/\D/g, '') || 0))))} />
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label="Aumentar">+</button>
    </div>
  )
}
