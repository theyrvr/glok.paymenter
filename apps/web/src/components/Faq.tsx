import { useId, useState } from 'react'
import { I } from './icons'

export type FaqItem = { q: string; a: string }

/**
 * The site's questions: one open at a time, answer opening by grid rows so
 * nothing jumps; the plus turns into an x. Used by the landing and /precos.
 */
export function Faq({ items }: { items: readonly FaqItem[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const base = useId()
  return (
    <div className="faq">
      {items.map((item, index) => {
        const isOpen = open === index
        const id = `${base}-${index}`
        return (
          <div key={item.q} className={`faq-item ${isOpen ? 'is-open' : ''}`}>
            <h3>
              <button type="button" onClick={() => setOpen(isOpen ? null : index)} aria-expanded={isOpen} aria-controls={id}>
                <span>{item.q}</span><span className="faq-ic" aria-hidden><I.plus /></span>
              </button>
            </h3>
            <div className="faq-a" id={id} role="region" aria-hidden={!isOpen}>
              <div><p>{item.a}</p></div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
