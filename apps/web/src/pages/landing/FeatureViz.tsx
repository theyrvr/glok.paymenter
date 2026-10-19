import { money } from '../../lib/format'
import { I } from '../../components/icons'
import { ProviderLogo } from '../../ui'
import { ScenePause } from './ScenePause'
import { ACCOUNTS, feeOf, METHOD_LABEL, useTicker, type Method } from './sim'

/* Small looping scenes for the features grid. Each one is also a complete picture when frozen at tick 0. */

const SALES: { m: Method; cents: number }[] = [{ m: 'pix', cents: 18000 }, { m: 'card', cents: 120000 }, { m: 'boleto', cents: 9000 }, { m: 'pix', cents: 3500 }]

/** The same sale priced on every account; the cheapest wins. Cycles through sales of different kinds. */
export function FeeViz() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(2600)
  const sale = SALES[tick % SALES.length]
  const fees = ACCOUNTS.map((a) => ({ a, fee: feeOf(a, sale.m, sale.cents) }))
  const min = Math.min(...fees.map((f) => f.fee)), max = Math.max(...fees.map((f) => f.fee))
  return (
    <div className="fviz" ref={ref}>
      <ScenePause ctl={ctl} />
      <div className="fv-head"><span key={tick} className="fv-swap">{METHOD_LABEL[sale.m]} de <span className="num">{money(sale.cents)}</span></span><span>Taxa</span></div>
      {fees.map(({ a, fee }) => (
        <div key={a.id} className={`fv-fee ${fee === min ? 'is-pick' : ''}`}>
          <ProviderLogo provider={a.id} size="sm" />
          <span className="fv-bar"><i style={{ width: `${Math.max(4, (fee / max) * 100)}%` }} /></span>
          <span className="num">{money(fee)}</span>
        </div>
      ))}
    </div>
  )
}

const LOG = [
  { t: '14:02:11.204', acc: 'mercadopago', msg: 'Erro 503', tone: 'bad' },
  { t: '14:02:11.209', acc: 'mercadopago', msg: 'Tentando a próxima conta', tone: 'muted' },
  { t: '14:02:11.640', acc: 'asaas', msg: 'Aprovado', tone: 'ok' },
  { t: '14:02:12.001', acc: 'mercadopago', msg: '3 falhas seguidas · pausado por 60 s', tone: 'warn' },
]

/** A failed attempt and the detour, written line by line like a request log. */
export function FailoverViz() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(900)
  const shown = tick === 0 ? LOG.length : Math.min(LOG.length, tick % (LOG.length + 3))
  return (
    <div className="fviz fv-log-list" ref={ref}>
      <ScenePause ctl={ctl} />
      <div className="fv-head"><span>Pix de <span className="num">R$ 89,90</span> · pay_4kq2</span><span>Log</span></div>
      {LOG.map((l, i) => (
        <div key={i} className={`fv-log ${i < shown ? 'is-in' : ''}`}>
          <time className="num">{l.t}</time>
          <ProviderLogo provider={l.acc} size="sm" />
          <em className={l.tone}>{l.msg}</em>
        </div>
      ))}
    </div>
  )
}

const CHECKS = [
  { id: 'pay_8f2k', suypay: 'Pago', acc: 'Pago' },
  { id: 'pay_3m9q', suypay: 'Em aberto', acc: 'Pago', fix: true },
  { id: 'pay_7c1d', suypay: 'R$ 1,99', acc: 'R$ 1,99' },
  { id: 'pay_2x8w', suypay: 'Pago', acc: 'Pago' },
]

/** The nightly check going down the list; the one that disagreed gets fixed. */
export function ReconcileViz() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(800)
  const cursor = tick === 0 ? CHECKS.length : tick % (CHECKS.length + 3)
  return (
    <div className="fviz" ref={ref}>
      <ScenePause ctl={ctl} />
      <div className="fv-head fv-3"><span>Venda</span><span>Na SuyPay</span><span>Na conta</span></div>
      {CHECKS.map((c, i) => {
        const done = i < cursor, now = i === cursor
        return (
          <div key={c.id} className={`fv-row fv-3 ${now ? 'is-scan' : ''}`}>
            <span className="mono">{c.id}</span>
            <span className={c.fix && done ? 'fv-old' : ''}>{c.fix && done ? 'Pago' : c.suypay}</span>
            <span className="fv-check">{c.acc}{done && <I.check width={13} className={c.fix ? 'warn' : 'ok'} />}{c.fix && done && <small>corrigido</small>}</span>
          </div>
        )
      })}
    </div>
  )
}

const PEOPLE = [{ n: 'Ana Lima', r: 'Admin' }, { n: 'Marcos Reis', r: 'Membro' }, { n: 'Júlia Costa', r: 'Membro' }]

/** An invite link being used: people join one after another. */
export function TeamViz() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(1100)
  const joined = tick === 0 ? PEOPLE.length : Math.min(PEOPLE.length, tick % (PEOPLE.length + 3))
  return (
    <div className="fviz" ref={ref}>
      <ScenePause ctl={ctl} />
      <div className="fv-invite"><I.link width={14} /><span className="mono">/convite/k8Qm…</span><small>7 dias · 5 usos</small></div>
      {PEOPLE.map((p, i) => (
        <div key={p.n} className={`fv-person ${i < joined ? 'is-in' : ''}`}>
          <span className="fv-av">{p.n[0]}</span><span>{p.n}</span><small>{p.r}</small>
        </div>
      ))}
    </div>
  )
}

const CYCLES = ['Agosto', 'Setembro', 'Outubro', 'Novembro']

/** A monthly Pix Automático: approved once, then each month is debited by itself. */
export function PixAutoViz() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(1200)
  const paid = tick === 0 ? CYCLES.length : Math.min(CYCLES.length, tick % (CYCLES.length + 3))
  return (
    <div className="fviz" ref={ref}>
      <ScenePause ctl={ctl} />
      <div className="fv-head"><span>Plano mensal · Ana Lima · <span className="num">R$ 49,90</span></span><span>Pix Automático</span></div>
      {CYCLES.map((m, i) => (
        <div key={m} className={`fv-cycle ${i < paid ? 'is-paid' : ''}`}>
          <span>{m.slice(0, 3)}</span>
          <span className="num">{money(4990)}</span>
          <span className="fv-check">{i < paid ? <>{i === 0 ? 'Aprovado e pago' : 'Pago sozinho'}<I.check width={13} className="ok" /></> : 'Agendado'}</span>
        </div>
      ))}
    </div>
  )
}
