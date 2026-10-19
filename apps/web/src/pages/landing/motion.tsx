import { useRef, type CSSProperties, type ReactNode } from 'react'
import { ScenePause } from './ScenePause'

/*
 * The landing's whole motion vocabulary (design/MOTION.md): numbers that roll, words that swap in place, one pink
 * marker that glides between fixed places, and steps on a beat (useTicker). No boxes, no wires, no frames: a scene
 * is typeset on the page between hairlines, like the rest of the site. Every change is a CSS transition from the
 * current state, so the first render (prerender, reduced motion, before the scene is on screen) is the still frame.
 */

/** Inline CSS custom properties */
export const vars = (v: Record<string, string | number>) => v as CSSProperties

const STRIP = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ' ']

/**
 * Digits that roll to their new value, like an odometer. Each digit is a strip 0–9 that slides; a blank slot
 * collapses, so "R$ 0,89" → "R$ 13,05" grows a digit in place. Slots are keyed from the right, so units stay units.
 * `slots` pads the part after the prefix ("R$ ") to that many characters. `--d` on any parent delays the roll.
 */
export function Roll({ value, slots = 0, className = '' }: { value: string; slots?: number; className?: string }) {
  const [, pre, body] = value.match(/^(\D*)(.*)$/)!
  const chars = [...body.padStart(slots, ' ')]
  return (
    <span className={`roll ${className}`}>
      {/* a zero-width first item gives the row a text baseline, so a roll sits on the line like the words around it */}
      <span>{'\u200b'}</span>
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
 * A word or phrase that changes in place: the old one leaves upward, the new one comes up from below (Checkout.com,
 * Mollie). `k` identifies the content; nothing animates on the first render.
 */
export function Swap({ k, children, className = '', delay }: { k: string | number; children: ReactNode; className?: string; delay?: number }) {
  const last = useRef<{ k: string | number; node: ReactNode; prev?: { k: string | number; node: ReactNode } }>({ k, node: children })
  if (last.current.k !== k) last.current = { k, node: children, prev: { k: last.current.k, node: last.current.node } }
  else last.current.node = children
  const prev = last.current.prev
  return (
    <span className={`swap ${className}`} style={delay ? vars({ '--d': `${delay}ms` }) : undefined}>
      {prev && <span key={`o${prev.k}`} className="swap-out">{prev.node}</span>}
      <span key={`i${k}`} className={prev ? 'swap-in' : undefined}>{children}</span>
    </span>
  )
}

type Ctl = Parameters<typeof ScenePause>[0]['ctl']

/**
 * A scene: a mono line on top saying what it is (and that it is a simulation), the pause button at its end, and
 * the typeset scene below. The figure carries the one sentence a screen reader needs; the moving parts are hidden.
 */
export function Scene({ label, meta, ctl, refEl, className = '', children }: { label: string; meta: string; ctl: Ctl; refEl: React.Ref<HTMLElement>; className?: string; children: ReactNode }) {
  return (
    <figure className={`sc ${className}`} ref={refEl} aria-label={label}>
      <div className="sc-meta"><span>{meta}</span><ScenePause ctl={ctl} /></div>
      <div className="sc-body" aria-hidden>{children}</div>
    </figure>
  )
}
