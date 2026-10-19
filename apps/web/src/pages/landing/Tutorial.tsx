import { StepCharge, StepConnect, StepTrack } from './Scenes'
import { useTicker } from './sim'

/*
 * "Como funciona" as a tutorial that plays by itself: three steps, each one a small typeset scene in
 * two beats (Scenes.tsx), with a bar showing how long until the next step. Clicking a step jumps the tutorial to it
 * and it keeps playing from there: nothing turns the motion off.
 */

const BEAT = 1800
const BEATS = 3 // setup, beat 1, beat 2 (held a moment so it can be read)

export const STEPS = [
  { t: 'Conecte suas contas', d: 'As que você já usa: Mercado Pago, Asaas, Efí, Stripe, Appmax ou Woovi. Para experimentar, a conta de teste não pede cadastro.' },
  { t: 'Cobre do jeito que preferir', d: 'Crie a cobrança no painel e mande o link, ou deixe o seu site criar sozinho. Pix, boleto e cartão funcionam igual em qualquer conta.' },
  { t: 'Acompanhe num lugar só', d: 'Vendas, taxas, devoluções e quanto cai em cada conta, sem abrir vários painéis.' },
]

const SCREENS = [StepConnect, StepCharge, StepTrack]

export function Tutorial() {
  const [ref, tick, setTick] = useTicker<HTMLDivElement>(BEAT)
  const round = Math.floor(tick / BEATS)
  const step = round % STEPS.length
  const beat = tick % BEATS
  const Screen = SCREENS[step]

  // same round, the chosen step, its first beat: the bar and the scene start over from there
  const choose = (i: number) => setTick((round - step + i) * BEATS)

  return (
    <div className="tut" ref={ref}>
      <ol className="tut-steps">
        {STEPS.map((s, i) => (
          <li key={s.t} className={i === step ? 'is-on' : ''}>
            <button type="button" onClick={() => choose(i)} aria-current={i === step ? 'step' : undefined}>
              <span className="tut-n num">0{i + 1}</span>
              <span className="tut-txt"><b>{s.t}</b><span>{s.d}</span></span>
            </button>
            {/* fills over the whole step */}
            {i === step && <span className="tut-bar" aria-hidden><i key={tick - beat} style={{ animationDuration: `${BEAT * BEATS}ms` }} /></span>}
          </li>
        ))}
      </ol>
      <div className="tut-stage" aria-live="off">
        <div key={step} className="tut-swap"><Screen beat={beat} /></div>
      </div>
    </div>
  )
}
