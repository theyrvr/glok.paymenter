import { useState } from 'react'
import { I } from '../../components/icons'
import { money } from '../../lib/format'
import { ProviderLogo } from '../../ui'
import { ScenePause } from './ScenePause'
import { useTicker } from './sim'

/*
 * "Como funciona" as a tutorial that plays by itself: three steps, each one a small screen of the product in
 * two beats, with a bar showing how long until the next step. Clicking a step shows it complete and stops the
 * autoplay: the visitor took over. With reduced motion every step opens already complete.
 */

const BEAT = 1800
const BEATS = 3 // setup, beat 1, beat 2 (held a moment so it can be read)

export const STEPS = [
  { t: 'Conecte suas contas', d: 'As que você já usa: Mercado Pago, Asaas, Efí, Stripe, Appmax ou Woovi. Para experimentar, a conta de teste não pede cadastro.' },
  { t: 'Cobre do jeito que preferir', d: 'Crie a cobrança no painel e mande o link, ou deixe o seu site criar sozinho. Pix, boleto e cartão funcionam igual em qualquer conta.' },
  { t: 'Acompanhe num lugar só', d: 'Vendas, taxas, devoluções e quanto cai em cada conta, sem abrir vários painéis.' },
]

function Connect({ beat }: { beat: number }) {
  const accs = ['mercadopago', 'asaas', 'efi']
  const on = beat === 0 ? 0 : beat === 1 ? 2 : 3
  return (
    <div className="tut-screen">
      <div className="tut-title">Contas</div>
      {accs.map((a, i) => (
        <div key={a} className="tut-acc">
          <ProviderLogo provider={a} size="sm" />
          {i < on
            ? <span className="tut-on"><I.check width={13} />Conectada</span>
            : <span className="tut-btn">Conectar</span>}
        </div>
      ))}
    </div>
  )
}

function Charge({ beat }: { beat: number }) {
  return (
    <div className="tut-screen">
      <div className="tut-title">Nova cobrança</div>
      <div className="tut-field"><span>Valor</span><b className="num">{money(15000)}</b></div>
      <div className="tut-field"><span>Cliente</span><b>Maria Souza</b></div>
      <div className="tut-chips"><span className="is-on">Pix</span><span>Boleto</span><span>Cartão</span></div>
      {beat < 2
        ? <span className={`tut-cta ${beat === 1 ? 'is-press' : ''}`}>Criar cobrança</span>
        : <div className="tut-link"><I.link width={14} /><span className="mono">pay.suypay.com/k8Qm2x</span><small>Mandar pelo WhatsApp</small></div>}
    </div>
  )
}

function Track({ beat }: { beat: number }) {
  const paid = beat >= 1
  return (
    <div className="tut-screen">
      <div className="tut-title">Pagamentos</div>
      <div className="tut-pay">
        <span><b>Maria Souza</b><small>Pix</small></span>
        <span className="tut-pay-r"><b className="num">{money(15000)}</b><small className={paid ? 'is-paid' : ''}>{paid ? 'Pago' : 'Aguardando'}</small></span>
      </div>
      <dl className={`tut-split ${beat === 2 ? 'is-in' : ''}`}>
        <div><dt>Passou pela conta</dt><dd><ProviderLogo provider="asaas" size="sm" /></dd></div>
        <div><dt>Taxa</dt><dd className="num">{money(199)}</dd></div>
        <div><dt>Cai na sua conta</dt><dd className="num">{money(14801)}</dd></div>
      </dl>
    </div>
  )
}

const SCREENS = [Connect, Charge, Track]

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
