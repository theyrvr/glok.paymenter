import { I } from '../../components/icons'
import { money } from '../../lib/format'
import { ProviderLogo } from '../../ui'
import { Roll, Scene, Swap, vars } from './motion'
import { byId, feeOf, METHOD_LABEL, pelo, route, useTicker, type Method } from './sim'

/*
 * What SuyPay does, typeset on the page instead of drawn as a diagram: a board of fees, a list of rules, a trace in
 * milliseconds, a year of months, a bank statement. Built only from the vocabulary in motion.tsx (Roll, Swap, one
 * marker, steps on a beat). One idea per scene; tick 0 is the still frame and tells the whole story.
 * Rules: design/MOTION.md.
 */

const label = (m: Method, cents: number) => `${METHOD_LABEL[m]} de ${money(cents)}`

/* ── Hero: the fee board. The same sale costs something different on each account; the marker goes to the
   cheapest. Columns never move, so the eye stays still and only the numbers and the marker change. ── */

const BOARD = ['efi', 'mercadopago', 'stripe', 'asaas']
const HERO_SALES: { m: Method; cents: number }[] = [{ m: 'pix', cents: 8990 }, { m: 'card', cents: 42000 }, { m: 'pix', cents: 3500 }, { m: 'boleto', cents: 19900 }]

export function HeroBoard() {
  const [ref, tick] = useTicker<HTMLElement>(3600)
  const s = HERO_SALES[tick % HERO_SALES.length]
  const r = route(s.m, s.cents, null)
  const pick = BOARD.indexOf(r.pick.a.id)
  return (
    <Scene refEl={ref} className="hb" meta="Simulação · tarifas públicas de cada conta" label="Simulação: a mesma venda custa diferente em cada conta, e a SuyPay cobra pela mais barata">
      <div className="hb-sale">
        <span className="sc-k">Venda</span>
        <b className="hb-amount"><Swap k={tick}><span className="hb-m">{METHOD_LABEL[s.m]} de </span><span className="hb-v num">{money(s.cents)}</span></Swap></b>
        <span className="hb-pick">
          <span className="sc-k">Cobrada</span>
          <b><Swap k={r.pick.a.id} delay={760}>{pelo(r.pick.a)}</Swap></b>
          <span style={vars({ '--d': '760ms' })}><Roll value={money(r.worst.fee - r.pick.fee)} /> a menos que a conta mais cara</span>
        </span>
      </div>
      <div className="hb-cols" style={vars({ '--i': pick })}>
        <i className="sc-mark" />
        {BOARD.map((id, i) => (
          <div key={id} className={`hb-col ${i === pick ? 'is-on' : ''}`} style={vars({ '--d': `${i * 70}ms` })}>
            <ProviderLogo provider={id} size="md" />
            <Roll value={money(feeOf(byId(id), s.m, s.cents))} slots={5} className="hb-fee" />
          </div>
        ))}
      </div>
    </Scene>
  )
}

/* ── Roteamento: the rules, written as sentences. The marker steps down one rule per beat; a rule it passes says
   "não", the first one that matches lights its account. ── */

const RULES = [{ when: 'Boleto', acc: 'asaas' }, { when: 'Cartão acima de R$ 1.000', acc: 'stripe' }, { when: 'Todo o resto', acc: null }]
const ROUTED: { m: Method; cents: number; rule: number }[] = [{ m: 'card', cents: 120000, rule: 1 }, { m: 'pix', cents: 18000, rule: 2 }, { m: 'boleto', cents: 9000, rule: 0 }]
const RULE_BEATS = 5 // one beat per rule it reads, then held so the result can be read

export function RoutingScene() {
  const [ref, tick] = useTicker<HTMLElement>(760)
  const n = Math.max(0, tick - 1)
  const s = ROUTED[Math.floor(n / RULE_BEATS) % ROUTED.length]
  const beat = tick === 0 ? RULE_BEATS - 1 : n % RULE_BEATS
  const at = Math.min(beat, s.rule), decided = beat > s.rule
  const cheapest = route(s.m, s.cents, null).pick.a.id
  return (
    <Scene refEl={ref} className="rl" meta="Simulação · regras da conta" label="Simulação: a venda passa pelas regras em ordem, e a primeira que combina escolhe a conta">
      <div className="sc-head"><span className="sc-k">Venda</span><b><Swap k={`${s.m}${s.cents}`}>{label(s.m, s.cents)}</Swap></b></div>
      <ol className="rl-list" style={vars({ '--i': at })}>
        <i className={`sc-mark ${decided ? 'is-done' : ''}`} />
        {RULES.map((rule, i) => {
          const state = i < at ? 'is-no' : i === at ? (decided ? 'is-yes' : 'is-now') : ''
          const acc = rule.acc ?? (state === 'is-yes' ? cheapest : null)
          return (
            <li key={rule.when} className={state}>
              <span className="rl-n num">{i + 1}</span>
              <span className="rl-when">{rule.when}</span>
              <span className="rl-to">{acc ? <ProviderLogo key={acc} provider={acc} size="sm" /> : 'a mais barata'}</span>
              <span className="rl-res">{state === 'is-no' ? 'não' : state === 'is-yes' ? 'combina' : ''}</span>
            </li>
          )
        })}
      </ol>
    </Scene>
  )
}

