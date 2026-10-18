import { useState } from 'react'
import { PRESETS, type Range } from '../ui/date'

const iso = (d: Date) => d.toLocaleDateString('sv-SE')
export const rangeQuery = (r: Range) => `start=${iso(r.start)}&end=${iso(r.end)}`

/** Period shared across pages in this tab. */
let saved: Range | null = null
export function useRange() {
  const [r, setR] = useState<Range>(() => saved ?? PRESETS[2].get())
  return [r, (v: Range) => { saved = v; setR(v) }] as const
}
