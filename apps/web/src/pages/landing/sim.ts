import { useEffect, useRef, useState } from 'react'

export type Method = 'pix' | 'boleto' | 'card'
export const METHOD_LABEL: Record<Method, string> = { pix: 'Pix', boleto: 'Boleto', card: 'Cartão' }

// Typical public rates — only used for the simulations on the landing page
export const ACCOUNTS: { id: string; name: string; masc: boolean; fees: Record<Method, [number, number]> }[] = [
  { id: 'mercadopago', name: 'Mercado Pago', masc: true, fees: { pix: [0.99, 0], boleto: [0, 349], card: [4.98, 0] } },
  { id: 'asaas', name: 'Asaas', masc: true, fees: { pix: [0, 199], boleto: [0, 199], card: [2.99, 49] } },
  { id: 'efi', name: 'Efí', masc: false, fees: { pix: [1.19, 0], boleto: [0, 345], card: [3.49, 29] } },
  { id: 'stripe', name: 'Stripe', masc: true, fees: { pix: [1.19, 0], boleto: [0, 345], card: [3.99, 39] } },
]
export type Account = (typeof ACCOUNTS)[number]
export const feeOf = (a: Account, m: Method, cents: number) => Math.round((cents * a.fees[m][0]) / 100) + a.fees[m][1]
export const byId = (id: string) => ACCOUNTS.find((a) => a.id === id)!
/** "pelo Asaas", "pela Efí" */
export const pelo = (a: Account) => `${a.masc ? 'pelo' : 'pela'} ${a.name}`

/** Cheapest account for this sale among the ones that are up. */
export function route(m: Method, cents: number, down: string | null) {
  const ranked = ACCOUNTS.map((a) => ({ a, fee: feeOf(a, m, cents) })).sort((x, y) => x.fee - y.fee)
  const pick = ranked.find((r) => r.a.id !== down)!
  return { pick, first: ranked[0], worst: ranked[ranked.length - 1] }
}

export const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * A counter that advances every `ms` while the element is on screen and the tab is visible.
 * Never starts with reduced motion (`still`), so each scene also has to read well as a still frame.
 * `pause` is the visitor's own stop button (WCAG 2.2.2: anything that moves for more than 5 s can be paused).
 */
export function useTicker<T extends Element>(ms: number) {
  const ref = useRef<T>(null)
  const [tick, setTick] = useState(0)
  const [paused, setPaused] = useState(false)
  // read after mount: the prerendered landing has no media queries, and the first client render must match it
  const [still, setStill] = useState(false)
  useEffect(() => setStill(reduced()), [])
  useEffect(() => {
    const el = ref.current
    if (!el || still || paused) return
    let timer: ReturnType<typeof setInterval> | undefined
    let onScreen = false
    const run = () => {
      clearInterval(timer)
      if (onScreen && !document.hidden) timer = setInterval(() => setTick((t) => t + 1), ms)
    }
    const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; run() }, { threshold: 0.2 })
    io.observe(el)
    document.addEventListener('visibilitychange', run)
    return () => { io.disconnect(); clearInterval(timer); document.removeEventListener('visibilitychange', run) }
  }, [ms, still, paused])
  return [ref, tick, { paused, still, setPaused, toggle: () => setPaused((v) => !v) }] as const
}
