import { useEffect, useMemo, useRef, useState } from 'react'
import { money, moneyCompact } from '../lib/format'
import { PROVIDERS, Segmented, seriesVar } from '../ui'

interface Point { day: string; provider: string; gross: number; count: number }
const ORDER = ['mercadopago', 'efi', 'asaas', 'stripe', 'appmax', 'woovi', 'evopay', 'inter', 'sandbox']
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
const name = (p: string) => PROVIDERS[p]?.name ?? p

/** Daily volume stacked by connection. Hover (mouse) or drag (touch) to read a day; table view for exact numbers. */
export function VolumeChart({ data, start, end }: { data: Point[]; start: Date; end: Date }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(600)
  const [hover, setHover] = useState<number | null>(null)
  const [view, setView] = useState<'chart' | 'table'>('chart')
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [view])

  const { cols, providers, max } = useMemo(() => {
    const providers = [...new Set(data.map((d) => d.provider))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
    const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / 864e5) + 1)
    const cols = Array.from({ length: days }, (_, i) => {
      const d = new Date(start.getTime() + i * 864e5)
      const key = d.toLocaleDateString('sv-SE')
      const by = Object.fromEntries(providers.map((p) => [p, data.find((x) => x.day === key && x.provider === p)?.gross ?? 0]))
      return { day: key, by, total: Object.values(by).reduce((a, b) => a + b, 0) }
    })
    return { cols, providers, max: Math.max(1, ...cols.map((c) => c.total)) }
  }, [data, start, end])

  const H = w < 500 ? 180 : 240, padL = 60, padB = 26, padT = 10
  const step = Math.max(1, (w - padL) / cols.length)
  const barW = Math.max(2, Math.min(26, step * 0.68))
  const top = niceMax(max)
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / top)
  const every = Math.ceil(cols.length / (w < 500 ? 4 : 7))

  const locate = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect()
    const i = Math.floor((clientX - r.left - padL) / step)
    setHover(i >= 0 && i < cols.length ? i : null)
  }

  if (!data.length) return <div className="empty" style={{ padding: '40px 16px' }}><h4>Nada no período</h4><p>Quando você vender, o volume de cada dia aparece aqui.</p></div>

  const h = hover !== null ? cols[hover] : null
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row wrap" style={{ justifyContent: 'space-between', gap: 12 }}>
        <div className="legend">{providers.map((p) => <span key={p}><i style={{ background: seriesVar(p) }} />{name(p)}</span>)}</div>
        <Segmented size="sm" value={view} onChange={setView} options={[{ value: 'chart', label: 'Gráfico' }, { value: 'table', label: 'Tabela' }]} />
      </div>
      {view === 'table' ? (
        <div style={{ overflowX: 'auto', margin: '0 -4px' }}>
          <table className="table is-dense">
            <thead><tr><th>Dia</th>{providers.map((p) => <th key={p} className="r">{name(p)}</th>)}<th className="r">Total</th></tr></thead>
            <tbody>{cols.filter((c) => c.total).reverse().map((c) => (
              <tr key={c.day}><td>{dayLabel(c.day)}</td>{providers.map((p) => <td key={p} className="r num">{money(c.by[p])}</td>)}<td className="r num strong">{money(c.total)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="chart" onPointerMove={(e) => locate(e.clientX)} onPointerDown={(e) => locate(e.clientX)} onPointerLeave={() => setHover(null)}>
          <svg width={w} height={H} role="img" aria-label="Volume diário por conta">
            {[0, top / 2, top].map((t) => (
              <g key={t}>
                <line x1={padL} x2={w} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
                <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--text-4)">{moneyCompact(t)}</text>
              </g>
            ))}
            {cols.map((c, i) => {
              const x = padL + i * step + (step - barW) / 2
              const segs = providers.filter((p) => c.by[p] > 0)
              let acc = 0
              return (
                <g key={c.day} style={{ opacity: hover === null || hover === i ? 1 : 0.35, transition: 'opacity 120ms' }}>
                  {segs.map((p, si) => {
                    const t = y(acc + c.by[p]), hh = y(acc) - t
                    acc += c.by[p]
                    return si === segs.length - 1
                      ? <path key={p} d={roundedTop(x, t, barW, hh, Math.min(4, barW / 2))} fill={seriesVar(p)} />
                      : <rect key={p} x={x} y={t + 2} width={barW} height={Math.max(0, hh - 2)} fill={seriesVar(p)} />
                  })}
                </g>
              )
            })}
            {cols.map((c, i) => i % every === 0 && <text key={c.day} x={padL + i * step + step / 2} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--text-4)">{dayLabel(c.day)}</text>)}
          </svg>
          {h && (
            <div className="chart-tip" style={{ left: Math.max(0, Math.min(w - 180, padL + (hover! + 0.5) * step - 90)) }}>
              <div className="row"><b>{dayLabel(h.day)}</b><b className="num">{money(h.total)}</b></div>
              {providers.filter((p) => h.by[p]).map((p) => (
                <div key={p} className="row" style={{ marginTop: 4 }}><span className="row" style={{ gap: 6 }}><i style={{ width: 8, height: 8, borderRadius: 2, background: seriesVar(p) }} />{name(p)}</span><span className="num">{money(h.by[p])}</span></div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function niceMax(v: number) {
  const e = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / e
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * e
}
function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  if (h <= 0) return ''
  r = Math.min(r, h)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}
