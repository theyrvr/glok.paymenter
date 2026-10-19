import { API } from '../../lib/api'
import { useEffect, useRef, useState } from 'react'
import { I } from '../../components/icons'
import { CountUp } from '../../ui'

type Stats = {
  approved: { count: number; amount: number }
  last_30_days: { count: number; amount: number }
  by_method: Record<'pix' | 'card' | 'boleto', { count: number; amount: number }>
  since: string | null
}

const brl = (cents: number) => {
  const v = cents / 100
  // big totals read better short ("R$ 1,2 mi"); small ones exact
  return v >= 100_000
    ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 }).format(v)
    : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(v)
}
const int = (n: number) => new Intl.NumberFormat('pt-BR').format(n)

const METHODS = [
  { id: 'pix', label: 'Pix', icon: I.pix },
  { id: 'card', label: 'Cartão', icon: I.card },
  { id: 'boleto', label: 'Boleto', icon: I.barcode },
] as const

/** Counts up once, when it first comes into view */
function useSeen<T extends Element>(active: boolean) {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!active || !el || seen) return
    if (typeof IntersectionObserver === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) return setSeen(true)
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect() } }, { threshold: .3 })
    io.observe(el)
    return () => io.disconnect()
  }, [seen, active])
  return [ref, seen] as const
}

/**
 * SuyPay's own numbers: real sales approved through it, never test mode (server/routes/stats.ts). The section only
 * shows up once there is something to show: an empty block would look broken.
 */
export function Numbers() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [ref, seen] = useSeen<HTMLDivElement>(!!stats?.approved.count)
  useEffect(() => {
    fetch(`${API}/public/stats`).then((r) => (r.ok ? r.json() : null)).then(setStats).catch(() => null)
  }, [])
  if (!stats || !stats.approved.count) return null
  const total = stats.approved.amount || 1
  const shown = (v: number) => (seen ? v : 0)

  return (
    <section className="section" id="numeros">
      <div className="site-wrap">
        <header className="sec-head">
          <span className="kicker">Em números</span>
          <h2>O que já foi aprovado pela SuyPay.</h2>
        </header>
        <div className="site-numbers" ref={ref}>
          <div className="site-number is-main">
            <span className="site-number-label">Total aprovado</span>
            <strong><CountUp value={shown(stats.approved.amount)} format={brl} /></strong>
            <span className="site-number-sub">em vendas reais{stats.since ? ` desde ${new Date(stats.since).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}` : ''}</span>
          </div>
          <div className="site-number">
            <span className="site-number-label">Vendas aprovadas</span>
            <strong><CountUp value={shown(stats.approved.count)} format={int} /></strong>
            <span className="site-number-sub">cobranças pagas</span>
          </div>
          <div className="site-number">
            <span className="site-number-label">Últimos 30 dias</span>
            <strong><CountUp value={shown(stats.last_30_days.amount)} format={brl} /></strong>
            <span className="site-number-sub">{int(stats.last_30_days.count)} {stats.last_30_days.count === 1 ? 'venda' : 'vendas'}</span>
          </div>
        </div>
        <ul className="site-methods" aria-label="Aprovado por forma de pagamento">
          {METHODS.map((m) => {
            const v = stats.by_method[m.id]
            return (
              <li key={m.id}>
                <span className="site-method-name"><span className={`method-${m.id}`}><m.icon width={16} /></span>{m.label}</span>
                <span className="site-method-bar" aria-hidden><i style={{ width: `${seen ? Math.max(v.amount ? 2 : 0, (v.amount / total) * 100) : 0}%` }} /></span>
                <span className="site-method-val num">{brl(v.amount)}<small>{int(v.count)} {v.count === 1 ? 'venda' : 'vendas'}</small></span>
              </li>
            )
          })}
        </ul>
        <p className="site-numbers-note">Só vendas reais aprovadas, de todas as empresas na SuyPay. Modo de teste não conta. Atualizado a cada 5 minutos.</p>
      </div>
    </section>
  )
}
