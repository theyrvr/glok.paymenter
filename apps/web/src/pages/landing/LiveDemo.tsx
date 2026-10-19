import { useEffect, useState } from 'react'
import { money } from '../../lib/format'
import { ProviderLogo } from '../../ui'
import { ScenePause } from './ScenePause'
import { METHOD_LABEL, route, useTicker, type Method } from './sim'

/*
 * Hero: one idea only. Sales arrive one at a time, each goes to the cheapest account, and turns "Pago" a moment later.
 * The total saved in fees grows with them. The first frame (and the reduced-motion still) already shows four sales.
 */

type Row = { id: number; m: Method; cents: number; who: string; acc: string; saved: number; paid: boolean }

const SALES: { m: Method; cents: number; who: string }[] = [
  { m: 'pix', cents: 8990, who: 'Maria S.' }, { m: 'card', cents: 42000, who: 'João P.' }, { m: 'pix', cents: 2500, who: 'Ana L.' },
  { m: 'boleto', cents: 19900, who: 'Pedro M.' }, { m: 'card', cents: 129900, who: 'Carla R.' }, { m: 'pix', cents: 15000, who: 'Lucas F.' },
  { m: 'pix', cents: 4990, who: 'Beatriz A.' }, { m: 'card', cents: 31990, who: 'Rafael T.' },
]
const TICK = 2400
const SHOWN = 4

function make(n: number, paid: boolean): Row {
  const s = SALES[n % SALES.length]
  const { pick, worst } = route(s.m, s.cents, null)
  return { id: n, ...s, acc: pick.a.id, saved: worst.fee - pick.fee, paid }
}

const first = () => Array.from({ length: SHOWN }, (_, i) => make(SHOWN - 1 - i, true))

export function LiveDemo() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(TICK)
  const [rows, setRows] = useState<Row[]>(first)
  const [saved, setSaved] = useState(() => 28_430 + first().reduce((a, r) => a + r.saved, 0))

  useEffect(() => {
    if (!tick) return
    // odd ticks: a new sale comes in; even ticks: it gets paid. Two calm beats per sale.
    if (tick % 2) {
      setRows((rs) => [make(SHOWN + Math.floor(tick / 2), false), ...rs].slice(0, SHOWN))
    } else {
      setRows((rs) => rs.map((r, i) => (i === 0 ? { ...r, paid: true } : r)))
      setSaved((v) => v + (rows[0]?.saved ?? 0))
    }
  }, [tick]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="live" ref={ref} aria-label="Simulação: vendas chegando e passando pela conta mais barata">
      <div className="live-bar">
        <span>Vendas de hoje</span>
        <span className="live-tag">simulação</span>
        <ScenePause ctl={ctl} />
      </div>
      <ul className="live-list">
        {rows.map((r, i) => (
          <li key={r.id} className={`ll-row ${i === 0 && !r.paid ? 'is-new' : ''}`}>
            <span className="ll-what"><em>{METHOD_LABEL[r.m]}</em><b className="num">{money(r.cents)}</b></span>
            <span className="ll-who">{r.who}</span>
            <span className="ll-acc"><ProviderLogo provider={r.acc} size="sm" /></span>
            <span className={`ll-st ${r.paid ? 'is-paid' : ''}`}>{r.paid ? 'Pago' : 'Aguardando'}</span>
          </li>
        ))}
      </ul>
      <div className="live-foot">
        <span>Economia em taxas hoje</span>
        <b className="num">{money(saved)}</b>
      </div>
    </div>
  )
}
