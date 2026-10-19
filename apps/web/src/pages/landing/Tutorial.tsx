import { useState } from 'react'
import { StepCharge, StepConnect, StepTrack } from './Scenes'
import { ScenePause } from './ScenePause'
import { useTicker } from './sim'

/*
 * "Como funciona" as a tutorial that plays by itself: three steps, each one a small typeset scene in
 * two beats (Scenes.tsx), with a bar showing how long until the next step. Clicking a step shows it complete and stops the
 * autoplay: the visitor took over. With reduced motion every step opens already complete.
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
  const [ref, tick, ctl] = useTicker<HTMLDivElement>(BEAT)
  const [chosen, setChosen] = useState<number | null>(null)
  const auto = Math.floor(tick / BEATS) % STEPS.length
  const step = chosen ?? auto
  const beat = chosen !== null || ctl.still ? BEATS - 1 : tick % BEATS
  const Screen = SCREENS[step]

  const choose = (i: number) => { setChosen(i); ctl.setPaused(true) }
  const toggle = () => { if (ctl.paused) setChosen(null); ctl.toggle() }

  return (
    <div className="tut" ref={ref}>
      <ol className="tut-steps">
        {STEPS.map((s, i) => (
          <li key={s.t} className={i === step ? 'is-on' : ''}>
            <button type="button" onClick={() => choose(i)} aria-current={i === step ? 'step' : undefined}>
              <span className="tut-n num">0{i + 1}</span>
              <span className="tut-txt"><b>{s.t}</b><span>{s.d}</span></span>
            </button>
            {/* fills over the whole step; pausing the scene pauses the bar too */}
            {!ctl.still && chosen === null && i === step && <span className="tut-bar" aria-hidden><i key={Math.floor(tick / BEATS)} style={{ animationDuration: `${BEAT * BEATS}ms`, animationPlayState: ctl.paused ? 'paused' : 'running' }} /></span>}
          </li>
        ))}
      </ol>
      <div className="tut-stage" aria-live="off">
        <ScenePause ctl={{ ...ctl, toggle }} />
        <div key={step} className="tut-swap"><Screen beat={beat} /></div>
      </div>
    </div>
  )
}
