import { useMemo, useRef, useState } from 'react'
import { I } from '../components/icons'
import { Popover, Sheet, useIsMobile } from './overlay'
import { Button } from './primitives'

export interface Range { start: Date; end: Date }
const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const same = (a: Date, b: Date) => day(a).getTime() === day(b).getTime()
const fmt = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

export const PRESETS: { label: string; get: () => Range }[] = [
  { label: 'Hoje', get: () => ({ start: day(new Date()), end: day(new Date()) }) },
  { label: 'Últimos 7 dias', get: () => ({ start: day(new Date(Date.now() - 6 * 864e5)), end: day(new Date()) }) },
  { label: 'Últimos 30 dias', get: () => ({ start: day(new Date(Date.now() - 29 * 864e5)), end: day(new Date()) }) },
  { label: 'Este mês', get: () => { const n = new Date(); return { start: new Date(n.getFullYear(), n.getMonth(), 1), end: day(n) } } },
  { label: 'Mês passado', get: () => { const n = new Date(); return { start: new Date(n.getFullYear(), n.getMonth() - 1, 1), end: new Date(n.getFullYear(), n.getMonth(), 0) } } },
]

function Month({ month, range, hover, onPick, onHover }: { month: Date; range: Partial<Range>; hover: Date | null; onPick: (d: Date) => void; onHover: (d: Date | null) => void }) {
  const cells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1)
    const out: (Date | null)[] = Array(first.getDay()).fill(null)
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
    for (let i = 1; i <= days; i++) out.push(new Date(month.getFullYear(), month.getMonth(), i))
    return out
  }, [month])
  const today = day(new Date())
  const end = range.end ?? (range.start && hover && hover > range.start ? hover : undefined)
  return (
    <div className="cal-month">
      <div className="cal-title">{month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</div>
      <div className="cal-grid">
        {WEEK.map((w, i) => <span key={i} className="cal-wd">{w}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />
          const isStart = range.start && same(d, range.start)
          const isEnd = end && same(d, end)
          const inside = range.start && end && d > range.start && d < end
          return (
            <button key={i} type="button" disabled={d > today} onMouseEnter={() => onHover(d)} onMouseLeave={() => onHover(null)} onClick={() => onPick(d)}
              className={`cal-day ${isStart ? 'is-start' : ''} ${isEnd ? 'is-end' : ''} ${inside ? 'is-in' : ''} ${same(d, today) ? 'is-today' : ''}`}>
              {d.getDate()}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function DateRangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Partial<Range>>(value)
  const [hover, setHover] = useState<Date | null>(null)
  const [cursor, setCursor] = useState(() => new Date(value.end.getFullYear(), value.end.getMonth() - 1, 1))
  const btn = useRef<HTMLButtonElement>(null)
  const mobile = useIsMobile()
  const preset = PRESETS.find((p) => { const r = p.get(); return same(r.start, value.start) && same(r.end, value.end) })

  const pick = (d: Date) => {
    if (!draft.start || draft.end) setDraft({ start: d, end: undefined })
    else if (d < draft.start) setDraft({ start: d, end: draft.start })
    else setDraft({ start: draft.start, end: d })
  }
  const apply = (r: Range) => { onChange(r); setOpen(false) }
  const next = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)

  const body = (
    <div className="daterange">
      <div className="dr-presets">
        {PRESETS.map((p) => <button key={p.label} type="button" className={`dr-preset ${preset?.label === p.label ? 'is-on' : ''}`} onClick={() => apply(p.get())}>{p.label}</button>)}
      </div>
      <div className="dr-cal">
        <div className="dr-nav">
          <button type="button" className="icon-btn" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} aria-label="Mês anterior"><I.back width={16} /></button>
          <button type="button" className="icon-btn" onClick={() => setCursor(next)} aria-label="Próximo mês"><I.arrow width={16} /></button>
        </div>
        <div className="dr-months">
          <Month month={cursor} range={draft} hover={hover} onPick={pick} onHover={setHover} />
          {!mobile && <Month month={next} range={draft} hover={hover} onPick={pick} onHover={setHover} />}
        </div>
        <div className="dr-foot">
          <span className="muted small">{draft.start ? `${fmt(draft.start)} → ${draft.end ? fmt(draft.end) : '…'}` : 'Escolha o início'}</span>
          <Button variant="primary" size="sm" disabled={!draft.start || !draft.end} onClick={() => apply(draft as Range)}>Aplicar</Button>
        </div>
      </div>
    </div>
  )

  return (
    <>
      <button ref={btn} type="button" className={`select select-date ${open ? 'is-open' : ''}`} onClick={() => { setDraft(value); setOpen(!open) }}>
        <I.calendar width={16} />
        <span className="select-value">{preset?.label ?? `${fmt(value.start)} – ${fmt(value.end)}`}</span>
        <I.chevron width={16} className="select-chev" />
      </button>
      {mobile ? <Sheet open={open} onClose={() => setOpen(false)} title="Período">{body}</Sheet>
        : <Popover anchor={btn.current} open={open} onClose={() => setOpen(false)} align="end" className="popover-date">{body}</Popover>}
    </>
  )
}