/* ── Sem queda: one sale as a trace, in milliseconds. Mercado Pago answers with an error, the same sale goes by
   Asaas and is paid. Played in one beat (key remounts it), slowed 2.5× so the eye can follow. ── */

const FAIL_SALES: { m: Method; cents: number }[] = [{ m: 'pix', cents: 8990 }, { m: 'card', cents: 24000 }, { m: 'pix', cents: 3500 }]
const SPAN = 450, SLOW = 2.5
const TRIES = [{ acc: 'mercadopago', from: 0, to: 120, ok: false }, { acc: 'asaas', from: 120, to: 410, ok: true }]

export function FailoverScene() {
  const [ref, tick] = useTicker<HTMLElement>(3800)
  const s = FAIL_SALES[tick % FAIL_SALES.length]
  const ms = (t: number) => `${t * SLOW}ms`
  return (
    <Scene refEl={ref} className="tr" meta="Simulação · uma venda, do pedido ao pago" label="Simulação: o Mercado Pago responde com erro e a mesma venda é paga pelo Asaas, em menos de meio segundo">
      <div className="sc-head">
        <span className="sc-k">Venda</span><b><Swap k={tick}>{label(s.m, s.cents)}</Swap></b>
        <span key={tick} className="tr-clock num" style={vars({ '--dur': ms(410) })} />
      </div>
      <div className="tr-grid" key={tick}>
        <span />
        <span className="tr-axis num">{[0, 100, 200, 300, 400].map((t) => <i key={t} style={vars({ '--x': t / SPAN })}>{t}</i>)}</span>
        <span className="tr-axis-u">ms</span>
        {TRIES.map((t) => (
          <div key={t.acc} className={`tr-row ${t.ok ? 'is-ok' : 'is-bad'}`} style={vars({ '--d': ms(t.from), '--dur': ms(t.to - t.from), '--end': ms(t.to) })}>
            <span className="tr-acc"><ProviderLogo provider={t.acc} size="sm" /></span>
            <span className="tr-track"><i style={vars({ '--x': t.from / SPAN, '--w': (t.to - t.from) / SPAN })} /></span>
            <span className="tr-res">{t.ok ? <><I.check width={14} />Pago</> : 'Fora do ar'}</span>
          </div>
        ))}
        <div className="tr-row is-idle" style={vars({ '--end': ms(410) })}>
          <span className="tr-acc"><ProviderLogo provider="efi" size="sm" /></span>
          <span className="tr-track" />
          <span className="tr-res">não precisou</span>
        </div>
      </div>
    </Scene>
  )
}

/* ── Pix Automático: a year of months. Authorised once in August; each beat the next month pays itself and the
   total rolls. The marker walks the calendar. ── */

const MONTHS = ['ago', 'set', 'out', 'nov', 'dez', 'jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul']
const PLAN = 4990

export function PixAutoScene() {
  const [ref, tick] = useTicker<HTMLElement>(900)
  const paid = tick === 0 ? 7 : Math.min(MONTHS.length, 1 + ((tick - 1) % (MONTHS.length + 3)))
  const at = paid - 1
  return (
    <Scene refEl={ref} className="pa" meta="Simulação · uma assinatura de um ano" label="Simulação: a cliente autoriza uma vez em agosto e cada mês se paga sozinho">
      <div className="pa-head">
        <div><span className="sc-k">Ana Lima</span><b><span className="num">{money(PLAN)}</span> por mês</b><span className="pa-sub">Autorizado uma vez, em 5 de agosto</span></div>
        <div className="pa-total"><span className="sc-k">Recebido sozinho</span><b><Roll value={money(PLAN * paid)} slots={6} /></b></div>
      </div>
      <ol className="pa-cal" style={vars({ '--x': at % 6, '--y': Math.floor(at / 6) })}>
        <i className="sc-mark" />
        {MONTHS.map((m, i) => (
          <li key={m} className={i < paid ? 'is-paid' : ''}>
            <span className="pa-m">{m}</span>
            <span className="pa-dot">{i < paid && <I.check width={12} />}</span>
            <span className="pa-s">{i < paid ? 'pago' : 'dia 5'}</span>
          </li>
        ))}
      </ol>
    </Scene>
  )
}

/* ── Conferência: the statement at 4 a.m. The marker reads one line per beat and the clock rolls; the one sale
   that differs from the account is corrected in place. ── */

const CHECKS = [
  { id: 'pay_8f2k', cents: 8990, acc: 'mercadopago' },
  { id: 'pay_3m9q', cents: 24000, acc: 'asaas', open: true },
  { id: 'pay_7c1d', cents: 3500, acc: 'mercadopago' },
  { id: 'pay_2x8w', cents: 15000, acc: 'asaas' },
  { id: 'pay_5n4e', cents: 42000, acc: 'efi' },
]

