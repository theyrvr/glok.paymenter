import type { ReactNode } from 'react'

/*
 * The landing's scenes use the shared motion vocabulary (ui/motion.tsx, design/MOTION.md): numbers that roll, words
 * that swap in place, one pink marker that glides between fixed places, and steps on a beat (useTicker). No boxes,
 * no wires, no frames: a scene is typeset on the page between hairlines, like the rest of the site. Every change is
 * a CSS transition from the current state, so the first render (prerender, before the scene is on screen) is the
 * still frame.
 */
export { Roll, Swap, vars } from '../../ui/motion'

/**
 * A scene: a mono line on top saying what it is (and that it is a simulation) and the typeset scene below. The
 * figure carries the one sentence a screen reader needs; the moving parts are hidden.
 */
export function Scene({ label, meta, refEl, className = '', children }: { label: string; meta: string; refEl: React.Ref<HTMLElement>; className?: string; children: ReactNode }) {
  return (
    <figure className={`sc ${className}`} ref={refEl} aria-label={label}>
      <div className="sc-meta"><span>{meta}</span></div>
      <div className="sc-body" aria-hidden>{children}</div>
    </figure>
  )
}
