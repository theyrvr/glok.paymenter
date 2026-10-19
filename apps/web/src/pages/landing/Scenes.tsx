import { useEffect, useState, type ReactNode } from 'react'
import { I } from '../../components/icons'
import { money } from '../../lib/format'
import { LogoSymbol, ProviderLogo } from '../../ui'
import { ScenePause } from './ScenePause'
import { ACCOUNTS, byId, feeOf, METHOD_LABEL, pelo, route, useTicker, type Method } from './sim'

/*
 * The landing's scenes are the panel itself, not widgets: a window with the real sidebar, headers and rows, drawn
 * smaller (Linear and Stripe put the product under the headline the same way). Chapters layer two windows: the
 * screen where it happens behind, the detail that changes in front. One idea per scene, two beats at most, and
 * every scene reads as a still frame at tick 0 (reduced motion, before it enters the screen). Rules: design/MOTION.md.
 */

/** A panel window: title bar with the screen name, optional tag on the right */
export function Win({ title, tag, ctl, className = '', children }: { title: ReactNode; tag?: ReactNode; ctl?: Parameters<typeof ScenePause>[0]['ctl']; className?: string; children: ReactNode }) {
  return (
    <div className={`sc-win ${className}`}>
      <div className="sc-win-bar"><span className="sc-win-title">{title}</span>{tag && <span className="sc-win-tag">{tag}</span>}{ctl && <ScenePause ctl={ctl} />}</div>
      {children}
    </div>
  )
}

/* ── Hero: the Pagamentos screen, sales arriving and each one going by the cheapest account ── */

type Row = { id: number; m: Method; cents: number; who: string; acc: string; saved: number; paid: boolean }
const SALES: { m: Method; cents: number; who: string }[] = [
  { m: 'pix', cents: 8990, who: 'Maria Souza' }, { m: 'card', cents: 42000, who: 'João Pereira' }, { m: 'pix', cents: 2500, who: 'Ana Lima' },
  { m: 'boleto', cents: 19900, who: 'Pedro Melo' }, { m: 'card', cents: 129900, who: 'Carla Rocha' }, { m: 'pix', cents: 15000, who: 'Lucas Faria' },
  { m: 'pix', cents: 4990, who: 'Beatriz Alves' }, { m: 'card', cents: 31990, who: 'Rafael Teles' },
]
const SHOWN = 5
function sale(n: number, paid: boolean): Row {
  const s = SALES[n % SALES.length]
  const { pick, worst } = route(s.m, s.cents, null)
  return { id: n, ...s, acc: pick.a.id, saved: worst.fee - pick.fee, paid }
}
const firstRows = () => Array.from({ length: SHOWN }, (_, i) => sale(SHOWN - 1 - i, true))

const SIDE = [
  { t: 'Início', icon: I.home }, { t: 'Pagamentos', icon: I.card, on: true }, { t: 'Pix Automático', icon: I.repeat },
  { t: 'Contestações', icon: I.alert }, { t: 'Contas conectadas', icon: I.plug }, { t: 'Regras', icon: I.route }, { t: 'Conferência', icon: I.scale },
]

export function HeroScene() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(2400)
  const [rows, setRows] = useState<Row[]>(firstRows)
  const [totals, setTotals] = useState(() => ({ got: 1_284_390, saved: 28_430 + firstRows().reduce((a, r) => a + r.saved, 0) }))
  useEffect(() => {
    if (!tick) return
    // odd ticks: a sale comes in; even ticks: it's paid and the totals move. Two calm beats per sale.
    if (tick % 2) setRows((rs) => [sale(SHOWN + Math.floor(tick / 2), false), ...rs].slice(0, SHOWN))
    else {
      const r = rows[0]
      setRows((rs) => rs.map((x, i) => (i === 0 ? { ...x, paid: true } : x)))
      if (r) setTotals((t) => ({ got: t.got + r.cents, saved: t.saved + r.saved }))
    }
  }, [tick]) // eslint-disable-line react-hooks/exhaustive-deps

  const top = rows[0]
  const fees = ACCOUNTS.map((a) => ({ a, fee: feeOf(a, top.m, top.cents) })).sort((x, y) => x.fee - y.fee)
  return (
    <div className="hw" ref={ref} aria-label="Simulação do painel: vendas chegando e passando pela conta mais barata">
      <aside className="hw-side" aria-hidden>
        <div className="hw-org"><LogoSymbol size={22} /><b>Loja da Ana</b><I.chevron width={14} className="hw-chev" /></div>
        <nav>{SIDE.map((s) => <span key={s.t} className={s.on ? 'is-on' : ''}><s.icon />{s.t}</span>)}</nav>
      </aside>
      <div className="hw-main">
        <header className="hw-head">
          <h3>Pagamentos</h3>
          <span className="sc-win-tag">simulação</span>
          <ScenePause ctl={ctl} />
        </header>
        <div className="hw-stats">
          <div><span>Recebido hoje</span><b className="num">{money(totals.got)}</b></div>
          <div><span>Economia em taxas</span><b className="num hw-saved">{money(totals.saved)}</b></div>
          <div className="hw-stat-x"><span>Contas conectadas</span><b className="hw-logos">{ACCOUNTS.map((a) => <ProviderLogo key={a.id} provider={a.id} size="sm" />)}</b></div>
        </div>
        <div className="hw-body">
          <ul className="hw-list">
            {rows.map((r, i) => (
              <li key={r.id} className={i === 0 && !r.paid ? 'is-new' : ''}>
                <span className="hw-who"><b>{r.who}</b><small>{METHOD_LABEL[r.m]}</small></span>
                <span className="hw-acc"><ProviderLogo provider={r.acc} size="sm" /></span>
                <span className="hw-amt num">{money(r.cents)}</span>
                <span className={`hw-st ${r.paid ? 'is-paid' : ''}`}>{r.paid ? 'Pago' : 'Aguardando'}</span>
              </li>
            ))}
          </ul>
          <aside className="hw-why" key={top.id} aria-hidden>
            <span className="hw-why-k">Por que esta conta</span>
            <span className="hw-why-h">{METHOD_LABEL[top.m]} de <b className="num">{money(top.cents)}</b></span>
            <ol>{fees.map(({ a, fee }, i) => <li key={a.id} className={i === 0 ? 'is-pick' : ''}><ProviderLogo provider={a.id} size="sm" /><span className="num">{money(fee)}</span></li>)}</ol>
            <p>Foi {pelo(byId(top.acc))}: <b className="num">{money(top.saved)}</b> a menos que a mais cara.</p>
          </aside>
        </div>
      </div>
    </div>
  )
}

