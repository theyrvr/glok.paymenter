import { useEffect, useState } from 'react'
import { Swap, vars } from '../../ui/motion'

/*
 * The chapters of the landing on a rail at the left edge (wide screens), like the reference video's side navigation
 * but in SuyPay's vocabulary: fixed places (a short tick and a two-digit number per chapter), one pink marker that
 * glides to the chapter on screen, its name swapping in place beside it, and the rail's line filling with the scroll
 * (CSS scroll timeline). Clicking a number goes to that chapter. Phones and narrow screens get the reading line.
 */
export function ChapterRail({ items }: { items: { id: string; label: string }[] }) {
  const [at, setAt] = useState(0)
  useEffect(() => {
    const els = items.map((c) => document.getElementById(c.id)).filter(Boolean) as HTMLElement[]
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) setAt(items.findIndex((c) => c.id === e.target.id))
    }, { rootMargin: '-45% 0px -50% 0px' })
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [items])
  return (
    <nav className="rail" aria-label="Capítulos" style={vars({ '--at': at, '--n': items.length })}>
      <i className="rail-fill" aria-hidden="true" />
      <i className="rail-mark" aria-hidden="true" />
      <span className="rail-label" aria-hidden="true"><Swap k={at}>{items[at]?.label}</Swap></span>
      {items.map((c, i) => (
        <a key={c.id} href={`#${c.id}`} className={i === at ? 'is-active' : ''} aria-current={i === at ? 'true' : undefined} aria-label={c.label}>
          <span className="num">{String(i + 1).padStart(2, '0')}</span>
        </a>
      ))}
    </nav>
  )
}
