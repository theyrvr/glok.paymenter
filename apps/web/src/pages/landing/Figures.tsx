import type { ReactNode } from 'react'
import { I } from '../../components/icons'
import { money } from '../../lib/format'
import { LogoSymbol, ProviderLogo } from '../../ui'
import { ScenePause } from './ScenePause'
import { ACCOUNTS, feeOf, METHOD_LABEL, route, useTicker, type Method } from './sim'

/*
 * The landing draws what SuyPay does instead of faking the panel: line figures on the logo's grid (straight lines,
 * quarter curves, one hairline weight), the real account logos as nodes, and one pink path for the way the money
 * goes. Linear and Stripe explain their products the same way. Everything lives in one SVG with a fixed viewBox,
 * so lines, boxes and text scale together. One idea per figure, two beats at most; tick 0 is the still frame
 * (reduced motion, before it enters the screen). Rules: design/MOTION.md.
 */

type Pt = [number, number]

/** Orthogonal polyline with the logo's rounded corners */
export function poly(pts: Pt[], r = 14) {
  let d = `M${pts[0][0]} ${pts[0][1]}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, p, b] = [pts[i - 1], pts[i], pts[i + 1]]
    const len1 = Math.hypot(p[0] - a[0], p[1] - a[1]), len2 = Math.hypot(b[0] - p[0], b[1] - p[1])
    const k = Math.min(r, len1 / 2, len2 / 2)
    const u1: Pt = [(p[0] - a[0]) / len1, (p[1] - a[1]) / len1], u2: Pt = [(b[0] - p[0]) / len2, (b[1] - p[1]) / len2]
    const cross = u1[0] * u2[1] - u1[1] * u2[0]
    if (!cross) { d += ` L${p[0]} ${p[1]}`; continue }
    d += ` L${p[0] - u1[0] * k} ${p[1] - u1[1] * k} A${k} ${k} 0 0 ${cross > 0 ? 1 : 0} ${p[0] + u2[0] * k} ${p[1] + u2[1] * k}`
  }
  const z = pts[pts.length - 1]
  return `${d} L${z[0]} ${z[1]}`
}

/** A gray wire, or the pink one that draws itself and carries a spark. `k` restarts the drawing. */
function Wire({ d, hot, k, dash, delay = 0 }: { d: string; hot?: boolean; k?: string | number; dash?: boolean; delay?: number }) {
  if (!hot) return <path d={d} className={`fg-wire ${dash ? 'is-dash' : ''}`} />
  const style = { animationDelay: `${delay}ms` }
  return (
    <g key={k}>
      <path d={d} pathLength={1} className="fg-hot" style={style} />
      <path d={d} pathLength={1} className="fg-spark" style={{ animationDelay: `${delay + 200}ms` }} />
    </g>
  )
}

/** A node: rounded box centred on (x, y) with HTML inside, so logos and text keep their real styles */
function Box({ x, y, w, h, tone, className = '', children }: { x: number; y: number; w: number; h: number; tone?: 'on' | 'off' | 'bad' | 'ok'; className?: string; children: ReactNode }) {
  return (
    <g className={`fg-box ${tone ? `is-${tone}` : ''} ${className}`}>
      <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={Math.min(14, h / 3)} />
      <foreignObject x={x - w / 2} y={y - h / 2} width={w} height={h}><div className="fg-in">{children}</div></foreignObject>
    </g>
  )
}

/** The SuyPay tile as the hub every wire goes through */
function Hub({ x, y, size = 56 }: { x: number; y: number; size?: number }) {
  return <g transform={`translate(${x - size / 2} ${y - size / 2})`} className="fg-hub"><LogoSymbol size={size} /></g>
}

/** Frame + pause button around a figure */
function Fig({ label, ctl, className = '', children, refEl }: { label: string; ctl: Parameters<typeof ScenePause>[0]['ctl']; className?: string; children: ReactNode; refEl: React.Ref<HTMLDivElement> }) {
  return (
    <figure className={`fg ${className}`} ref={refEl} aria-label={label}>
      <ScenePause ctl={ctl} />
      {children}
    </figure>
  )
}

/* ── Hero: three sales, one hub, four accounts. Each sale goes by the account that charges least for it. ── */

const HERO_SALES: { m: Method; cents: number }[] = [{ m: 'pix', cents: 8990 }, { m: 'card', cents: 42000 }, { m: 'boleto', cents: 19900 }]

function SaleChip({ m, cents, stack }: { m: Method; cents: number; stack?: boolean }) {
  return <span className={`fg-sale ${stack ? 'is-stack' : ''}`}><b>{METHOD_LABEL[m]}</b><span className="num">{money(cents)}</span></span>
}

export function HeroFigure() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(2600)
  const at = tick % HERO_SALES.length
  const s = HERO_SALES[at]
  const pick = route(s.m, s.cents, null).pick.a.id
  const fees = ACCOUNTS.map((a) => ({ id: a.id, fee: feeOf(a, s.m, s.cents) }))

  // wide: sales on the left, accounts on the right
  const WY = [100, 200, 300], AY = [65, 155, 245, 335]
  const wide = (
    <svg viewBox="0 0 1120 400" className="fg-svg fg-wide" aria-hidden>
      {HERO_SALES.map((_, i) => <Wire key={i} d={poly([[262, WY[i]], [400, WY[i]], [400, 200], [528, 200]])} />)}
      {ACCOUNTS.map((a, i) => <Wire key={a.id} d={poly([[592, 200], [700, 200], [700, AY[i]], [826, AY[i]]])} />)}
      <Wire hot k={`s${tick}`} d={poly([[262, WY[at]], [400, WY[at]], [400, 200], [528, 200]])} />
      <Wire hot k={`a${tick}`} delay={420} d={poly([[592, 200], [700, 200], [700, AY[ACCOUNTS.findIndex((a) => a.id === pick)]], [826, AY[ACCOUNTS.findIndex((a) => a.id === pick)]]])} />
      {HERO_SALES.map((x, i) => <Box key={i} x={150} y={WY[i]} w={224} h={52} tone={i === at ? 'on' : 'off'}><SaleChip {...x} /></Box>)}
      <Hub x={560} y={200} size={64} />
      <text x={560} y={262} className="fg-cap" textAnchor="middle">compara as taxas</text>
      {fees.map((f, i) => (
        <Box key={f.id} x={950} y={AY[i]} w={248} h={56} tone={f.id === pick ? 'on' : 'off'}>
          <ProviderLogo provider={f.id} size="sm" /><span className="fg-fee num">{money(f.fee)}</span>
        </Box>
      ))}
    </svg>
  )

  // tall: sales on top, accounts in a row below
  const TX = [62, 180, 298], AX = [47, 137, 227, 317]
  const pickX = AX[ACCOUNTS.findIndex((a) => a.id === pick)]
  const tall = (
    <svg viewBox="0 0 360 410" className="fg-svg fg-tall" aria-hidden>
      {HERO_SALES.map((_, i) => <Wire key={i} d={poly([[TX[i], 76], [TX[i], 120], [180, 120], [180, 168]], 12)} />)}
      {AX.map((x) => <Wire key={x} d={poly([[180, 232], [180, 280], [x, 280], [x, 330]], 12)} />)}
      <Wire hot k={`s${tick}`} d={poly([[TX[at], 76], [TX[at], 120], [180, 120], [180, 168]], 12)} />
      <Wire hot k={`a${tick}`} delay={420} d={poly([[180, 232], [180, 280], [pickX, 280], [pickX, 330]], 12)} />
      {HERO_SALES.map((x, i) => <Box key={i} x={TX[i]} y={50} w={108} h={52} tone={i === at ? 'on' : 'off'}><SaleChip {...x} stack /></Box>)}
      <Hub x={180} y={200} size={56} />
      {fees.map((f, i) => (
        <Box key={f.id} x={AX[i]} y={364} w={82} h={68} tone={f.id === pick ? 'on' : 'off'} className="is-stack">
          <ProviderLogo provider={f.id} size="sm" /><span className="fg-fee num">{money(f.fee)}</span>
        </Box>
      ))}
    </svg>
  )

  return (
    <Fig refEl={ref} ctl={ctl} className="fg-hero" label="Desenho: cada venda passa pela conta que cobra menos por ela">
      {wide}{tall}
      <figcaption>Taxa que cada conta cobraria pela venda, com as tarifas públicas de cada uma.</figcaption>
    </Fig>
  )
}

/* ── Chapters. Each figure has a wide layout and a tall one for phones (CSS shows one), from the same state. ── */

/* Roteamento: the sale walks down the rules; the first one that matches sends it to its account */

const RULES = [{ when: 'Boleto', acc: 'asaas' }, { when: 'Cartão acima de R$ 1.000', acc: 'stripe' }, { when: 'Todo o resto', acc: null }]
const ROUTED: { m: Method; cents: number; rule: number }[] = [{ m: 'card', cents: 120000, rule: 1 }, { m: 'pix', cents: 18000, rule: 2 }, { m: 'boleto', cents: 9000, rule: 0 }]

export function RoutingFigure() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(2600)
  const s = ROUTED[tick % ROUTED.length]
  const cheapest = route(s.m, s.cents, null).pick.a.id
  const dest = (i: number, r: (typeof RULES)[number]) => r.acc
    ? <ProviderLogo provider={r.acc} size="sm" />
    : i === s.rule ? <span className="fg-pick"><ProviderLogo key={cheapest} provider={cheapest} size="sm" /><small>a mais barata</small></span> : <small>a mais barata</small>

  // wide: rules in the middle, their accounts on the right
  const RY = [150, 240, 330]
  const rail = (y: number) => poly([[60, 44], [32, 44], [32, y], [60, y]], 12)
  const wide = (
    <svg viewBox="0 0 600 380" className="fg-svg fg-wide" aria-hidden>
      {RY.map((y) => <Wire key={y} d={rail(y)} />)}
      {RY.map((y) => <Wire key={`o${y}`} d={`M320 ${y}H410`} />)}
      <Wire hot k={`r${tick}`} d={rail(RY[s.rule])} />
      <Wire hot k={`o${tick}`} delay={380} d={`M320 ${RY[s.rule]}H410`} />
      <Box x={170} y={44} w={220} h={52} tone="on"><span key={tick} className="fg-swap"><SaleChip m={s.m} cents={s.cents} /></span></Box>
      {RULES.map((r, i) => (
        <Box key={r.when} x={190} y={RY[i]} w={260} h={56} tone={i === s.rule ? 'on' : 'off'} className="is-left">
          <span className="fg-n num">{i + 1}</span><span>{r.when}</span>
        </Box>
      ))}
      {RULES.map((r, i) => <Box key={`d${i}`} x={490} y={RY[i]} w={160} h={56} tone={i === s.rule ? 'on' : 'off'}>{dest(i, r)}</Box>)}
    </svg>
  )

  // tall: each rule carries its account inside the same box
  const TY = [130, 210, 290]
  const trail = (y: number) => poly([[56, 40], [22, 40], [22, y], [36, y]], 10)
  const tall = (
    <svg viewBox="0 0 360 330" className="fg-svg fg-tall" aria-hidden>
      {TY.map((y) => <Wire key={y} d={trail(y)} />)}
      <Wire hot k={`r${tick}`} d={trail(TY[s.rule])} />
      <Box x={186} y={40} w={260} h={52} tone="on"><span key={tick} className="fg-swap"><SaleChip m={s.m} cents={s.cents} /></span></Box>
      {RULES.map((r, i) => (
        <Box key={r.when} x={192} y={TY[i]} w={312} h={60} tone={i === s.rule ? 'on' : 'off'} className="is-split">
          <span className="fg-rule"><span className="fg-n num">{i + 1}</span><span>{r.when}</span></span>{dest(i, r)}
        </Box>
      ))}
    </svg>
  )
  return <Fig refEl={ref} ctl={ctl} label="Desenho: a venda desce pelas regras e a primeira que combina escolhe a conta">{wide}{tall}</Fig>
}

/* Sem queda: the sale tries an account that is down and goes by the next one */

export function FailoverFigure() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(2200)
  const detour = tick % 2 === 0 // tick 0 (the still frame) already shows the whole story
  const paid = detour ? <span key={tick} className="fg-paid"><I.check width={15} />Pago</span> : <span>Pago</span>

  const W = { toMp: 'M200 110H280', toAsaas: poly([[200, 110], [240, 110], [240, 220], [280, 220]]), toEfi: poly([[240, 220], [240, 330], [280, 330]]), out: 'M440 220H476' }
  const wide = (
    <svg viewBox="0 0 600 380" className="fg-svg fg-wide" aria-hidden>
      <Wire d={W.toAsaas} /><Wire d={W.toEfi} /><Wire d={W.out} />
      {detour ? <Wire d={W.toMp} dash /> : <Wire hot k={`m${tick}`} d={W.toMp} />}
      {detour && <Wire hot k={`d${tick}`} d={W.toAsaas} />}
      {detour && <Wire hot k={`p${tick}`} delay={420} d={W.out} />}
      <Box x={110} y={110} w={180} h={52} tone="on"><SaleChip m="pix" cents={8990} /></Box>
      <Box x={360} y={110} w={160} h={56} tone={detour ? 'bad' : 'off'}><ProviderLogo provider="mercadopago" size="sm" /></Box>
      {detour && <text x={360} y={162} className="fg-cap is-bad" textAnchor="middle">fora do ar · pausada 60 s</text>}
      <Box x={360} y={220} w={160} h={56} tone={detour ? 'on' : 'off'}><ProviderLogo provider="asaas" size="sm" /></Box>
      <Box x={360} y={330} w={160} h={56} tone="off"><ProviderLogo provider="efi" size="sm" /></Box>
      <Box x={530} y={220} w={108} h={48} tone={detour ? 'ok' : 'off'}>{paid}</Box>
      {detour && <text x={530} y={266} className="fg-cap" textAnchor="middle">em 0,4 s</text>}
    </svg>
  )

  const T = { toMp: 'M150 66V104', toAsaas: poly([[60, 40], [24, 40], [24, 230], [66, 230]], 12), toEfi: poly([[24, 230], [24, 320], [66, 320]], 12), out: 'M234 230H254' }
  const tall = (
    <svg viewBox="0 0 360 360" className="fg-svg fg-tall" aria-hidden>
      <Wire d={T.toAsaas} /><Wire d={T.toEfi} /><Wire d={T.out} />
      {detour ? <Wire d={T.toMp} dash /> : <Wire hot k={`m${tick}`} d={T.toMp} />}
      {detour && <Wire hot k={`d${tick}`} d={T.toAsaas} />}
      {detour && <Wire hot k={`p${tick}`} delay={420} d={T.out} />}
      <Box x={150} y={40} w={180} h={52} tone="on"><SaleChip m="pix" cents={8990} /></Box>
      <Box x={150} y={130} w={168} h={52} tone={detour ? 'bad' : 'off'}><ProviderLogo provider="mercadopago" size="sm" /></Box>
      {detour && <text x={150} y={176} className="fg-cap is-bad" textAnchor="middle">fora do ar · pausada 60 s</text>}
      <Box x={150} y={230} w={168} h={52} tone={detour ? 'on' : 'off'}><ProviderLogo provider="asaas" size="sm" /></Box>
      <Box x={150} y={320} w={168} h={52} tone="off"><ProviderLogo provider="efi" size="sm" /></Box>
      <Box x={302} y={230} w={96} h={48} tone={detour ? 'ok' : 'off'}>{paid}</Box>
      {detour && <text x={302} y={274} className="fg-cap" textAnchor="middle">em 0,4 s</text>}
    </svg>
  )
  return <Fig refEl={ref} ctl={ctl} label="Desenho: o Mercado Pago está fora do ar e a venda passa pelo Asaas">{wide}{tall}</Fig>
}

/* Pix Automático: authorised once, then every month pays by itself */

const MONTHS = ['Agosto', 'Setembro', 'Outubro', 'Novembro']

function Month({ x, y, i, paid, tall }: { x: number; y: number; i: number; paid: number; tall?: boolean }) {
  const done = i < paid
  const status = done ? (i === 0 ? 'pago' : 'pago sozinho') : 'agendado'
  return (
    <g className={`fg-month ${done ? 'is-paid' : ''}`}>
      <circle cx={x} cy={y} r={16} />
      {done && <path key={paid} d={`M${x - 6} ${y + 1}l4 4 8-9`} className="fg-month-check" />}
      {tall
        ? <><text x={x + 34} y={y + 5} className="fg-label">{MONTHS[i]}</text><text x={330} y={y + 5} textAnchor="end" className="fg-cap">{status}</text></>
        : <><text x={x} y={y + 48} textAnchor="middle" className="fg-label">{MONTHS[i]}</text><text x={x} y={y + 70} textAnchor="middle" className="fg-cap">{status}</text></>}
    </g>
  )
}

const AUTH = <><b><I.check width={14} /> Autorizado uma vez</b><small>Ana Lima · <span className="num">{money(4990)}</span> por mês</small></>

export function PixAutoFigure() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(1600)
  const paid = tick === 0 ? 3 : 1 + ((tick - 1) % MONTHS.length)
  const MX = [150, 280, 410, 540]
  const wide = (
    <svg viewBox="0 0 600 340" className="fg-svg fg-wide" aria-hidden>
      <path d="M150 112V214M150 230H560" className="fg-wire" />
      <Wire hot k={`t${paid}`} d={paid === 1 ? 'M150 112V214' : `M150 112V214M166 230H${MX[paid - 1] - 16}`} />
      <Box x={150} y={80} w={260} h={64} tone="on" className="is-stack is-left">{AUTH}</Box>
      {MONTHS.map((m, i) => <Month key={m} x={MX[i]} y={230} i={i} paid={paid} />)}
    </svg>
  )
  const MY = [140, 210, 280, 350]
  const tall = (
    <svg viewBox="0 0 360 380" className="fg-svg fg-tall" aria-hidden>
      <path d="M46 72V350" className="fg-wire" />
      <Wire hot k={`t${paid}`} d={`M46 72V${MY[paid - 1] - 16}`} />
      <Box x={180} y={40} w={300} h={64} tone="on" className="is-stack is-left">{AUTH}</Box>
      {MONTHS.map((m, i) => <Month key={m} x={46} y={MY[i]} i={i} paid={paid} tall />)}
    </svg>
  )
  return <Fig refEl={ref} ctl={ctl} label="Desenho: o cliente autoriza uma vez e cada mês é pago sozinho">{wide}{tall}</Fig>
}

/* Conferência: each sale on our side meets the same sale on the account's side; the one that differs is fixed */

const CHECKS = [{ id: 'pay_8f2k', us: 'Pago', acc: 'mercadopago' }, { id: 'pay_3m9q', us: 'Em aberto', fix: true, acc: 'asaas' }, { id: 'pay_7c1d', us: 'Pago', acc: 'mercadopago' }, { id: 'pay_2x8w', us: 'Pago', acc: 'asaas' }]

export function ReconcileFigure() {
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(1300)
  const cursor = tick === 0 ? CHECKS.length : tick % (CHECKS.length + 2)
  const rows = (L: { y: number[]; lx: number; rx: number; w: number; h: number; tall?: boolean }) => CHECKS.map((c, i) => {
    const done = i < cursor, now = i === cursor - 1 && tick !== 0, fixed = c.fix && done
    const y = L.y[i], a = L.lx + L.w / 2, b = L.rx - L.w / 2, mid = (a + b) / 2
    const us = <span className={fixed ? 'fg-fixed' : ''}>{fixed ? 'Pago' : c.us}</span>
    return (
      <g key={c.id}>
        {now ? <Wire hot k={`c${tick}`} d={`M${a} ${y}H${b}`} /> : <Wire d={`M${a} ${y}H${b}`} dash={!done} />}
        <Box x={L.lx} y={y} w={L.w} h={L.h} tone={fixed ? 'on' : 'off'} className={L.tall ? 'is-stack' : 'is-split'}>
          <span className="mono">{c.id}</span>{us}
        </Box>
        <Box x={L.rx} y={y} w={L.w} h={L.h} tone="off" className={L.tall ? 'is-stack' : 'is-split'}>
          <ProviderLogo provider={c.acc} size="sm" /><span>Pago</span>
        </Box>
        {done && (
          <g className={`fg-dot ${c.fix ? 'is-fix' : ''}`} key={`k${i}`}>
            <circle cx={mid} cy={y} r={11} />
            <path d={`M${mid - 5} ${y}l3.5 3.5 6.5-7`} />
          </g>
        )}
        {fixed && !L.tall && <text x={mid} y={y + 28} textAnchor="middle" className="fg-cap is-brand">corrigido</text>}
      </g>
    )
  })
  const wide = (
    <svg viewBox="0 0 600 360" className="fg-svg fg-wide" aria-hidden>
      <text x={40} y={56} className="fg-label">Na SuyPay</text>
      <text x={560} y={56} className="fg-label" textAnchor="end">Na conta</text>
      <text x={300} y={56} className="fg-cap" textAnchor="middle">04:00</text>
      {rows({ y: [110, 180, 250, 320], lx: 140, rx: 460, w: 208, h: 48 })}
    </svg>
  )
  const tall = (
    <svg viewBox="0 0 360 380" className="fg-svg fg-tall" aria-hidden>
      <text x={12} y={30} className="fg-label">Na SuyPay</text>
      <text x={348} y={30} className="fg-label" textAnchor="end">Na conta</text>
      <text x={180} y={30} className="fg-cap" textAnchor="middle">04:00</text>
      {rows({ y: [90, 170, 250, 330], lx: 82, rx: 278, w: 148, h: 64, tall: true })}
    </svg>
  )
  return <Fig refEl={ref} ctl={ctl} label="Desenho: de madrugada cada venda é comparada com a conta e a diferente é corrigida">{wide}{tall}</Fig>
}

/* ── Como funciona: one small figure per step, two beats each (Tutorial.tsx drives the beat) ── */

export function StepConnect({ beat }: { beat: number }) {
  const accs = ['mercadopago', 'asaas', 'efi'], AY = [70, 150, 230]
  const on = beat === 0 ? 0 : beat === 1 ? 2 : 3
  return (
    <svg viewBox="0 0 420 300" className="fg-svg" aria-hidden>
      {accs.map((a, i) => (i < on ? <Wire key={a} hot k={a} d={poly([[118, 150], [190, 150], [190, AY[i]], [250, AY[i]]])} /> : <Wire key={a} dash d={poly([[118, 150], [190, 150], [190, AY[i]], [250, AY[i]]])} />))}
      <Hub x={90} y={150} size={56} />
      {accs.map((a, i) => (
        <Box key={a} x={325} y={AY[i]} w={150} h={52} tone={i < on ? 'on' : 'off'}>
          <ProviderLogo provider={a} size="sm" />{i < on && <I.check width={14} className="fg-ok" />}
        </Box>
      ))}
    </svg>
  )
}

export function StepCharge({ beat }: { beat: number }) {
  return (
    <svg viewBox="0 0 420 300" className="fg-svg" aria-hidden>
      <Wire d="M210 92V128" /><Wire d="M210 172V208" />
      {beat >= 1 && <Wire hot k="l" d="M210 92V128" />}
      {beat >= 2 && <Wire hot k="p" d="M210 172V208" />}
      <Box x={210} y={60} w={240} h={64} tone="on" className="is-stack">
        <b>Nova cobrança</b><small>Maria Souza · Pix · <span className="num">{money(15000)}</span></small>
      </Box>
      <Box x={210} y={150} w={260} h={44} tone={beat >= 1 ? 'on' : 'off'}><I.link width={14} /><span className="mono">pay.suypay.com/k8Qm2x</span></Box>
      <Box x={210} y={232} w={130} h={44} tone={beat >= 2 ? 'ok' : 'off'}>{beat >= 2 ? <span className="fg-paid"><I.check width={15} />Pago</span> : <span>Aguardando</span>}</Box>
    </svg>
  )
}

export function StepTrack({ beat }: { beat: number }) {
  const accs = ['mercadopago', 'asaas', 'efi'], AY = [70, 150, 230]
  const total = 1_284_390 + (beat >= 2 ? 15000 : 0)
  return (
    <svg viewBox="0 0 420 300" className="fg-svg" aria-hidden>
      {accs.map((a, i) => (beat >= 1 ? <Wire key={a} hot k={a} delay={i * 120} d={poly([[155, AY[i]], [210, AY[i]], [210, 150], [250, 150]])} /> : <Wire key={a} d={poly([[155, AY[i]], [210, AY[i]], [210, 150], [250, 150]])} />))}
      {accs.map((a, i) => <Box key={a} x={90} y={AY[i]} w={130} h={52} tone="off"><ProviderLogo provider={a} size="sm" /></Box>)}
      <Box x={330} y={150} w={160} h={84} tone="on" className="is-stack">
        <small>Recebido hoje</small><b key={total} className="num fg-total">{money(total)}</b>
      </Box>
    </svg>
  )
}