/* ── Chapter 1 · Roteamento: the rule that matched, and the fee each account would charge ── */

const RULES = [
  { when: 'Boleto', then: 'Sempre pelo Asaas', acc: 'asaas' },
  { when: 'Cartão acima de R$ 1.000', then: 'Sempre pelo Stripe', acc: 'stripe' },
  { when: 'Todo o resto', then: 'A conta mais barata', acc: null },
]
const ROUTED: { m: Method; cents: number; rule: number }[] = [
  { m: 'pix', cents: 18000, rule: 2 }, { m: 'card', cents: 120000, rule: 1 }, { m: 'boleto', cents: 9000, rule: 0 }, { m: 'card', cents: 24900, rule: 2 },
]

export function RoutingScene() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(2600)
  const s = ROUTED[tick % ROUTED.length]
  const rule = RULES[s.rule]
  const fees = ACCOUNTS.map((a) => ({ a, fee: feeOf(a, s.m, s.cents) }))
  const pick = rule.acc ?? [...fees].sort((x, y) => x.fee - y.fee)[0].a.id
  const max = Math.max(...fees.map((f) => f.fee))
  return (
    <div className="sc-comp" ref={ref}>
      <Win title="Regras" tag="Loja da Ana" className="sc-comp-back">
        <ol className="sc-rules">
          {RULES.map((r, i) => (
            <li key={r.when} className={i === s.rule ? 'is-on' : ''}>
              <span className="sc-rules-n num">{i + 1}</span>
              <span className="sc-rules-when">Quando <b>{r.when}</b></span>
              <span className="sc-rules-then">{r.acc ? <ProviderLogo provider={r.acc} size="sm" /> : null}{r.then}</span>
            </li>
          ))}
        </ol>
      </Win>
      <Win title={<span key={tick} className="sc-swap">{METHOD_LABEL[s.m]} de <b className="num">{money(s.cents)}</b></span>} ctl={ctl} className="sc-comp-front">
        <ul className="sc-fees">
          {fees.map(({ a, fee }) => (
            <li key={a.id} className={a.id === pick ? 'is-pick' : ''}>
              <ProviderLogo provider={a.id} size="sm" />
              <span className="sc-fees-bar"><i style={{ width: `${Math.max(6, (fee / max) * 100)}%` }} /></span>
              <span className="num">{money(fee)}</span>
            </li>
          ))}
        </ul>
        <p className="sc-comp-note">{rule.acc ? `Regra ${s.rule + 1}: ${rule.then.toLowerCase()}.` : 'Nenhuma regra fixa: vai pela que cobra menos.'}</p>
      </Win>
    </div>
  )
}

/* ── Chapter 2 · Desvio: an account goes down, the sale goes through the next one ── */

const LOG = [
  { t: '14:02:11.204', acc: 'mercadopago', msg: 'Erro 503, fora do ar', tone: 'bad' },
  { t: '14:02:11.209', acc: 'asaas', msg: 'Tentando a próxima conta', tone: 'muted' },
  { t: '14:02:11.640', acc: 'asaas', msg: 'Aprovado', tone: 'ok' },
  { t: '14:02:12.001', acc: 'mercadopago', msg: 'Pausada por 60 s', tone: 'warn' },
]

