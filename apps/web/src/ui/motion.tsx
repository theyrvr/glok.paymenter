import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/*
 * The one motion vocabulary of SuyPay, shared by the landing, the panel and the checkout (design/MOTION.md):
 * numbers that roll like an odometer, words that swap in place, and one pink marker that glides between fixed
 * places. Every change is a CSS transition from the current state, so the first render is the still frame.
 */

/** Inline CSS custom properties */
export const vars = (v: Record<string, string | number>) => v as CSSProperties

const STRIP = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ' ']

/**
 * Digits that roll to their new value, like an odometer. Each digit is a strip 0–9 that slides; a blank slot
 * collapses, so "R$ 0,89" → "R$ 13,05" grows a digit in place. Slots are keyed from the right, so units stay units.
 * `slots` pads the part after the prefix ("R$ ") to that many characters. `--d` on any parent delays the roll.
 * Purely visual: put the readable value next to it (see `RollNumber`) or hide the whole thing from screen readers.
 */
export function Roll({ value, slots = 0, className = '' }: { value: string; slots?: number; className?: string }) {
  const [, pre, body] = value.match(/^(\D*)(.*)$/)!
  const chars = [...body.padStart(slots, ' ')]
  return (
    <span className={`roll ${className}`}>
      {/* a zero-width first item gives the row a text baseline, so a roll sits on the line like the words around it */}
      <span>{'​'}</span>
      {pre && <span>{pre}</span>}
      {chars.map((c, i) => {
        const k = chars.length - i
        if (!/[\d ]/.test(c)) return <span key={k}>{c}</span>
        const v = c === ' ' ? 10 : Number(c)
        return (
          <span key={k} className={`roll-d ${c === ' ' ? 'is-blank' : ''}`} style={vars({ '--v': v, '--k': k })}>
            <span>{STRIP.map((s) => <i key={s}>{s}</i>)}</span>
          </span>
        )
      })}
    </span>
  )
}

/**
 * A real number in the panel: it rolls up from zeros when it first shows (same shape, so nothing jumps), then rolls
 * to every new value. Screen readers get the plain text.
 */
export function RollNumber({ value, format, className = '', hold }: { value: number; format: (n: number) => string; className?: string; /** stay at zeros until false */ hold?: boolean }) {
  const text = format(value)
  const [shown, setShown] = useState(() => text.replace(/\d/g, '0'))
  useEffect(() => {
    if (hold) return
    const raf = requestAnimationFrame(() => setShown(text))
    return () => cancelAnimationFrame(raf)
  }, [text, hold])
  return (
    <span className={`num ${className}`}>
      <span className="sr-only">{text}</span>
      <span aria-hidden><Roll value={shown} /></span>
    </span>
  )
}

/**
 * A word or phrase that changes in place: the old one leaves upward, the new one comes up from below (Checkout.com,
 * Mollie). `k` identifies the content; nothing animates on the first render.
 */
export function Swap({ k, children, className = '', delay }: { k: string | number; children: ReactNode; className?: string; delay?: number }) {
  const last = useRef<{ k: string | number; node: ReactNode; prev?: { k: string | number; node: ReactNode } }>({ k, node: children })
  if (last.current.k !== k) last.current = { k, node: children, prev: { k: last.current.k, node: last.current.node } }
  else last.current.node = children
  const prev = last.current.prev
  const ref = useRef<HTMLSpanElement>(null)
  // an inline swap (a status badge) resizes with the word instead of snapping, so the old word never spills out
  useLayoutEffect(() => {
    const el = ref.current
    if (!prev || !el || !el.animate) return
    // inline, or an item of a flex row (a badge blockifies it): its width is the word's. A block one is its container's.
    const inRow = /flex|grid/.test(getComputedStyle(el.parentElement!).display)
    if (getComputedStyle(el).display !== 'inline-block' && !inRow) return
    const out = el.querySelector<HTMLElement>(':scope > .swap-out'), now = el.querySelector<HTMLElement>(':scope > .swap-in')
    if (!out || !now) return
    const from = out.offsetWidth, to = now.offsetWidth
    if (Math.abs(from - to) < 1) return
    const anim = el.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration: 420, delay: delay ?? 0, easing: 'cubic-bezier(.25, 1, .5, 1)', fill: 'backwards' })
    return () => anim.cancel()
  }, [k]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span ref={ref} className={`swap ${className}`} style={delay ? vars({ '--d': `${delay}ms` }) : undefined}>
      {prev && <span key={`o${prev.k}`} className="swap-out" aria-hidden>{prev.node}</span>}
      <span key={`i${k}`} className={prev ? 'swap-in' : undefined}>{children}</span>
    </span>
  )
}

/**
 * The pink marker of a menu: one 2px line that glides to whichever item matches `selector` inside the parent,
 * instead of each item drawing its own. `axis` "y" = a vertical tick on the left (sidebar), "x" = a line on top
 * (tab bar). `dep` re-measures (the route). Lives inside the scrolling parent, so it scrolls with the items.
 */
export function Glide({ selector, axis = 'y', dep }: { selector: string; axis?: 'x' | 'y'; dep: unknown }) {
  const ref = useRef<HTMLElement>(null)
  const [box, setBox] = useState<{ at: number; size: number } | null>(null)
  const first = useRef(true)
  useLayoutEffect(() => {
    const host = ref.current?.parentElement
    if (!host) return
    const measure = () => {
      const el = host.querySelector<HTMLElement>(selector)
      if (!el) return setBox(null)
      const a = el.getBoundingClientRect(), h = host.getBoundingClientRect()
      setBox(axis === 'y' ? { at: a.top - h.top + host.scrollTop, size: a.height } : { at: a.left - h.left + host.scrollLeft, size: a.width })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(host)
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [selector, axis, dep])
  // the first placement lands without sliding in from the top
  useEffect(() => { if (box) requestAnimationFrame(() => { first.current = false }) }, [box])
  return (
    <i ref={ref} aria-hidden className={`glide glide-${axis} ${box ? '' : 'is-gone'} ${first.current ? 'is-first' : ''}`}
      style={box ? vars({ '--at': `${box.at}px`, '--size': `${box.size}px` }) : undefined} />
  )
}

/**
 * A title that comes out of its line word by word (design/MOTION.md "Linha"): each word rises from behind its own
 * edge, a few ms after the previous one, so a title of two lines reads as two lines coming out. The heading keeps
 * the whole text for screen readers and search (aria-label); the moving words are aria-hidden. A string may carry
 * a second, gray part after " | " ("Cobre pela conta mais barata. | Comece hoje."). `view` waits for the title to
 * scroll in; `delay` (ms) shifts the whole title.
 */
export function Rise({ as: Tag = 'h2', text, className = '', view, delay }: { as?: 'h1' | 'h2' | 'h3' | 'p'; text: string; className?: string; view?: boolean; delay?: number }) {
  const [main, muted] = text.split(' | ')
  let i = 0
  const words = (t: string) => t.split(/\s+/).filter(Boolean).map((w, k, all) => (
    <span key={k}><span className="rw"><span style={vars({ '--i': i++ })}>{w}</span></span>{k < all.length - 1 ? ' ' : ''}</span>
  ))
  return (
    <Tag className={`rise-title ${view ? 'on-view' : ''} ${className}`} aria-label={text.replace(' | ', ' ')} style={delay ? vars({ '--d': `${delay}ms` }) : undefined}>
      <span aria-hidden="true">{words(main)}{muted && <> <span className="rise-muted">{words(muted)}</span></>}</span>
    </Tag>
  )
}