export function ReconcileScene() {
  const [ref, tick] = useTicker<HTMLElement>(1000)
  const cursor = tick === 0 ? CHECKS.length : tick % (CHECKS.length + 3)
  const done = Math.min(cursor, CHECKS.length)
  const fixed = CHECKS.filter((c, i) => c.open && i < cursor).length
  return (
    <Scene refEl={ref} className="rc" meta="Simulação · conferência da madrugada" label="Simulação: de madrugada cada venda é comparada com a conta, e a que está diferente é corrigida">
      <div className="sc-head">
        <span className="sc-k">Hoje, às</span><b className="num"><Roll value={`04:00:${String(done * 4).padStart(2, '0')}`} /></b>
        <span className="rc-sum"><Roll value={String(done)} /> de {CHECKS.length} conferidas · <Roll value={String(fixed)} /> corrigida</span>
      </div>
      <div className="rc-table">
        <div className="rc-row rc-th"><span>Venda</span><span>Na SuyPay</span><span>Na conta</span><span /></div>
        <div className="rc-rows" style={vars({ '--i': Math.min(cursor, CHECKS.length - 1) })}>
          <i className={`sc-mark ${cursor >= CHECKS.length ? 'is-gone' : ''}`} />
          {CHECKS.map((c, i) => {
            const read = i < cursor
            return (
              <div key={c.id} className={`rc-row ${read ? 'is-read' : ''} ${c.open && read ? 'is-fixed' : ''}`}>
                <span className="rc-id"><span className="mono">{c.id}</span><small className="num">{money(c.cents)}</small></span>
                <span className="rc-us">{c.open ? <Swap k={read ? 'pago' : 'aberto'}>{read ? 'Pago' : 'Em aberto'}</Swap> : 'Pago'}</span>
                <span className="rc-acc"><ProviderLogo provider={c.acc} size="sm" /><span>Pago</span></span>
                <span className="rc-res">{read && (c.open ? <b>corrigida</b> : <I.check width={14} />)}</span>
              </div>
            )
          })}
        </div>
      </div>
    </Scene>
  )
}

/* ── Como funciona: one small typeset scene per step, two beats each (Tutorial.tsx drives the beat) ── */

const STEP_ACCS = ['mercadopago', 'asaas', 'efi']

export function StepConnect({ beat }: { beat: number }) {
  const on = beat === 0 ? 0 : beat === 1 ? 2 : 3
  return (
    <ul className="st-list">
      {STEP_ACCS.map((a, i) => (
        <li key={a} className={i < on ? 'is-on' : ''} style={vars({ '--d': `${(i % 2) * 260}ms` })}>
          <ProviderLogo provider={a} size="md" />
          <span className="st-status"><Swap k={String(i < on)} delay={(i % 2) * 260} className="is-end">{i < on ? 'Conectada' : 'Não conectada'}</Swap></span>
          <span className="st-dot" />
        </li>
      ))}
    </ul>
  )
}

const LINK = 'checkout.suypay.com/k8Qm2x'

export function StepCharge({ beat }: { beat: number }) {
  return (
    <div className="st-charge">
      <div><span className="sc-k">Nova cobrança</span><b>Maria Souza · Pix · <span className="num">{money(15000)}</span></b></div>
      <div className="st-link"><I.link width={15} />{beat >= 1 ? <span key="typed" className="st-type mono" style={vars({ '--n': LINK.length })}>{LINK}</span> : <span className="st-caret" />}</div>
      <div className={`st-state ${beat >= 2 ? 'is-paid' : ''}`}><Swap k={String(beat >= 2)}>{beat >= 2 ? <><I.check width={16} />Pago</> : 'Aguardando pagamento'}</Swap></div>
    </div>
  )
}

const TRACK = [{ acc: 'mercadopago', cents: 642_190 }, { acc: 'asaas', cents: 418_700 }, { acc: 'efi', cents: 223_500 }]

export function StepTrack({ beat }: { beat: number }) {
  const rows = TRACK.map((t) => ({ ...t, cents: t.cents + (beat >= 2 && t.acc === 'asaas' ? 15000 : 0) }))
  const total = rows.reduce((a, t) => a + t.cents, 0)
  const max = Math.max(...rows.map((t) => t.cents))
  return (
    <div className="st-track">
      <div><span className="sc-k">Recebido este mês, em todas as contas</span><b className="st-total"><Roll value={money(beat >= 1 ? total : 0)} slots={9} /></b></div>
      <ul className="st-list">
        {rows.map((t) => (
          <li key={t.acc}>
            <ProviderLogo provider={t.acc} size="sm" />
            <span className="st-bar"><i style={vars({ '--w': beat >= 1 ? t.cents / max : 0 })} /></span>
            <span className="num st-val">{money(t.cents)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