export function FailoverScene() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(1100)
  const shown = tick === 0 ? LOG.length : Math.min(LOG.length, tick % (LOG.length + 3))
  const mp = shown === 0 ? 'ok' : shown < 4 ? 'bad' : 'warn'
  const health = [
    { id: 'mercadopago', st: mp, label: mp === 'ok' ? 'Funcionando' : mp === 'bad' ? 'Fora do ar' : 'Pausada · 60 s', ms: mp === 'ok' ? '212 ms' : '—' },
    { id: 'asaas', st: 'ok', label: 'Funcionando', ms: '184 ms' },
    { id: 'efi', st: 'ok', label: 'Funcionando', ms: '240 ms' },
    { id: 'stripe', st: 'ok', label: 'Funcionando', ms: '301 ms' },
  ]
  return (
    <div className="sc-comp" ref={ref}>
      <Win title="Contas conectadas" tag="agora" className="sc-comp-back">
        <ul className="sc-health">
          {health.map((h) => (
            <li key={h.id}>
              <ProviderLogo provider={h.id} size="sm" />
              <span className={`sc-dot is-${h.st}`}>{h.label}</span>
              <span className="num sc-health-ms">{h.ms}</span>
            </li>
          ))}
        </ul>
      </Win>
      <Win title={<>Pix de <b className="num">R$ 89,90</b> · Maria Souza</>} ctl={ctl} className="sc-comp-front">
        <ol className="sc-log">
          {LOG.map((l, i) => (
            <li key={i} className={i < shown ? 'is-in' : ''}>
              <time className="num">{l.t}</time>
              <ProviderLogo provider={l.acc} size="sm" />
              <em className={l.tone}>{l.msg}</em>
            </li>
          ))}
        </ol>
      </Win>
    </div>
  )
}

/* ── Chapter 3 · Pix Automático: the customer approves once in the bank app, then each month pays by itself ── */

const MONTHS = ['Agosto', 'Setembro', 'Outubro', 'Novembro']

export function PixAutoScene() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(1400)
  const step = tick === 0 ? MONTHS.length + 1 : tick % (MONTHS.length + 4)
  const approved = step >= 1
  const paid = Math.max(0, Math.min(MONTHS.length, step - 1))
  return (
    <div className="sc-comp" ref={ref}>
      <Win title="Pix Automático · Plano mensal" tag="Ana Lima" className="sc-comp-back">
        <ul className="sc-cycles">
          {MONTHS.map((m, i) => (
            <li key={m} className={i < paid ? 'is-paid' : ''}>
              <span>{m}</span>
              <span className="num">{money(4990)}</span>
              <span className="sc-cycles-st">{i < paid ? <><I.check width={13} />{i === 0 ? 'Pago' : 'Pago sozinho'}</> : approved ? 'Agendado' : 'Esperando'}</span>
            </li>
          ))}
        </ul>
      </Win>
      <div className="sc-bank sc-comp-front" aria-hidden>
        <span className="sc-bank-k">App do banco</span>
        <b>Autorizar Pix Automático</b>
        <dl>
          <div><dt>Recebedor</dt><dd>Loja da Ana</dd></div>
          <div><dt>Valor</dt><dd className="num">{money(4990)} por mês</dd></div>
        </dl>
        {approved ? <span className="sc-bank-ok"><I.check width={14} />Autorizado</span> : <span className="sc-bank-btn">Autorizar</span>}
        <ScenePause ctl={ctl} />
      </div>
    </div>
  )
}

/* ── Chapter 4 · Conferência: the nightly check walks the sales; the one that disagreed is fixed ── */

const CHECKS = [
  { id: 'pay_8f2k', us: 'Pago', acc: 'Pago' },
  { id: 'pay_3m9q', us: 'Em aberto', acc: 'Pago', fix: true },
  { id: 'pay_7c1d', us: 'Pago', acc: 'Pago' },
  { id: 'pay_2x8w', us: 'Pago', acc: 'Pago' },
]

export function ReconcileScene() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(900)
  const cursor = tick === 0 ? CHECKS.length : tick % (CHECKS.length + 3)
  const fixed = cursor > 1
  return (
    <div className="sc-comp" ref={ref}>
      <Win title="Conferência · hoje, 04:00" className="sc-comp-back">
        <div className="sc-recon-stats">
          <div><span>Vendas conferidas</span><b className="num">1.284</b></div>
          <div><span>Iguais</span><b className="num">{fixed ? '1.283' : '1.284'}</b></div>
          <div><span>Corrigidas</span><b className="num sc-recon-fix">{fixed ? '1' : '0'}</b></div>
        </div>
      </Win>
      <Win title="Na SuyPay × na conta" ctl={ctl} className="sc-comp-front">
        <ul className="sc-recon">
          {CHECKS.map((c, i) => {
            const done = i < cursor
            return (
              <li key={c.id} className={i === cursor ? 'is-scan' : ''}>
                <span className="mono">{c.id}</span>
                <span className={c.fix && done ? 'recon-old' : ''}>{c.us}</span>
                <span className="sc-recon-acc">{c.acc}{done && <I.check width={13} className={c.fix ? 'warn' : 'ok'} />}{c.fix && done && <small>corrigido</small>}</span>
              </li>
            )
          })}
        </ul>
      </Win>
    </div>
  )
}
